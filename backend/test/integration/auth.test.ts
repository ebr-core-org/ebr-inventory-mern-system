import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const request = require('supertest') as typeof import('supertest');
const jwt = require('jsonwebtoken') as typeof import('jsonwebtoken');
const app = require('../../src/app') as typeof import('../../src/app');
const db = require('../helpers/db') as typeof import('../helpers/db');
const { PASSWORD, createUser, authCookie } = require('../helpers/factories') as typeof import('../helpers/factories');
const User = require('../../src/models/User') as typeof import('../../src/models/User');
const AuditLog = require('../../src/models/AuditLog') as typeof import('../../src/models/AuditLog');
const { jwtSecret } = require('../../src/config/env') as typeof import('../../src/config/env');
const { addClient } = require('../../src/services/events.service') as typeof import('../../src/services/events.service');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(() => db.clearDb());

const login = (userId: string, password = PASSWORD) => request(app).post('/api/auth/login').send({ userId, password });

describe('POST /api/auth/login', () => {
  it('signs in with a case-insensitive ID and sets an httpOnly session cookie', async () => {
    await createUser({ userId: 'juan' });

    const res = await login('  JUAN ');

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ userId: 'juan' });
    expect(res.body.user.passwordHash).toBeUndefined();
    const cookie = res.headers['set-cookie'][0];
    expect(cookie).toMatch(/^ebr_token=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).not.toMatch(/Secure/); // only in production
  });

  it('records the login time and an audit entry', async () => {
    const user = await createUser({ userId: 'juan' });

    await login('juan');

    expect((await User.findById(user._id))!.lastLoginAt).toBeInstanceOf(Date);
    expect(await AuditLog.countDocuments({ action: 'auth.login' })).toBe(1);
  });

  it('asks for both fields', async () => {
    const res = await request(app).post('/api/auth/login').send({ userId: 'juan' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Enter your username and password');
  });

  it('gives the same answer for a wrong password and an unknown ID', async () => {
    await createUser({ userId: 'juan' });

    const wrong = await login('juan', 'nope');
    const unknown = await login('nobody', 'nope');

    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.message).toBe(unknown.body.message);
    expect(wrong.body).toEqual({ attemptsLeft: 2, message: 'Incorrect username or password.' });
  });

  it('warns on the last attempt, then makes the user wait', async () => {
    await createUser({ userId: 'juan' });

    await login('juan', 'nope');
    const second = await login('juan', 'nope');
    const third = await login('juan', 'nope');

    expect(second.body.message).toBe('Incorrect username or password. 1 attempt left before you have to wait.');
    expect(third.status).toBe(429);
    expect(third.headers['retry-after']).toBe('60');
    expect(third.body.retryAfter).toBe(60);
    expect(third.body.message).toMatch(/Please wait 1 minute/);
  });

  it('keeps a locked user out even with the right password', async () => {
    await createUser({ userId: 'juan' });
    for (let i = 0; i < 3; i++) await login('juan', 'nope');

    const res = await login('juan');

    expect(res.status).toBe(429);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('starts the count over after a successful login', async () => {
    await createUser({ userId: 'juan' });
    await login('juan', 'nope');
    await login('juan', 'nope');

    await login('juan');
    const res = await login('juan', 'nope');

    expect(res.body.attemptsLeft).toBe(2);
  });

  it('refuses a disabled account without counting it as a failed attempt', async () => {
    await createUser({ userId: 'juan', isActive: false });

    for (let i = 0; i < 3; i++) {
      const res = await login('juan');
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('This account is disabled. Contact your administrator.');
    }
  });
});

// Production runs behind Render's proxy, which adds the browser's address to X-Forwarded-For.
// test/setup/env.ts sets TRUST_PROXY=1, as in production, so these requests look like that.
describe('login behind the proxy', () => {
  // The header as the proxy passes it on: what the browser sent (if anything), then the address the proxy saw.
  const from = (ip: string, sent?: string) => (sent ? `${sent}, ${ip}` : ip);
  const loginFrom = (forwardedFor: string, userId: string, password = PASSWORD) =>
    request(app).post('/api/auth/login').set('X-Forwarded-For', forwardedFor).send({ userId, password });

  it("counts each computer's wrong passwords separately", async () => {
    await createUser({ userId: 'maria' });
    // One computer tries 10 usernames and is made to wait.
    for (let i = 0; i < 10; i++) await loginFrom(from('203.0.113.7'), `guess${i}`, 'nope');
    expect((await loginFrom(from('203.0.113.7'), 'maria')).status).toBe(429);

    // Another computer is not affected.
    const res = await loginFrom(from('198.51.100.20'), 'maria');

    expect(res.status).toBe(200);
  });

  it("can't dodge the wait by sending its own X-Forwarded-For", async () => {
    for (let i = 0; i < 10; i++) await loginFrom(from('203.0.113.7', `10.9.9.${i}`), `guess${i}`, 'nope');

    const res = await loginFrom(from('203.0.113.7', '10.9.9.99'), 'someone', 'nope');

    expect(res.status).toBe(429);
  });

  it("records the computer's address in the activity log", async () => {
    await createUser({ userId: 'maria' });

    await loginFrom(from('198.51.100.20', '10.9.9.9'), 'maria');

    const entry = await AuditLog.findOne({ action: 'auth.login' }).lean();
    expect(entry?.ip).toBe('198.51.100.20');
  });
});

describe('the session cookie', () => {
  it('lets the user in to /me', async () => {
    const user = await createUser({ name: 'Juan' });
    const res = await request(app).get('/api/auth/me').set('Cookie', authCookie(user));
    expect(res.status).toBe(200);
    expect(res.body.user.name).toBe('Juan');
  });

  it('is refused once it has expired', async () => {
    const user = await createUser();
    const token = jwt.sign({ sub: user.id, exp: Math.floor(Date.now() / 1000) - 10 }, jwtSecret);
    const res = await request(app).get('/api/auth/me').set('Cookie', `ebr_token=${token}`);
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Session expired, please sign in again');
  });

  it('is refused when signed with another secret', async () => {
    const user = await createUser();
    const token = jwt.sign({ sub: user.id }, 'someone-elses-secret');
    const res = await request(app).get('/api/auth/me').set('Cookie', `ebr_token=${token}`);
    expect(res.status).toBe(401);
  });

  it('stops working as soon as the account is disabled', async () => {
    const user = await createUser();
    const cookie = authCookie(user);
    await User.updateOne({ _id: user._id }, { isActive: false });

    const res = await request(app).get('/api/auth/me').set('Cookie', cookie);

    expect(res.status).toBe(401);
  });

  it('still accepts a cookie issued before sessions could be ended', async () => {
    const user = await createUser();
    // No sv claim, as every token signed before this change.
    const token = jwt.sign({ sub: user.id, role: user.role }, jwtSecret, { expiresIn: '1h' });

    const res = await request(app).get('/api/auth/me').set('Cookie', `ebr_token=${token}`);

    expect(res.status).toBe(200);
  });

  it('uses the role stored now, not the one in the cookie', async () => {
    const user = await createUser({ role: 'admin' });
    const cookie = authCookie(user); // says admin
    await User.updateOne({ _id: user._id }, { role: 'encoder' });

    const res = await request(app).get('/api/users').set('Cookie', cookie);

    expect(res.status).toBe(403);
  });
});

describe('POST /api/auth/logout', () => {
  it('clears the cookie and records who logged out', async () => {
    const user = await createUser();
    const res = await request(app).post('/api/auth/logout').set('Cookie', authCookie(user));
    expect(res.status).toBe(204);
    expect(res.headers['set-cookie'][0]).toMatch(/^ebr_token=;/);
    expect(await AuditLog.countDocuments({ action: 'auth.logout' })).toBe(1);
  });

  it('ends the session on the server, so a copy of the cookie stops working', async () => {
    await createUser({ userId: 'juan' });
    const cookie = (await login('juan')).headers['set-cookie'][0].split(';')[0];

    await request(app).post('/api/auth/logout').set('Cookie', cookie);
    const res = await request(app).get('/api/auth/me').set('Cookie', cookie);

    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Session ended, please sign in again');
  });

  it("ends the user's sessions on other computers too", async () => {
    await createUser({ userId: 'juan' });
    const here = (await login('juan')).headers['set-cookie'][0].split(';')[0];
    const there = (await login('juan')).headers['set-cookie'][0].split(';')[0];

    await request(app).post('/api/auth/logout').set('Cookie', here);
    const res = await request(app).get('/api/auth/me').set('Cookie', there);

    expect(res.status).toBe(401);
  });

  it("closes the user's open live-update streams", async () => {
    const user = await createUser({ userId: 'juan' });
    const cookie = (await login('juan')).headers['set-cookie'][0].split(';')[0];
    // A stand-in for an open /api/events response; only end is used.
    const stream = { ended: false, end: () => (stream.ended = true) };
    const remove = addClient(stream as never, { userId: user._id, role: user.role, costCenters: ['servitek'] });

    await request(app).post('/api/auth/logout').set('Cookie', cookie);
    remove();

    expect(stream.ended).toBe(true);
  });

  it('ends the sessions of an account saved before sessions could be ended', async () => {
    const user = await createUser({ userId: 'juan' });
    await User.collection.updateOne({ _id: user._id }, { $unset: { sessionVersion: '' } });
    const cookie = (await login('juan')).headers['set-cookie'][0].split(';')[0];

    await request(app).post('/api/auth/logout').set('Cookie', cookie);
    const res = await request(app).get('/api/auth/me').set('Cookie', cookie);

    expect(res.status).toBe(401);
  });

  it('lets the user sign in again afterwards', async () => {
    await createUser({ userId: 'juan' });
    const old = (await login('juan')).headers['set-cookie'][0].split(';')[0];
    await request(app).post('/api/auth/logout').set('Cookie', old);

    const fresh = (await login('juan')).headers['set-cookie'][0].split(';')[0];
    const res = await request(app).get('/api/auth/me').set('Cookie', fresh);

    expect(res.status).toBe(200);
  });

  it("doesn't end newer sessions when signing out with one that has already ended", async () => {
    await createUser({ userId: 'juan' });
    const stale = (await login('juan')).headers['set-cookie'][0].split(';')[0];
    await request(app).post('/api/auth/logout').set('Cookie', stale);
    const fresh = (await login('juan')).headers['set-cookie'][0].split(';')[0];

    const out = await request(app).post('/api/auth/logout').set('Cookie', stale);
    const res = await request(app).get('/api/auth/me').set('Cookie', fresh);

    expect(out.status).toBe(204);
    expect(res.status).toBe(200);
    expect(await AuditLog.countDocuments({ action: 'auth.logout' })).toBe(1);
  });

  it('works without a valid session, so a stale tab can always log out', async () => {
    const res = await request(app).post('/api/auth/logout').set('Cookie', 'ebr_token=garbage');
    expect(res.status).toBe(204);
    expect(await AuditLog.countDocuments({ action: 'auth.logout' })).toBe(0);
  });
});

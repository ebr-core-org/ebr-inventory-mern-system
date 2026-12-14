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

  it('works without a valid session, so a stale tab can always log out', async () => {
    const res = await request(app).post('/api/auth/logout').set('Cookie', 'ebr_token=garbage');
    expect(res.status).toBe(204);
    expect(await AuditLog.countDocuments({ action: 'auth.logout' })).toBe(0);
  });
});

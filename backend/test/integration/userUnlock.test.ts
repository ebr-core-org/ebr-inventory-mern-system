import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const request = require('supertest') as typeof import('supertest');
const app = require('../../src/app') as typeof import('../../src/app');
const db = require('../helpers/db') as typeof import('../helpers/db');
const { PASSWORD, createUser } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const AuditLog = require('../../src/models/AuditLog') as typeof import('../../src/models/AuditLog');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(() => db.clearDb());

const login = (userId: string, password = PASSWORD) => request(app).post('/api/auth/login').send({ userId, password });
const lockOut = async (userId: string) => {
  for (let i = 0; i < 3; i++) await login(userId, 'nope');
};

describe('locked accounts on User management', () => {
  it('lists when a locked account may try again, and null for the others', async () => {
    const admin = await createUser({ userId: 'boss', role: 'admin' });
    await createUser({ userId: 'juan' });
    await createUser({ userId: 'maria' });
    await lockOut('juan');

    const res = await as(admin).get('/api/users');

    const byId = Object.fromEntries(res.body.users.map((u: { userId: string; lockedUntil: string | null }) => [u.userId, u.lockedUntil]));
    expect(new Date(byId.juan).getTime()).toBeGreaterThan(Date.now());
    expect(byId.maria).toBeNull();
    expect(byId.boss).toBeNull();
  });
});

describe('POST /api/users/:id/unlock', () => {
  it('lets a locked user sign in again at once, and records who unlocked them', async () => {
    const admin = await createUser({ userId: 'boss', role: 'admin', name: 'Boss' });
    const juan = await createUser({ userId: 'juan', name: 'Juan' });
    await lockOut('juan');
    expect((await login('juan')).status).toBe(429);

    const res = await as(admin).post(`/api/users/${juan.id}/unlock`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ unlocked: true });
    expect((await login('juan')).status).toBe(200);
    const entry = await AuditLog.findOne({ action: 'user.unlock' }).lean();
    expect(entry).toMatchObject({ actor: { userId: 'boss' }, target: { type: 'user', label: 'Juan (juan)' } });
  });

  it('gives the user all 3 attempts again, and the next wait starts at a minute', async () => {
    const admin = await createUser({ userId: 'boss', role: 'admin' });
    const juan = await createUser({ userId: 'juan' });
    await lockOut('juan');

    await as(admin).post(`/api/users/${juan.id}/unlock`);
    const first = await login('juan', 'nope');
    await login('juan', 'nope');
    const third = await login('juan', 'nope');

    expect(first.body.attemptsLeft).toBe(2);
    expect(third.status).toBe(429);
    expect(third.body.retryAfter).toBe(60);
  });

  it('does nothing and records nothing for an account that is not locked', async () => {
    const admin = await createUser({ userId: 'boss', role: 'admin' });
    const juan = await createUser({ userId: 'juan' });

    const res = await as(admin).post(`/api/users/${juan.id}/unlock`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ unlocked: false });
    expect(await AuditLog.countDocuments({ action: 'user.unlock' })).toBe(0);
  });

  it('answers 404 for an unknown user', async () => {
    const admin = await createUser({ userId: 'boss', role: 'admin' });

    const res = await as(admin).post('/api/users/64b000000000000000000000/unlock');

    expect(res.status).toBe(404);
  });

  it('is for admins only', async () => {
    const clerk = await createUser({ userId: 'clerk', permissions: ['addTransactions'] });
    const juan = await createUser({ userId: 'juan' });
    await lockOut('juan');

    const res = await as(clerk).post(`/api/users/${juan.id}/unlock`);

    expect(res.status).toBe(403);
    expect((await login('juan')).status).toBe(429);
  });
});

import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const User = require('../../src/models/User') as typeof import('../../src/models/User');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(() => db.clearDb());

describe('PATCH /api/users/:id name', () => {
  it("changes a user's name, trimmed", async () => {
    const admin = await createUser({ role: 'admin', costCenters: undefined });
    const user = await createUser({ name: 'Juan Dela Cruz' });
    const res = await as(admin).patch(`/api/users/${user.id}`, { name: '  Juan P. Dela Cruz  ' });
    expect(res.status).toBe(200);
    expect(res.body.user.name).toBe('Juan P. Dela Cruz');
    expect((await User.findById(user.id))!.name).toBe('Juan P. Dela Cruz');
  });

  it("lets an admin rename themselves", async () => {
    const admin = await createUser({ role: 'admin', costCenters: undefined, name: 'Old Name' });
    const res = await as(admin).patch(`/api/users/${admin.id}`, { name: 'New Name' });
    expect(res.status).toBe(200);
    expect(res.body.user.name).toBe('New Name');
  });

  it('refuses a blank name', async () => {
    const admin = await createUser({ role: 'admin', costCenters: undefined });
    const user = await createUser({ name: 'Keep Me' });
    const res = await as(admin).patch(`/api/users/${user.id}`, { name: '   ' });
    expect(res.status).toBe(400);
    expect((await User.findById(user.id))!.name).toBe('Keep Me');
  });

  it('refuses a name over 80 characters', async () => {
    const admin = await createUser({ role: 'admin', costCenters: undefined });
    const user = await createUser({ name: 'Keep Me' });
    const res = await as(admin).patch(`/api/users/${user.id}`, { name: 'x'.repeat(81) });
    expect(res.status).toBe(400);
    expect((await User.findById(user.id))!.name).toBe('Keep Me');
  });

  it("doesn't let a non-admin rename anyone", async () => {
    const staff = await createUser();
    const user = await createUser({ name: 'Keep Me' });
    const res = await as(staff).patch(`/api/users/${user.id}`, { name: 'Hacked' });
    expect(res.status).toBe(403);
  });
});

describe('PATCH /api/users/:id permissions', () => {
  it('saves the price permissions an admin ticks, whatever the role', async () => {
    const admin = await createUser({ role: 'admin', costCenters: undefined });
    const user = await createUser({ role: 'warehouse', permissions: ['viewItems'] });
    const res = await as(admin).patch(`/api/users/${user.id}`, {
      permissions: ['viewItems', 'viewPricelist', 'editPrices', 'viewPriceHistory'],
    });
    expect(res.status, res.body.message).toBe(200);
    const saved = (await User.findById(user.id))!;
    expect([...saved.permissions!]).toEqual(['editPrices', 'viewItems', 'viewPriceHistory', 'viewPricelist']);
  });

  it("doesn't let users give themselves price permissions", async () => {
    const user = await createUser({ permissions: ['viewItems'] });
    const res = await as(user).patch(`/api/users/${user.id}`, { permissions: ['viewItems', 'editPrices'] });
    expect(res.status).toBe(403);
    expect([...(await User.findById(user.id))!.permissions!]).toEqual(['viewItems']);
  });
});

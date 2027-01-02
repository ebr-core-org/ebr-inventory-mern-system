import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';
import type { TestUser } from '../helpers/factories';

const require = createRequire(import.meta.url);
const request = require('supertest') as typeof import('supertest');
const app = require('../../src/app') as typeof import('../../src/app');
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser, authCookie } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const User = require('../../src/models/User') as typeof import('../../src/models/User');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(async () => {
  await db.clearDb();
  // One item in each of two cost centers, so the response shows which one a request used.
  await Item.create([
    { costCenter: 'servitek', code: 'SERVITEK ITEM' },
    { costCenter: 'carlota', code: 'CARLOTA ITEM' },
  ]);
});

// GET /api/items as `user`, optionally picking a cost center with the X-Cost-Center header.
function listItems(user: TestUser, costCenter?: string) {
  const req = request(app).get('/api/items').set('Cookie', authCookie(user));
  return costCenter ? req.set('X-Cost-Center', costCenter) : req;
}
const codes = (res: { body: { items: { code: string }[] } }) => res.body.items.map((item) => item.code);

describe('which cost center a request works on', () => {
  it('gives a user their first cost center when none is picked', async () => {
    const user = await createUser({ permissions: ['viewItems'], costCenters: ['carlota', 'servitek'] });
    const res = await listItems(user);
    expect(res.status).toBe(200);
    expect(codes(res)).toEqual(['SERVITEK ITEM']); // standard order: servitek before carlota
  });

  it('lets a user pick another of their cost centers', async () => {
    const user = await createUser({ permissions: ['viewItems'], costCenters: ['servitek', 'carlota'] });
    expect(codes(await listItems(user, 'carlota'))).toEqual(['CARLOTA ITEM']);
  });

  it("refuses a cost center the user isn't assigned to", async () => {
    const user = await createUser({ permissions: ['viewItems'], costCenters: ['servitek'] });
    const res = await listItems(user, 'carlota');
    expect(res.status).toBe(403);
    expect(res.body.message).toBe("You don't have access to that warehouse");
  });

  it('refuses a user with no cost center at all', async () => {
    const user = await createUser({ permissions: ['viewItems'], costCenters: [] });
    const res = await listItems(user);
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/no warehouse/);
  });

  it('still honours the single cost center of accounts saved before multiple were allowed', async () => {
    const user = await createUser({ permissions: ['viewItems'], costCenters: undefined, costCenter: 'carlota' });
    expect(codes(await listItems(user))).toEqual(['CARLOTA ITEM']);
  });

  it('lets an admin pick any cost center, defaulting to Servitek', async () => {
    const admin = await createUser({ role: 'admin', costCenters: undefined });
    expect(codes(await listItems(admin))).toEqual(['SERVITEK ITEM']);
    expect(codes(await listItems(admin, 'carlota'))).toEqual(['CARLOTA ITEM']);
  });

  it("refuses a cost center that doesn't exist, even for an admin", async () => {
    const admin = await createUser({ role: 'admin', costCenters: undefined });
    const res = await listItems(admin, 'mars');
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Unknown warehouse: mars');
  });
});

describe('permissions', () => {
  it('refuses a page the user has no permission for', async () => {
    const user = await createUser({ permissions: ['addTransactions'] });
    const res = await listItems(user);
    expect(res.status).toBe(403);
  });

  it("gives older accounts their role's default permissions", async () => {
    const encoder = await createUser({ role: 'encoder', permissions: undefined }); // defaults include viewItems
    expect((await listItems(encoder)).status).toBe(200);
  });

  it('treats an empty permission list as no permissions', async () => {
    const encoder = await createUser({ role: 'encoder', permissions: [] });
    expect((await listItems(encoder)).status).toBe(403);
  });

  it('shows the balance to everyone but transaction details only with viewItemStock', async () => {
    await Item.updateMany({}, { transactionCount: 2, lastTransactionType: 'IN', lastTransactionDate: new Date(), lastTransactionAt: new Date() });
    const plain = await createUser({ permissions: ['viewItems'] });
    const stock = await createUser({ permissions: ['viewItems', 'viewItemStock'] });

    const [withoutStock] = (await listItems(plain)).body.items;
    const [withStock] = (await listItems(stock)).body.items;

    expect(withoutStock).toHaveProperty('balance', 0);
    for (const field of ['transactionCount', 'lastTransactionDate', 'lastTransactionType', 'lastTransactionAt', 'balanceForwarded']) {
      expect(withoutStock).not.toHaveProperty(field);
      expect(withStock).toHaveProperty(field);
    }
  });

  it.each([
    ['get', '/api/users'],
    ['post', '/api/items/batch'],
    ['get', '/api/items/export'],
    ['get', '/api/items/imports/latest'],
    ['get', '/api/transactions/adjust/preview'],
  ])('keeps %s %s for admins only', async (method, path) => {
    const allPermissions = [
      'addTransactions',
      'viewTransactions',
      'viewDailyReport',
      'viewTransactionReport',
      'viewItems',
      'viewItemStock',
      'addItems',
      'editItems',
      'editTransactions',
      'rollbackTransactions',
      'reconcile',
    ];
    const user = await createUser({ permissions: allPermissions });
    const res = await request(app)[method as 'get' | 'post' | 'patch' | 'delete'](path).set('Cookie', authCookie(user));
    expect(res.status).toBe(403);
  });

  it.each([
    ['/api/items', 'viewItems'],
    ['/api/transactions', 'viewTransactions'],
    ['/api/reports/daily', 'viewDailyReport'],
    ['/api/reports/transactions', 'viewTransactionReport'],
  ])('opens %s with only %s', async (path, permission) => {
    const user = await createUser({ permissions: [permission] });
    const res = await request(app).get(path).set('Cookie', authCookie(user));
    expect(res.status).toBe(200);
  });

  it('refuses every API route without a session', async () => {
    for (const path of ['/api/items', '/api/transactions', '/api/users', '/api/reports/daily', '/api/dashboard']) {
      const res = await request(app).get(path);
      expect(res.status, path).toBe(401);
    }
  });
});

describe('the sales role', () => {
  // Created the way an admin does it, with the role's default permissions.
  async function createSales() {
    const admin = await createUser({ role: 'admin', costCenters: undefined });
    const res = await as(admin).post('/api/users', {
      userId: 'sally',
      name: 'Sally Sales',
      password: 'password123',
      role: 'sales',
      costCenters: ['servitek'],
    });
    expect(res.status).toBe(201);
    // Saved above (201), so it's there.
    return (await User.findOne({ userId: 'sally' }))!;
  }

  it('sees items and their balances, without transaction details', async () => {
    await Item.updateMany({}, { balance: 7, transactionCount: 2, lastTransactionType: 'IN', lastTransactionDate: new Date(), lastTransactionAt: new Date() });
    const sales = await createSales();
    expect([...sales!.permissions!]).toEqual(['viewItems', 'viewPricelist']);

    const res = await listItems(sales);
    expect(res.status).toBe(200);
    expect(codes(res)).toEqual(['SERVITEK ITEM']);
    expect(res.body.items[0].balance).toBe(7);
    for (const field of ['transactionCount', 'lastTransactionDate', 'lastTransactionType', 'lastTransactionAt']) {
      expect(res.body.items[0]).not.toHaveProperty(field);
    }
  });

  it("can't change items or open anything else", async () => {
    const sales = await createSales();
    const item = await Item.findOne({ costCenter: 'servitek' });
    const fields = { category: 'TUBES', code: 'CHANGED' };
    expect((await as(sales).post('/api/items', fields)).status).toBe(403);
    expect((await as(sales).patch(`/api/items/${item!._id}`, fields)).status).toBe(403);
    for (const path of [
      '/api/transactions',
      `/api/items/${item!._id}/transactions`,
      '/api/reports/daily',
      '/api/reports/transactions',
      '/api/users',
    ]) {
      expect((await as(sales).get(path)).status, path).toBe(403);
    }
  });
});

describe('the purchaser role', () => {
  // Created the way an admin does it, with the role's default permissions.
  async function createPurchaser() {
    const admin = await createUser({ role: 'admin', costCenters: undefined });
    const res = await as(admin).post('/api/users', {
      userId: 'pat',
      name: 'Pat Purchaser',
      password: 'password123',
      role: 'purchaser',
      costCenters: ['servitek'],
    });
    expect(res.status, res.body.message).toBe(201);
    // Saved above (201), so it's there.
    return (await User.findOne({ userId: 'pat' }))!;
  }

  it('starts with items, the pricelist, changing prices and price history', async () => {
    const purchaser = await createPurchaser();
    expect(purchaser.role).toBe('purchaser');
    expect([...purchaser.permissions!]).toEqual(['editPrices', 'viewItems', 'viewPriceHistory', 'viewPricelist']);

    const res = await listItems(purchaser);
    expect(res.status).toBe(200);
    expect(codes(res)).toEqual(['SERVITEK ITEM']);
  });

  it("can't change items or open anything else", async () => {
    const purchaser = await createPurchaser();
    const item = await Item.findOne({ costCenter: 'servitek' });
    const fields = { category: 'TUBES', code: 'CHANGED' };
    expect((await as(purchaser).post('/api/items', fields)).status).toBe(403);
    expect((await as(purchaser).patch(`/api/items/${item!._id}`, fields)).status).toBe(403);
    for (const path of ['/api/transactions', '/api/reports/daily', '/api/users']) {
      expect((await as(purchaser).get(path)).status, path).toBe(403);
    }
  });
});

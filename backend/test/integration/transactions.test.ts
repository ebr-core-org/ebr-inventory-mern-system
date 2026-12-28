import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi, inject } from 'vitest';
import type { TestUser } from '../helpers/factories';

const require = createRequire(import.meta.url);
const request = require('supertest') as typeof import('supertest');
const app = require('../../src/app') as typeof import('../../src/app');
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser, authCookie } = require('../helpers/factories') as typeof import('../helpers/factories');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const Transaction = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const AuditLog = require('../../src/models/AuditLog') as typeof import('../../src/models/AuditLog');
type ItemDoc = InstanceType<typeof Item>;

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());

// "Today" is Nov 28, 2026 in Manila for every test. Only Date is faked.
let admin: TestUser;
let clerk: TestUser;
let item: ItemDoc;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-28T10:00:00+08:00'));
  await db.clearDb();
  admin = await createUser({ role: 'admin', costCenters: undefined });
  clerk = await createUser({ permissions: ['addTransactions'], costCenters: ['servitek'] });
  item = await Item.create({ costCenter: 'servitek', itemId: 'ITM-00001', code: '2.25-17 TUBE', brand: 'IZUMI' });
});
afterEach(() => vi.useRealTimers());

const as = (user: TestUser) => ({
  get: (path: string) => request(app).get(path).set('Cookie', authCookie(user)),
  post: (path: string, body?: object) => request(app).post(path).set('Cookie', authCookie(user)).send(body),
  patch: (path: string, body?: object) => request(app).patch(path).set('Cookie', authCookie(user)).send(body),
  delete: (path: string) => request(app).delete(path).set('Cookie', authCookie(user)),
});

// Adds an entry through the API as the clerk and returns the saved transaction.
async function add(type: string, quantity: number, date = '2026-11-20', extra = {}) {
  const res = await as(clerk).post('/api/transactions', { itemId: item.id, date, type, quantity, ...extra });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.transaction;
}
const balance = async () => (await Item.findById(item._id))!.balance;
const day = (text: string) => new Date(`${text}T00:00:00.000Z`);

describe('POST /api/transactions (Add Transaction)', () => {
  it('saves IN and OUT entries and updates the balance', async () => {
    await add('IN', 10);
    const res = await as(clerk).post('/api/transactions', { itemId: item.id, date: '2026-11-21', type: 'out', quantity: '3' });

    expect(res.status).toBe(201);
    expect(res.body.transaction).toMatchObject({ type: 'OUT', quantity: 3, endingBalance: 7 });
    expect(res.body.item.balance).toBe(7);
    expect(await balance()).toBe(7);
  });

  it('cleans up the customer name', async () => {
    const entry = await add('OUT', 1, '2026-11-20', { customerName: '  juan   dela  cruz ' });
    expect(entry.customerName).toBe('JUAN DELA CRUZ');
  });

  it('keeps needed-by and notes on reservations only', async () => {
    const reserve = await add('RESERVE', 2, '2026-11-20', { neededBy: '2026-12-05', notes: 'for pickup' });
    const out = await add('OUT', 1, '2026-11-20', { neededBy: '2026-12-05', notes: 'ignored' });

    expect(reserve).toMatchObject({ neededBy: day('2026-12-05').toISOString(), notes: 'for pickup' });
    expect(out.notes).toBe('');
    expect(out.neededBy).toBeUndefined();
  });

  it('re-runs the ledger for a back-dated entry', async () => {
    await add('IN', 10, '2026-11-10');
    const later = await add('OUT', 4, '2026-11-20');
    await add('OUT', 1, '2026-11-15'); // entered after, dated before

    expect((await Transaction.findById(later._id))!.endingBalance).toBe(5);
  });

  it('allows going below zero (more out than on hand)', async () => {
    await add('IN', 1);
    await add('OUT', 3);
    expect(await balance()).toBe(-2);
  });

  // Current behaviour, pinned on purpose: only physical counts refuse future dates.
  it('accepts a future date', async () => {
    const entry = await add('IN', 1, '2026-12-25');
    expect(entry.date).toBe(day('2026-12-25').toISOString());
  });

  it('writes an audit entry', async () => {
    await add('IN', 5);
    const log = await AuditLog.findOne({ action: 'transaction.create' }).lean();
    expect(log!.details).toMatchObject({ type: 'IN', quantity: 5 });
    expect(log!.costCenter).toBe('servitek');
  });

  it.each([
    [{ type: 'ADJUST' }, 'Choose IN, OUT or RESERVE'],
    [{ quantity: 0 }, 'Quantity must be a whole number of at least 1'],
    [{ quantity: 1.5 }, 'Quantity must be a whole number of at least 1'],
    [{ date: '2026-13-01' }, 'Date is not a valid date'],
    [{ itemId: 'nope' }, 'Item is not valid'],
  ])('refuses %j', async (change, message) => {
    const res = await as(clerk).post('/api/transactions', { itemId: item.id, date: '2026-11-20', type: 'IN', quantity: 1, ...change });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe(message);
    expect(await Transaction.countDocuments()).toBe(0);
  });

  it("refuses an item from another cost center as if it didn't exist", async () => {
    const other = await Item.create({ costCenter: 'carlota', code: 'OTHER' });
    const res = await as(clerk).post('/api/transactions', { itemId: other.id, date: '2026-11-20', type: 'IN', quantity: 1 });
    expect(res.status).toBe(404);
  });

  it('refuses an archived item and saves nothing', async () => {
    await Item.updateOne({ _id: item._id }, { archivedAt: new Date() });
    const res = await as(clerk).post('/api/transactions', { itemId: item.id, date: '2026-11-20', type: 'IN', quantity: 1 });
    expect(res.status).toBe(409);
    expect(await Transaction.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'transaction.create' })).toBe(0);
  });

  it('is read-only for users who can only view transactions', async () => {
    const viewer = await createUser({ permissions: ['viewTransactions'] });
    const res = await as(viewer).post('/api/transactions', { itemId: item.id, date: '2026-11-20', type: 'IN', quantity: 1 });
    expect(res.status).toBe(403);
  });
});

describe('reservations', () => {
  it('deducts a reservation until it is confirmed out, without changing the balance again', async () => {
    await add('IN', 10);
    const reserve = await add('RESERVE', 3);
    expect(await balance()).toBe(7);

    const res = await as(clerk).post(`/api/transactions/${reserve._id}/release`, { date: '2026-11-27' });

    expect(res.status).toBe(200);
    expect(res.body.transaction).toMatchObject({ type: 'OUT', date: day('2026-11-27').toISOString() });
    expect(res.body.transaction.releasedBy).toBe(clerk.id);
    expect(await balance()).toBe(7);
  });

  it("makes the time it was confirmed out the item's last transaction time", async () => {
    const reserve = await add('RESERVE', 1);
    expect((await Item.findById(item._id))!.lastTransactionAt).toEqual(new Date(reserve.createdAt));

    vi.setSystemTime(new Date('2026-11-28T15:42:00+08:00'));
    const res = await as(clerk).post(`/api/transactions/${reserve._id}/release`, {});

    expect(res.body.item.lastTransactionAt).toBe(res.body.transaction.releasedAt);
    expect(res.body.item.lastTransactionAt).toBe('2026-11-28T07:42:00.000Z');
  });

  it('confirms out today when no date is given', async () => {
    const reserve = await add('RESERVE', 1);
    const res = await as(clerk).post(`/api/transactions/${reserve._id}/release`, {});
    expect(res.body.transaction.date).toBe(day('2026-11-28').toISOString());
  });

  it('gives the stock back when a reservation is cancelled', async () => {
    await add('IN', 10);
    const reserve = await add('RESERVE', 3);

    const res = await as(clerk).delete(`/api/transactions/${reserve._id}`);

    expect(res.status).toBe(200);
    expect(res.body.item.balance).toBe(10);
    expect(await Transaction.findById(reserve._id)).toBeNull();
    expect(await AuditLog.countDocuments({ action: 'transaction.cancel' })).toBe(1);
  });

  it('only releases or cancels entries that are still reservations', async () => {
    const entry = await add('IN', 5);
    expect((await as(clerk).post(`/api/transactions/${entry._id}/release`, {})).status).toBe(409);
    expect((await as(clerk).delete(`/api/transactions/${entry._id}`)).status).toBe(409);
    expect(await Transaction.findById(entry._id)).not.toBeNull();
  });

  it("can't release or cancel another cost center's reservation", async () => {
    const reserve = await add('RESERVE', 1);
    const carlotaClerk = await createUser({ permissions: ['addTransactions'], costCenters: ['carlota'] });

    expect((await as(carlotaClerk).post(`/api/transactions/${reserve._id}/release`, {})).status).toBe(404);
    expect((await as(carlotaClerk).delete(`/api/transactions/${reserve._id}`)).status).toBe(404);
    expect((await Transaction.findById(reserve._id))!.type).toBe('RESERVE');
  });
});

describe('Adjust to Count (physical count)', () => {
  beforeEach(async () => {
    await add('IN', 10, '2026-11-10');
    await add('RESERVE', 2, '2026-11-12'); // on the shelf, so counted
  });

  it('previews the system balance and pending reservations on the count date', async () => {
    const res = await as(admin).get(`/api/transactions/adjust/preview?itemId=${item.id}&date=2026-11-20`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ systemBalance: 8, reserved: 2 });
  });

  it('sets the balance to the count less the reservations', async () => {
    const res = await as(admin).post('/api/transactions/adjust', { itemId: item.id, date: '2026-11-20', countedQuantity: 7 });

    expect(res.status).toBe(201);
    expect(res.body.verified).toBe(false);
    expect(res.body.transaction).toMatchObject({ type: 'ADJUST', countedQuantity: 7, adjustment: -3, quantity: 3 });
    expect(res.body.item.balance).toBe(5);
  });

  it('saves no entry when the count matches, and logs it as verified', async () => {
    const res = await as(admin).post('/api/transactions/adjust', { itemId: item.id, date: '2026-11-20', countedQuantity: 10 });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ verified: true, transaction: null });
    expect(await Transaction.countDocuments({ type: 'ADJUST' })).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'transaction.count_verified' })).toBe(1);
  });

  it('counts as of the end of the count date, ignoring later entries', async () => {
    await add('OUT', 5, '2026-11-25');
    await as(admin).post('/api/transactions/adjust', { itemId: item.id, date: '2026-11-20', countedQuantity: 9 });
    // Nov 20: 9 counted - 2 reserved = 7. Then 5 out on Nov 25.
    expect(await balance()).toBe(2);
  });

  it('refuses a future count date', async () => {
    const res = await as(admin).post('/api/transactions/adjust', { itemId: item.id, date: '2026-11-29', countedQuantity: 1 });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('The count date can’t be in the future');
  });

  it('is for admins only', async () => {
    const res = await as(clerk).post('/api/transactions/adjust', { itemId: item.id, countedQuantity: 1 });
    expect(res.status).toBe(403);
  });
});

describe('rollback', () => {
  it('removes the entry as if it was never recorded', async () => {
    await add('IN', 10);
    const out = await add('OUT', 4);

    const res = await as(admin).post(`/api/transactions/${out._id}/rollback`);

    expect(res.status).toBe(200);
    expect(res.body.item.balance).toBe(10);
    expect(await Transaction.findById(out._id)).toBeNull();
    expect(await AuditLog.countDocuments({ action: 'transaction.rollback' })).toBe(1);
  });

  it('refuses the balance forwarded', async () => {
    const opening = await Transaction.create({ item: item._id, date: day('2026-11-01'), type: 'IN', quantity: 5, isBalanceForwarded: true });
    const res = await as(admin).post(`/api/transactions/${opening._id}/rollback`);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Edit Item/);
  });

  it('needs rollbackTransactions', async () => {
    const entry = await add('IN', 1);
    expect((await as(clerk).post(`/api/transactions/${entry._id}/rollback`)).status).toBe(403);
  });

  it('lets a warehouse user with rollbackTransactions roll back', async () => {
    const entry = await add('IN', 1);
    const keeper = await createUser({ permissions: ['addTransactions', 'rollbackTransactions'], costCenters: ['servitek'] });
    expect((await as(keeper).post(`/api/transactions/${entry._id}/rollback`)).status).toBe(200);
    expect(await Transaction.findById(entry._id)).toBeNull();
  });
});

describe('PATCH /api/transactions/:id (edit)', () => {
  it('changes the quantity and date, re-runs the ledger and records what changed', async () => {
    await add('IN', 10, '2026-11-10');
    const out = await add('OUT', 2, '2026-11-20');

    const res = await as(admin).patch(`/api/transactions/${out._id}`, { quantity: 5, date: '2026-11-21' });

    expect(res.status).toBe(200);
    expect(res.body.transaction).toMatchObject({ quantity: 5, endingBalance: 5 });
    expect(res.body.item.balance).toBe(5);
    const log = await AuditLog.findOne({ action: 'transaction.update' }).lean();
    expect(Object.keys(log!.changes).sort()).toEqual(['date', 'quantity']);
  });

  it('switches between IN and OUT', async () => {
    const entry = await add('IN', 3);
    const res = await as(admin).patch(`/api/transactions/${entry._id}`, { type: 'out' });
    expect(res.body.transaction.type).toBe('OUT');
    expect(res.body.item.balance).toBe(-3);
  });

  it.each([
    ['IN', 'RESERVE'],
    ['RESERVE', 'OUT'],
  ])("won't turn %s into %s", async (from, to) => {
    const entry = await add(from, 1);
    const res = await as(admin).patch(`/api/transactions/${entry._id}`, { type: to });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/only change between IN and OUT/);
  });

  it('keeps needed-by and notes for reservations', async () => {
    const entry = await add('IN', 1);
    const res = await as(admin).patch(`/api/transactions/${entry._id}`, { notes: 'hello' });
    expect(res.status).toBe(400);

    const reserve = await add('RESERVE', 1);
    const ok = await as(admin).patch(`/api/transactions/${reserve._id}`, { notes: 'hello', neededBy: '2026-12-01' });
    expect(ok.body.transaction.notes).toBe('hello');
  });

  it("won't edit a physical count", async () => {
    await add('IN', 5);
    const { body } = await as(admin).post('/api/transactions/adjust', { itemId: item.id, date: '2026-11-20', countedQuantity: 3 });
    const res = await as(admin).patch(`/api/transactions/${body.transaction._id}`, { quantity: 1 });
    expect(res.status).toBe(409);
  });

  describe('the balance forwarded', () => {
    let opening: InstanceType<typeof Transaction>;
    beforeEach(async () => {
      opening = await Transaction.create({ item: item._id, date: day('2026-11-01'), type: 'IN', quantity: 5, isBalanceForwarded: true });
      await add('OUT', 1, '2026-11-10');
    });

    it('only lets the date change', async () => {
      const res = await as(admin).patch(`/api/transactions/${opening._id}`, { quantity: 9 });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Edit Item/);
    });

    it("can't be dated after the item's first entry", async () => {
      const res = await as(admin).patch(`/api/transactions/${opening._id}`, { date: '2026-11-11' });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe("The balance forwarded date can't be after the item's first transaction (11/10/2026).");
    });

    it('can be moved up to that first entry', async () => {
      const res = await as(admin).patch(`/api/transactions/${opening._id}`, { date: '2026-11-10' });
      expect(res.status).toBe(200);
      expect(res.body.transaction.date).toBe(day('2026-11-10').toISOString());
    });
  });

  it('saves nothing and recalculates nothing when nothing changed', async () => {
    const entry = await add('IN', 2);
    const res = await as(admin).patch(`/api/transactions/${entry._id}`, { quantity: 2 });
    expect(res.status).toBe(200);
    expect(res.body.item).toBeNull();
    expect(await AuditLog.countDocuments({ action: 'transaction.update' })).toBe(0);
  });

  it('needs editTransactions', async () => {
    const entry = await add('IN', 1);
    expect((await as(clerk).patch(`/api/transactions/${entry._id}`, { quantity: 2 })).status).toBe(403);
  });

  it('lets a warehouse user with editTransactions edit', async () => {
    const entry = await add('IN', 1);
    const keeper = await createUser({ permissions: ['addTransactions', 'editTransactions'], costCenters: ['servitek'] });
    const res = await as(keeper).patch(`/api/transactions/${entry._id}`, { quantity: 2 });
    expect(res.status).toBe(200);
    expect(await balance()).toBe(2);
  });
});

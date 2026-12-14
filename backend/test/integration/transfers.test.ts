import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';
import type { TestUser } from '../helpers/factories';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const Transaction = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const StockTransfer = require('../../src/models/StockTransfer') as typeof import('../../src/models/StockTransfer');
const AuditLog = require('../../src/models/AuditLog') as typeof import('../../src/models/AuditLog');
type ItemDoc = InstanceType<typeof Item>;

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());

let admin: TestUser;
let clerk: TestUser; // works in Servitek and Carlota
let tube: ItemDoc; // Servitek
let tube2: ItemDoc; // Carlota
let tire: ItemDoc; // Servitek
let tire2: ItemDoc; // Carlota
beforeEach(async () => {
  await db.clearDb();
  admin = await createUser({ role: 'admin', costCenters: undefined });
  clerk = await createUser({ permissions: ['addTransactions'], costCenters: ['servitek', 'carlota'] });
  [tube, tire, tube2, tire2] = await Item.create([
    { costCenter: 'servitek', itemId: 'ITM-00001', code: 'TUBE' },
    { costCenter: 'servitek', itemId: 'ITM-00002', code: 'TIRE' },
    { costCenter: 'carlota', itemId: 'ITM-00003', code: 'TUBE' },
    { costCenter: 'carlota', itemId: 'ITM-00004', code: 'TIRE' },
  ]);
});

const transfer = (user: TestUser, body: object = {}) =>
  as(user).post('/api/transfers', {
    fromCostCenter: 'servitek',
    toCostCenter: 'carlota',
    date: '2026-11-20',
    reference: '1234',
    lines: [{ fromItemId: tube.id, toItemId: tube2.id, quantity: 4 }],
    ...body,
  });
const balanceOf = async (item: ItemDoc) => (await Item.findById(item._id))!.balance;
const legs = () => Transaction.find({ transfer: { $exists: true } }).sort({ _id: 1 }).lean();

describe('POST /api/transfers', () => {
  it('moves stock: an OUT in From and an IN in To, linked to each other', async () => {
    const res = await transfer(clerk);

    expect(res.status).toBe(201);
    expect(await balanceOf(tube)).toBe(-4);
    expect(await balanceOf(tube2)).toBe(4);

    const [out, inLeg] = await legs();
    expect(out).toMatchObject({ type: 'OUT', quantity: 4, customerName: 'TRANSFER TO CARLOTA - No. 1234' });
    expect(inLeg).toMatchObject({ type: 'IN', quantity: 4, customerName: 'TRANSFER FROM SERVITEK (#2 - #7) - No. 1234' });
    expect(String(out.transfer)).toBe(res.body.transfer._id);
    expect(res.body.transfer.lines[0]).toMatchObject({ outTransaction: String(out._id), inTransaction: String(inLeg._id) });
  });

  it('keeps a different quantity on each side (1 box out, 12 pieces in)', async () => {
    await transfer(clerk, { lines: [{ fromItemId: tube.id, toItemId: tube2.id, outQuantity: 1, inQuantity: 12 }] });
    expect(await balanceOf(tube)).toBe(-1);
    expect(await balanceOf(tube2)).toBe(12);
  });

  it('records the transfer in both cost centers’ Activity logs', async () => {
    await transfer(clerk);
    const logs = await AuditLog.find({ action: 'transfer.create' }).lean();
    expect(logs.map((l) => l.costCenter).sort()).toEqual(['carlota', 'servitek']);
  });

  it.each([
    [{ toCostCenter: 'servitek' }, 400, 'From and To must be different cost centers'],
    [{ toCostCenter: 'mars' }, 400, 'Choose the From and To cost centers'],
    [{ reference: 'No. 12' }, 400, 'Reference no.: type only the number (e.g. 1234)'],
    [{ lines: [] }, 400, 'Enter at least one item to transfer'],
    [{ lines: [{ quantity: 1 }] }, 400, 'Line 1: From item is not valid'],
  ])('refuses %j', async (change, status, message) => {
    const res = await transfer(clerk, change);
    expect(res.status).toBe(status);
    expect(res.body.message).toBe(message);
  });

  it('allows at most 12 lines', async () => {
    const line = { fromItemId: tube.id, toItemId: tube2.id, quantity: 1 };
    expect((await transfer(clerk, { lines: Array(12).fill(line) })).status).toBe(201);
    expect((await transfer(clerk, { lines: Array(13).fill(line) })).status).toBe(400);
  });

  it("only moves stock between the user's own cost centers", async () => {
    const servitekOnly = await createUser({ permissions: ['addTransactions'], costCenters: ['servitek'] });
    const res = await transfer(servitekOnly);
    expect(res.status).toBe(403);
    expect(res.body.message).toBe("You can only transfer between cost centers you're assigned to");
  });

  it('saves nothing when an item is in the wrong cost center', async () => {
    const res = await transfer(clerk, { lines: [{ fromItemId: tube.id, toItemId: tire.id, quantity: 1 }] });
    expect(res.status).toBe(404);
    expect(res.body.message).toBe("Line 1: the To item isn't in Carlota");
    expect(await Transaction.countDocuments()).toBe(0);
    expect(await StockTransfer.countDocuments()).toBe(0);
  });

  it('saves nothing when an item on a later line is archived', async () => {
    await Item.updateOne({ _id: tire2._id }, { archivedAt: new Date() });
    const res = await transfer(clerk, {
      lines: [
        { fromItemId: tube.id, toItemId: tube2.id, quantity: 1 },
        { fromItemId: tire.id, toItemId: tire2.id, quantity: 1 },
      ],
    });
    expect(res.status).toBe(409);
    expect(await Transaction.countDocuments()).toBe(0);
    expect(await balanceOf(tube)).toBe(0);
  });

  it('needs the addTransactions permission', async () => {
    const viewer = await createUser({ permissions: ['viewTransactions'], costCenters: ['servitek', 'carlota'] });
    expect((await transfer(viewer)).status).toBe(403);
  });
});

describe('rolling back a transfer line', () => {
  it('removes both legs, whichever side is rolled back, and the transfer with its last line', async () => {
    await transfer(clerk);
    const [, inLeg] = await legs();

    const res = await as(admin, 'carlota').post(`/api/transactions/${inLeg._id}/rollback`);

    expect(res.status).toBe(200);
    expect(await Transaction.countDocuments()).toBe(0);
    expect(await StockTransfer.countDocuments()).toBe(0);
    expect(await balanceOf(tube)).toBe(0);
    expect(await balanceOf(tube2)).toBe(0);
    const logs = await AuditLog.find({ action: 'transfer.rollback' }).lean();
    expect(logs.map((l) => l.costCenter).sort()).toEqual(['carlota', 'servitek']);
  });

  it('keeps the other lines of the transfer', async () => {
    await transfer(clerk, {
      lines: [
        { fromItemId: tube.id, toItemId: tube2.id, quantity: 2 },
        { fromItemId: tire.id, toItemId: tire2.id, quantity: 3 },
      ],
    });
    const [out] = await legs();

    await as(admin).post(`/api/transactions/${out._id}/rollback`);

    const saved = await StockTransfer.findOne().lean();
    expect(saved!.lines).toHaveLength(1);
    expect(String(saved!.lines[0].fromItem)).toBe(tire.id);
    expect(await Transaction.countDocuments()).toBe(2); // only the tire line's legs are left
    expect(await balanceOf(tube)).toBe(0);
    expect(await balanceOf(tube2)).toBe(0);
    expect(await balanceOf(tire)).toBe(-3);
    expect(await balanceOf(tire2)).toBe(3);
  });

  it("is refused when the other side's item is archived", async () => {
    await transfer(clerk);
    await Item.updateOne({ _id: tube2._id }, { archivedAt: new Date() });
    const [out] = await legs();

    const res = await as(admin).post(`/api/transactions/${out._id}/rollback`);

    expect(res.status).toBe(409);
    expect(await Transaction.countDocuments()).toBe(2);
  });
});

describe('editing a transfer leg', () => {
  it('moves both legs and the transfer to a new date', async () => {
    const { body } = await transfer(clerk);
    const [out, inLeg] = await legs();

    const res = await as(admin).patch(`/api/transactions/${out._id}`, { date: '2026-11-22' });

    expect(res.status).toBe(200);
    expect((await Transaction.findById(inLeg._id))!.date.toISOString()).toBe('2026-11-22T00:00:00.000Z');
    expect((await StockTransfer.findById(body.transfer._id))!.date.toISOString()).toBe('2026-11-22T00:00:00.000Z');
    expect(await AuditLog.countDocuments({ action: 'transaction.update', costCenter: 'carlota' })).toBe(1);
  });

  it("changes only this side's quantity", async () => {
    const { body } = await transfer(clerk);
    const [, inLeg] = await legs();

    await as(admin, 'carlota').patch(`/api/transactions/${inLeg._id}`, { quantity: 10 });

    expect(await balanceOf(tube)).toBe(-4);
    expect(await balanceOf(tube2)).toBe(10);
    const [line] = (await StockTransfer.findById(body.transfer._id))!.lines;
    expect([line.outQuantity, line.inQuantity]).toEqual([4, 10]);
  });

  it('keeps OUT / IN types', async () => {
    await transfer(clerk);
    const [out] = await legs();
    const res = await as(admin).patch(`/api/transactions/${out._id}`, { type: 'IN' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/keep their OUT \/ IN type/);
  });
});

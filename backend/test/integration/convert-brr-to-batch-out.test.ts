import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';
import type { Model as MongooseModel } from 'mongoose';
import type { TestUser } from '../helpers/factories';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const Transaction = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const { LEDGER_ORDER } = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const ReceivingReport = require('../../src/models/ReceivingReport') as typeof import('../../src/models/ReceivingReport');
const AuditLog = require('../../src/models/AuditLog') as typeof import('../../src/models/AuditLog');
const { walkLedger } = require('../../src/services/balance.service') as typeof import('../../src/services/balance.service');
const { parseArgs, assertDatabase, planConversion, applyConversion } = require('../../scripts/convert-brr-to-batch-out') as typeof import('../../scripts/convert-brr-to-batch-out');
type ItemDoc = InstanceType<typeof Item>;

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());

let admin: TestUser;
let grace: TestUser;
let otherCarlota: TestUser;
let servitekClerk: TestUser;
let tube: ItemDoc;
let tire: ItemDoc;
let servitekTube: ItemDoc;
const args = { costCenter: 'carlota' as const, from: null, to: null };

const brr = (user: TestUser, costCenter: string, body: object) =>
  as(user, costCenter).post('/api/receiving-reports', { date: '2026-12-01', customerName: 'bis# 1', receivedBy: 'grace', ...body });
const batchOut = (user: TestUser, costCenter: string, body: object) =>
  as(user, costCenter).post('/api/receiving-reports/out', { date: '2026-12-01', customerName: 'bis# 2', releasedBy: 'grace', ...body });
const balanceOf = async (item: ItemDoc) => (await Item.findById(item._id))!.balance;

// Every document of a collection, for "nothing else changed" checks.
// Any of the app's models.
const snapshot = async (Model: MongooseModel<any>, filter = {}) => JSON.stringify(await Model.find(filter).sort({ _id: 1 }).lean());

beforeEach(async () => {
  await db.clearDb();
  admin = await createUser({ role: 'admin', userId: 'boss', costCenters: undefined });
  grace = await createUser({ userId: 'grace_warehouse', permissions: ['addTransactions'], costCenters: ['carlota'] });
  otherCarlota = await createUser({ permissions: ['addTransactions'], costCenters: ['carlota'] });
  servitekClerk = await createUser({ permissions: ['addTransactions'], costCenters: ['servitek'] });
  [tube, tire, servitekTube] = await Item.create([
    { costCenter: 'carlota', itemId: 'ITM-00001', code: 'TUBE' },
    { costCenter: 'carlota', itemId: 'ITM-00002', code: 'TIRE' },
    { costCenter: 'servitek', itemId: 'ITM-00003', code: 'TUBE' },
  ]);

  // Grace's mistakes: two receiving reports that should have been Batch Outs.
  expect((await brr(grace, 'carlota', { reportNo: '100', lines: [{ itemId: tube.id, quantity: 5 }, { itemId: tire.id, quantity: 2 }] })).status).toBe(201);
  expect((await brr(grace, 'carlota', { reportNo: '101', lines: [{ itemId: tube.id, quantity: 3 }] })).status).toBe(201);
  // Grace's correct Batch Out, a real receiving by someone else in Carlota, and one in another cost center.
  expect((await batchOut(grace, 'carlota', { reportNo: '200', lines: [{ itemId: tube.id, quantity: 1 }] })).status).toBe(201);
  expect((await brr(otherCarlota, 'carlota', { reportNo: '300', lines: [{ itemId: tire.id, quantity: 10 }] })).status).toBe(201);
  expect((await brr(servitekClerk, 'servitek', { reportNo: '100', lines: [{ itemId: servitekTube.id, quantity: 4 }] })).status).toBe(201);
});

const plan = () => planConversion({ ...args, worker: grace });
const graceSlips = () => ReceivingReport.find({ createdBy: grace._id, reportNo: { $in: ['100', '101'] } }).sort({ reportNo: 1 }).lean();

describe('dry run', () => {
  it("finds only the worker's receiving reports in the cost center, and changes nothing", async () => {
    const before = await Promise.all([snapshot(Transaction), snapshot(ReceivingReport), snapshot(Item)]);
    const p = await plan();

    expect(p.problems).toEqual([]);
    expect(p.slips.map((s) => s.reportNo)).toEqual(['100', '101']);
    expect(p.entries).toHaveLength(3);
    expect(p.itemRows.map(({ item, before: b, after }) => [item.itemId, b, after])).toEqual([
      ['ITM-00001', 7, -9], // 5 + 3 − 1  →  −5 − 3 − 1
      ['ITM-00002', 12, 8], // 2 + 10     →  −2 + 10
    ]);
    expect(await Promise.all([snapshot(Transaction), snapshot(ReceivingReport), snapshot(Item)])).toEqual(before);
  });

  it('stops on an IN entry by the worker that is not on a slip', async () => {
    const res = await as(grace, 'carlota').post('/api/transactions', { itemId: tube.id, date: '2026-12-01', type: 'IN', quantity: 1 });
    expect(res.status).toBe(201);
    expect((await plan()).problems).toEqual(['1 IN entry by grace_warehouse not on a receiving report (not handled)']);
  });

  it('only looks at slips in the --from/--to range', async () => {
    expect((await planConversion({ ...args, worker: grace, from: new Date('2026-12-02T00:00:00Z') })).slips).toEqual([]);
  });
});

describe('apply', () => {
  it('turns the slips into Batch Outs and their entries into OUT, keeping everything else', async () => {
    const entriesBefore = await Transaction.find({ createdBy: grace._id, type: 'IN' }).sort({ _id: 1 }).lean();
    const untouchedEntries = await snapshot(Transaction, { _id: { $nin: entriesBefore.map((e) => e._id) } });
    const otherSlips = await snapshot(ReceivingReport, { _id: { $nin: (await graceSlips()).map((s) => s._id) } });
    const servitekItem = await snapshot(Item, { costCenter: 'servitek' });
    const servitekEntries = await snapshot(Transaction, { item: servitekTube._id });

    const result = await applyConversion(await plan(), { ...args, worker: grace }, admin);
    expect(result).toMatchObject({ entries: 3, slips: 2 });

    // Grace's entries: OUT now, and nothing else about them changed.
    const entriesAfter = await Transaction.find({ _id: { $in: entriesBefore.map((e) => e._id) } }).sort({ _id: 1 }).lean();
    expect(entriesAfter.map((e) => e.type)).toEqual(['OUT', 'OUT', 'OUT']);
    entriesAfter.forEach((after, i) => {
      const before = entriesBefore[i];
      for (const field of ['item', 'date', 'quantity', 'customerName', 'createdBy', 'createdAt']) {
        expect(String(after[field as keyof typeof after])).toBe(String(before[field as keyof typeof before]));
      }
    });

    // The slips are Batch Outs with the same number, date and lines.
    const slips = await graceSlips();
    expect(slips.map((s) => [s.reportNo, s.kind, s.releasedBy, s.receivedBy])).toEqual([
      ['100', 'OUT', 'GRACE', ''],
      ['101', 'OUT', 'GRACE', ''],
    ]);

    // Balances and every entry's running balance follow the ledger.
    expect(await balanceOf(tube)).toBe(-9);
    expect(await balanceOf(tire)).toBe(8);
    for (const item of [tube, tire]) {
      const ledger = await Transaction.find({ item: item._id }).sort(LEDGER_ORDER).lean();
      expect(ledger.map((e) => e.endingBalance)).toEqual(walkLedger(ledger).steps.map((s) => s.endingBalance));
    }

    // Nothing outside Grace's two receiving reports changed. Other cost centers: not even a byte.
    expect(await snapshot(Transaction, { item: servitekTube._id })).toBe(servitekEntries);
    expect(await snapshot(Item, { costCenter: 'servitek' })).toBe(servitekItem);
    expect(await snapshot(ReceivingReport, { _id: { $nin: slips.map((s) => s._id) } })).toBe(otherSlips);
    // Other Carlota entries on the same items: only their recalculated running balance may move.
    const withoutBalance = (json: string) =>
      JSON.parse(json).map(({ endingBalance, updatedAt, ...rest }: Record<string, unknown>) => rest);
    expect(withoutBalance(await snapshot(Transaction, { _id: { $nin: entriesBefore.map((e) => e._id) } }))).toEqual(
      withoutBalance(untouchedEntries),
    );

    // One Activity log entry per entry, by the admin, in Carlota.
    const logs = await AuditLog.find({ action: 'transaction.update' }).lean();
    expect(logs).toHaveLength(3);
    expect(logs.every((l) => l.costCenter === 'carlota' && l.actor!.userId === 'boss' && l.changes.type.to === 'OUT')).toBe(true);

    // The Transaction Report shows them as OUT.
    const report = await as(admin, 'carlota').get('/api/reports/transactions?from=2026-12-01&to=2026-12-01');
    expect(report.body.totals).toMatchObject({ in: 10, out: 11 });
  });

  it('finds nothing the second time', async () => {
    await applyConversion(await plan(), { ...args, worker: grace }, admin);
    const again = await plan();
    expect(again.slips).toEqual([]);
    expect(again.problems).toEqual([]);
  });

  it('changes nothing when an entry changed since the plan was made', async () => {
    const p = await plan();
    await Transaction.updateOne({ _id: p.entries[0]._id }, { type: 'OUT' });
    const before = await Promise.all([snapshot(Transaction), snapshot(ReceivingReport), snapshot(Item)]);

    await expect(applyConversion(p, { ...args, worker: grace }, admin)).rejects.toThrow(/Expected to change 3 entries but matched 2/);
    expect(await Promise.all([snapshot(Transaction), snapshot(ReceivingReport), snapshot(Item)])).toEqual(before);
    expect(await AuditLog.countDocuments({ action: 'transaction.update' })).toBe(0);
  });
});

describe('arguments and database guard', () => {
  const base = ['--cost-center=carlota', '--worker=Grace_Warehouse', '--by=boss'];

  it('requires --expect-db', () => {
    expect(() => parseArgs(base)).toThrow(/--expect-db is required/);
    expect(parseArgs([...base, '--expect-db=ebr_inventory_staging'])).toMatchObject({
      costCenter: 'carlota',
      worker: 'grace_warehouse',
      expectDb: 'ebr_inventory_staging',
      apply: false,
    });
  });

  it('refuses an unknown cost center or argument', () => {
    expect(() => parseArgs(['--cost-center=nowhere', '--worker=a', '--by=b', '--expect-db=x'])).toThrow(/must be a cost center/);
    expect(() => parseArgs([...base, '--expect-db=x', '--confirm'])).toThrow(/Unknown argument "--confirm"/);
  });

  it('refuses to run against a database other than --expect-db', () => {
    expect(() => assertDatabase('ebr_inventory')).toThrow(/Connected to database "ebr_test", but --expect-db is "ebr_inventory"/);
    expect(() => assertDatabase('ebr_test')).not.toThrow();
  });
});

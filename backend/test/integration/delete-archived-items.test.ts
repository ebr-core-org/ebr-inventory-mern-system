import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';
import type { Model as MongooseModel } from 'mongoose';
import type { TestUser } from '../helpers/factories';

const require = createRequire(import.meta.url);
const fs = require('fs') as typeof import('fs');
const os = require('os') as typeof import('os');
const path = require('path') as typeof import('path');
const mongoose = require('mongoose') as typeof import('mongoose');
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const Transaction = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const ReceivingReport = require('../../src/models/ReceivingReport') as typeof import('../../src/models/ReceivingReport');
const StockTransfer = require('../../src/models/StockTransfer') as typeof import('../../src/models/StockTransfer');
const { parseArgs, assertDatabase, planDeletion, saveBackup, applyDeletion } = require('../../scripts/delete-archived-items') as typeof import('../../scripts/delete-archived-items');
type ItemDoc = InstanceType<typeof Item>;

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());

let admin: TestUser;
let active: ItemDoc;
let old: ItemDoc;
let moved: ItemDoc;
let servitekOld: ItemDoc;
let servitekActive: ItemDoc;

// Any of the app's models.
const snapshot = async (Model: MongooseModel<any>, filter = {}) => JSON.stringify(await Model.find(filter).sort({ _id: 1 }).lean());
const everything = () => Promise.all([Item, Transaction, ReceivingReport, StockTransfer].map((Model) => snapshot(Model)));
const post = async (costCenter: string, url: string, body: object) => {
  const res = await as(admin, costCenter).post(url, { date: '2026-12-01', ...body });
  expect(res.status).toBe(201);
};

beforeEach(async () => {
  await db.clearDb();
  admin = await createUser({ role: 'admin', costCenters: undefined });
  [active, old, moved, servitekOld, servitekActive] = await Item.create([
    { costCenter: 'carlota', itemId: 'ITM-00001', code: 'ACTIVE' },
    { costCenter: 'carlota', itemId: 'ITM-00002', code: 'OLD' },
    { costCenter: 'carlota', itemId: 'ITM-00003', code: 'MOVED' },
    { costCenter: 'servitek', itemId: 'ITM-00004', code: 'OLD' },
    { costCenter: 'servitek', itemId: 'ITM-00005', code: 'MOVED' },
  ]);
  const slip = (costCenter: string, reportNo: string, items: ItemDoc[]) =>
    post(costCenter, '/api/receiving-reports', {
      reportNo,
      customerName: 'bis# 1',
      receivedBy: 'grace',
      lines: items.map((item) => ({ itemId: item.id, quantity: 2 })),
    });
  await slip('carlota', '1', [active, old]); // shared: keeps the active item's line
  await slip('carlota', '2', [old]); // only the archived item: deleted
  await slip('servitek', '3', [servitekOld]);
  await post('carlota', '/api/transfers', {
    fromCostCenter: 'carlota',
    toCostCenter: 'servitek',
    lines: [{ fromItemId: moved.id, toItemId: servitekActive.id, quantity: 1 }],
  });
  await Item.updateMany({ _id: { $in: [old._id, moved._id, servitekOld._id] } }, { archivedAt: new Date() });
});

describe('delete-archived-items', () => {
  it('plans only archived items of the cost center, skips transferred ones, and changes nothing', async () => {
    const before = await everything();
    const plan = await planDeletion('carlota');
    expect(plan.items.map((i) => i.itemId)).toEqual(['ITM-00002']);
    expect(plan.skipped.map((i) => i.itemId)).toEqual(['ITM-00003']);
    expect([plan.transactions.length, plan.slips.length, plan.emptied.length]).toEqual([2, 2, 1]);
    expect(await everything()).toEqual(before);
  });

  it('deletes the planned records and leaves everything else unchanged', async () => {
    const others = { _id: { $ne: old._id } };
    const otherEntries = { item: { $ne: old._id } };
    const unchanged = () =>
      Promise.all([
        snapshot(Item, others),
        snapshot(Transaction, otherEntries),
        snapshot(ReceivingReport, { costCenter: 'servitek' }),
        snapshot(StockTransfer),
      ]);
    const before = await unchanged();

    const { code } = await planDeletion('carlota');
    expect(await applyDeletion('carlota', code)).toEqual({ items: 1, transactions: 2, slipsDeleted: 1, slipsChanged: 1 });

    expect(await unchanged()).toEqual(before);
    expect(await Item.exists({ _id: old._id })).toBeNull();
    expect(await Transaction.countDocuments({ item: old._id })).toBe(0);
    const slips = await ReceivingReport.find({ costCenter: 'carlota' }).lean();
    expect(slips.map((s) => [s.reportNo, s.lines.map((l) => String(l.item))])).toEqual([['1', [active.id]]]);
  });

  it('deletes nothing when a record changed since the preview', async () => {
    const { code } = await planDeletion('carlota');
    await Item.updateOne({ _id: old._id }, { archivedAt: null });
    const before = await everything();
    await expect(applyDeletion('carlota', code)).rejects.toThrow(/changed since the preview/);
    expect(await everything()).toEqual(before);
  });

  it('saves copies that put every record back exactly', async () => {
    const before = await everything();
    const plan = await planDeletion('carlota');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'delete-archived-'));
    try {
      const file = saveBackup(plan, dir);
      await applyDeletion('carlota', plan.code);
      const saved = mongoose.mongo.BSON.EJSON.parse(fs.readFileSync(file, 'utf8'));
      await Item.collection.insertMany(saved.items);
      await Transaction.collection.insertMany(saved.transactions);
      for (const slip of saved.slips) await ReceivingReport.collection.replaceOne({ _id: slip._id }, slip, { upsert: true });
      expect(await everything()).toEqual(before);
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });

  it('refuses the wrong database and bad arguments', () => {
    expect(() => assertDatabase('ebr_inventory')).toThrow(/Nothing was changed/);
    expect(() => parseArgs(['carlota'])).toThrow(/--expect-db is required/);
    expect(() => parseArgs(['nowhere', '--expect-db=x'])).toThrow(/must be a cost center/);
    expect(() => parseArgs(['carlota', '--expect-db=x', '--confirm'])).toThrow(/Unknown argument/);
  });
});

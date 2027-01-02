import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';
import type { TestUser } from '../helpers/factories';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser } = require('../helpers/factories') as typeof import('../helpers/factories');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const AuditLog = require('../../src/models/AuditLog') as typeof import('../../src/models/AuditLog');
const { planThresholds, applyThresholds } = require('../../scripts/set-tires-threshold') as typeof import('../../scripts/set-tires-threshold');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());

let admin: TestUser;

const items = () => Item.find().sort({ itemId: 1 }).select('-updatedAt').lean();
const thresholds = async () => Object.fromEntries((await items()).map((item) => [item.itemId, item.lowStockThreshold]));

beforeEach(async () => {
  await db.clearDb();
  admin = await createUser({ role: 'admin', userId: 'boss', costCenters: undefined });
  await Item.create([
    { costCenter: 'servitek', itemId: 'ITM-00001', category: 'TIRES', code: 'NO THRESHOLD', balance: 3 },
    { costCenter: 'carlota', itemId: 'ITM-00002', category: 'TIRES', code: 'OTHER THRESHOLD', lowStockThreshold: 10 },
    { costCenter: 'carlota', itemId: 'ITM-00003', category: 'TIRES', code: 'ARCHIVED', archivedAt: new Date() },
    { costCenter: 'servitek', itemId: 'ITM-00004', category: 'TIRES', code: 'ALREADY 4', lowStockThreshold: 4 },
    { costCenter: 'servitek', itemId: 'ITM-00005', category: 'MOTORCYCLE TIRES', code: 'MOTORCYCLE' },
    { costCenter: 'servitek', itemId: 'ITM-00006', category: 'RECAP TIRES', code: 'RECAP', lowStockThreshold: 2 },
    { costCenter: 'servitek', itemId: 'ITM-00007', category: 'TUBES', code: 'TUBE', typeDesign: 'TIRE' },
  ]);
});

describe('set-tires-threshold', () => {
  it('plans every TIRES item not at 4 yet, in all warehouses and archived ones too, and changes nothing', async () => {
    const before = await items();

    const plan = await planThresholds();

    expect(plan.map((item) => item.itemId)).toEqual(['ITM-00001', 'ITM-00002', 'ITM-00003']);
    expect(await items()).toEqual(before);
  });

  it('sets only the threshold, only on the planned items, and finds nothing left to do after that', async () => {
    const before = await items();

    expect(await applyThresholds(await planThresholds(), admin)).toBe(3);

    expect(await items()).toEqual(before.map((item, i) => (i < 3 ? { ...item, lowStockThreshold: 4 } : item)));
    expect(await planThresholds()).toEqual([]);
  });

  it('records each change in the Activity log of the item’s warehouse', async () => {
    await applyThresholds(await planThresholds(), admin);

    const logs = await AuditLog.find().sort({ 'target.label': 1 }).lean();
    expect(logs.map((log) => [log.action, log.actor?.userId, log.costCenter, log.target?.label, log.changes])).toEqual([
      ['item.update', 'boss', 'servitek', 'ITM-00001 · NO THRESHOLD', { lowStockThreshold: { from: '', to: 4 } }],
      ['item.update', 'boss', 'carlota', 'ITM-00002 · OTHER THRESHOLD', { lowStockThreshold: { from: 10, to: 4 } }],
      ['item.update', 'boss', 'carlota', 'ITM-00003 · ARCHIVED', { lowStockThreshold: { from: '', to: 4 } }],
    ]);
  });

  it('leaves an item alone when its category or threshold was edited after the plan', async () => {
    const plan = await planThresholds();
    await Item.updateOne({ itemId: 'ITM-00001' }, { category: 'TUBES' });
    await Item.updateOne({ itemId: 'ITM-00002' }, { lowStockThreshold: 6 });

    expect(await applyThresholds(plan, admin)).toBe(1);

    expect(await thresholds()).toMatchObject({ 'ITM-00001': null, 'ITM-00002': 6, 'ITM-00003': 4 });
    expect(await AuditLog.countDocuments()).toBe(1);
  });
});

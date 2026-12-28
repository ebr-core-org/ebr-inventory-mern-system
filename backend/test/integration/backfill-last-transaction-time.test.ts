import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const Transaction = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const { planBackfill, applyBackfill } = require('../../scripts/backfill-last-transaction-time') as typeof import('../../scripts/backfill-last-transaction-time');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(() => db.clearDb());

const day = (text: string) => new Date(`${text}T00:00:00.000Z`);
const EARLY = new Date('2026-11-28T01:00:00.000Z');
const LATE = new Date('2026-11-28T07:42:00.000Z');

const items = () => Item.find().sort({ itemId: 1 }).lean();

// Items as they were saved before lastTransactionAt existed.
beforeEach(async () => {
  const totals = { balance: 5, transactionCount: 2, lastTransactionDate: day('2026-11-05'), lastTransactionType: 'IN' as const };
  const [active, archived] = await Item.create([
    { costCenter: 'servitek', itemId: 'ITM-00001', code: 'ACTIVE', ...totals },
    { costCenter: 'carlota', itemId: 'ITM-00002', code: 'ARCHIVED', ...totals, archivedAt: new Date() },
    { costCenter: 'servitek', itemId: 'ITM-00003', code: 'NO ENTRIES' },
  ]);
  await Transaction.create({ item: active._id, date: day('2026-11-05'), type: 'IN', quantity: 4, createdAt: EARLY });
  await Transaction.create({ item: active._id, date: day('2026-11-03'), type: 'IN', quantity: 1, createdAt: LATE });
  await Transaction.create({ item: archived._id, date: day('2026-11-05'), type: 'OUT', quantity: 1, createdAt: EARLY, releasedAt: LATE });
});

describe('backfill-last-transaction-time', () => {
  it('plans every item with entries, archived ones too, and changes nothing', async () => {
    const before = await items();
    const plan = await planBackfill();
    expect(plan.map((row) => [row.itemId, row.at])).toEqual([['ITM-00001', EARLY], ['ITM-00002', LATE]]);
    expect(await items()).toEqual(before);
  });

  it('writes only lastTransactionAt, and finds nothing left to do after that', async () => {
    const before = await items();

    expect(await applyBackfill(await planBackfill())).toBe(2);

    expect(await items()).toEqual([{ ...before[0], lastTransactionAt: EARLY }, { ...before[1], lastTransactionAt: LATE }, before[2]]);
    expect(await planBackfill()).toEqual([]);
  });

  it('leaves an item alone when a transaction was saved after the plan', async () => {
    const plan = await planBackfill();
    const newer = new Date('2026-11-29T01:00:00.000Z');
    await Item.updateOne({ itemId: 'ITM-00001' }, { lastTransactionAt: newer });

    expect(await applyBackfill(plan)).toBe(1);

    expect((await items())[0].lastTransactionAt).toEqual(newer);
  });
});

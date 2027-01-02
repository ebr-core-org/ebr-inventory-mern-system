// Where prices are kept: hidden fields on the item, and a permanent history (Pricelist FR-1.1, NFR-1.6).
import { createRequire } from 'node:module';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import type { TestUser } from '../helpers/factories';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');

// Made-up prices.
const PRICE_FIELDS = {
  fleetPrice: 100.25,
  wholesalePrice: 110,
  srp: 125.5,
  promo: 'Sample promo',
  fitment: 'Sample vehicle',
  additionalDetails: 'Sample details',
  priceRevision: 3,
};
const SELECT_PRICES = Object.keys(PRICE_FIELDS).map((field) => `+${field}`).join(' ');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());

let admin: TestUser;
beforeEach(async () => {
  await db.clearDb();
  admin = await createUser({ role: 'admin', costCenters: undefined });
});

describe('the price fields of an item', () => {
  const body = { category: 'TUBES', code: '2.25-17 TUBE', brand: 'SAMPLE', typeDesign: 'TUBE' };
  const pricedItem = () => Item.create({ costCenter: 'servitek', itemId: 'ITM-00900', ...body, ...PRICE_FIELDS });
  const savedPrices = (id: unknown) => Item.findById(id).select(SELECT_PRICES).lean();

  it('are saved, but only read when asked for', async () => {
    const { _id } = await pricedItem();

    expect(await savedPrices(_id)).toMatchObject(PRICE_FIELDS);
    const plain = await Item.findById(_id).lean();
    expect(Object.keys(plain!).filter((key) => key in PRICE_FIELDS)).toEqual([]);
  });

  it("aren't sent by the item and transaction endpoints, which don't check viewPricelist", async () => {
    const { _id } = await pricedItem();
    const api = as(admin, 'servitek');
    const entry = { itemId: String(_id), date: '2026-12-01', type: 'IN', quantity: 5, customerName: 'Sample' };

    const responses = {
      create: await api.post('/api/items', { ...body, code: 'ANOTHER ITEM' }),
      edit: await api.patch(`/api/items/${_id}`, { ...body, category: 'TIRES' }),
      list: await api.get('/api/items'),
      search: await api.get('/api/items/search?q=2.25'),
      transaction: await api.post('/api/transactions', entry),
    };

    for (const [name, res] of Object.entries(responses)) {
      expect(res.status, name).toBeLessThan(300);
      const sent = JSON.stringify(res.body);
      expect(Object.keys(PRICE_FIELDS).filter((field) => sent.includes(`"${field}"`)), name).toEqual([]);
    }
    // Neither the edit nor the stock entry changed them.
    expect(await savedPrices(_id)).toMatchObject(PRICE_FIELDS);
  });
});

describe('price history', () => {
  // Loaded here, so the tests above still run without it.
  const load = () => require('../../src/models/PriceHistory') as typeof import('../../src/models/PriceHistory');
  const before = { fleetPrice: null, wholesalePrice: 110, srp: 125.5, promo: '' };
  const after = { fleetPrice: 0, wholesalePrice: 110, srp: 130, promo: 'Sample promo' };
  const saveRecord = async (more = {}) => {
    const PriceHistory = load();
    await PriceHistory.init();
    return PriceHistory.create({
      item: '6720a1b2c3d4e5f601234510',
      itemId: 'ITM-00001',
      code: '2.25-17 TUBE',
      brand: 'SAMPLE',
      category: 'TUBES',
      costCenter: 'servitek',
      before,
      after,
      by: { user: admin._id, userId: admin.userId, name: admin.name },
      source: 'edit',
      ...more,
    });
  };

  it('keeps what changed, who changed it and when, without needing the item', async () => {
    const { _id } = await saveRecord();

    const saved = await load().findById(_id).lean();
    expect(saved).toMatchObject({
      itemId: 'ITM-00001',
      code: '2.25-17 TUBE',
      brand: 'SAMPLE',
      category: 'TUBES',
      costCenter: 'servitek',
      before,
      after,
      by: { userId: admin.userId, name: admin.name },
      source: 'edit',
    });
    expect(saved!.at).toBeInstanceOf(Date);
  });

  it.each(['edit', 'edit-other', 'import'])('can come from %s', async (source) => {
    expect((await saveRecord({ source })).source).toBe(source);
  });

  it('refuses any other source', async () => {
    await expect(saveRecord({ source: 'guess' })).rejects.toThrow(/source/);
  });

  it("can't be changed or deleted", async () => {
    const record = await saveRecord();
    const PriceHistory = load();
    const filter = { _id: record._id };
    const change = { source: 'import' as const };
    const attempts: Record<string, () => Promise<unknown>> = {
      updateOne: async () => PriceHistory.updateOne(filter, change),
      updateMany: async () => PriceHistory.updateMany(filter, change),
      findOneAndUpdate: async () => PriceHistory.findOneAndUpdate(filter, change),
      replaceOne: async () => PriceHistory.replaceOne(filter, change),
      findOneAndReplace: async () => PriceHistory.findOneAndReplace(filter, change),
      deleteOne: async () => PriceHistory.deleteOne(filter),
      deleteMany: async () => PriceHistory.deleteMany({}),
      findOneAndDelete: async () => PriceHistory.findOneAndDelete(filter),
      bulkWrite: async () => PriceHistory.bulkWrite([{ deleteOne: { filter } }]),
      'deleting the loaded record': async () => record.deleteOne(),
      'saving the loaded record again': async () => record.set(change).save(),
    };

    for (const [name, attempt] of Object.entries(attempts)) {
      await expect(attempt(), name).rejects.toThrow('Price history cannot be changed or deleted');
    }
    expect((await PriceHistory.findById(record._id).lean())!.source).toBe('edit');
  });

  it('is never removed by age, unlike the Activity log', async () => {
    await saveRecord();

    const indexes = await load().collection.indexes();
    expect(indexes.map((index) => index.key)).toContainEqual({ item: 1, at: -1, _id: -1 });
    expect(indexes.filter((index) => 'expireAfterSeconds' in index)).toEqual([]);
  });
});

// Reading the pricelist (Pricelist FR-1.1, 1.6, 1.7, 1.10, 1.11).
import { createRequire } from 'node:module';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import type { TestUser } from '../helpers/factories';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());

let viewer: TestUser;
beforeEach(async () => {
  await db.clearDb();
  viewer = await createUser({ role: 'accounting', permissions: ['viewPricelist'], costCenters: ['servitek', 'carlota'] });
});

let seq = 0;
// A saved item. Prices here are made up.
function addItem(fields: Record<string, unknown> = {}) {
  seq += 1;
  const itemId = `ITM-${String(seq).padStart(5, '0')}`;
  return Item.create({ costCenter: 'servitek', itemId, category: 'TIRES', code: `TIRE ${seq}`, brand: 'SAMPLE', ...fields });
}

describe('GET /api/pricelist', () => {
  const list = (query = '', costCenter = 'servitek') => as(viewer, costCenter).get(`/api/pricelist${query}`);
  const codes = (res: { body: { items: { code: string }[] } }) => res.body.items.map((item) => item.code);

  it("sends each item's name, prices, promo and fitment", async () => {
    const item = await addItem({
      code: '155 R12',
      typeDesign: 'TIRE',
      fleetPrice: 100.25,
      wholesalePrice: 110,
      srp: 125.5,
      promo: 'Sample promo',
      fitment: 'Sample vehicle',
      additionalDetails: 'Only in the details',
    });

    const res = await list();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        {
          _id: item.id,
          itemId: item.itemId,
          category: 'TIRES',
          code: '155 R12',
          brand: 'SAMPLE',
          typeDesign: 'TIRE',
          fleetPrice: 100.25,
          wholesalePrice: 110,
          srp: 125.5,
          promo: 'Sample promo',
          fitment: 'Sample vehicle',
        },
      ],
      page: 1,
      limit: 25,
      total: 1,
      totalPages: 1,
    });
  });

  it('tells a price of 0 from one that is not set', async () => {
    await addItem({ srp: 0 });

    const [item] = (await list()).body.items;

    expect(item).toMatchObject({ srp: 0, fleetPrice: null, wholesalePrice: null, promo: '', fitment: '' });
  });

  it('needs viewPricelist', async () => {
    const other = await createUser({ permissions: ['viewItems', 'viewItemStock', 'editItems'] });

    expect((await as(other).get('/api/pricelist')).status).toBe(403);
  });

  it("lists only the picked warehouse's active items, with or without stock", async () => {
    await addItem({ code: 'NO STOCK', balance: 0 });
    await addItem({ code: 'IN STOCK', balance: 5 });
    await addItem({ code: 'ARCHIVED', archivedAt: new Date() });
    await addItem({ code: 'ELSEWHERE', costCenter: 'carlota' });

    expect(codes(await list())).toEqual(['NO STOCK', 'IN STOCK']);
    expect(codes(await list('', 'carlota'))).toEqual(['ELSEWHERE']);
    expect((await list('', 'tyrepro')).status).toBe(403);
  });

  it('finds every word of the search, in any order, in the item ID, description, brand or type', async () => {
    const tire = await addItem({ code: '155 R12', brand: 'ARISUN', typeDesign: 'TIRE' });
    await addItem({ code: '155 R13', brand: 'IZUMI', typeDesign: 'TUBE' });

    expect(codes(await list('?search=arisun%20155'))).toEqual(['155 R12']);
    expect(codes(await list('?search=tube'))).toEqual(['155 R13']);
    expect(codes(await list(`?search=${tire.itemId}`))).toEqual(['155 R12']);
    expect(codes(await list('?search=arisun%20tube'))).toEqual([]);
  });

  it('filters by category and brand, several of each, and by no brand', async () => {
    await addItem({ code: 'A', category: 'TIRES', brand: 'ARISUN' });
    await addItem({ code: 'B', category: 'TUBES', brand: 'IZUMI' });
    await addItem({ code: 'C', category: 'OIL', brand: '' });

    expect(codes(await list('?category=TIRES&category=OIL'))).toEqual(['A', 'C']);
    expect(codes(await list('?brand=ARISUN&brand=IZUMI'))).toEqual(['A', 'B']);
    expect(codes(await list('?category=TIRES&brand=IZUMI'))).toEqual([]);
    expect(codes(await list('?brand=__NONE__'))).toEqual(['C']);
  });

  it('sends one page at a time, by item ID, with the total', async () => {
    const saved = [await addItem(), await addItem(), await addItem()];

    const first = (await list('?limit=2')).body;
    const second = (await list('?limit=2&page=2')).body;

    expect(first).toMatchObject({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect([...first.items, ...second.items].map((item) => item.itemId)).toEqual(saved.map((item) => item.itemId));
    expect(second.items).toHaveLength(1);
    expect((await list('?limit=500')).body.limit).toBe(100);
  });
});

describe('the filter choices', () => {
  it('can be read with only viewPricelist, without stock counts', async () => {
    await addItem({ category: 'TIRES', brand: 'ARISUN', balance: 5 });

    const res = await as(viewer, 'servitek').get('/api/items/facets');

    expect(res.status).toBe(200);
    expect(res.body.brands).toContainEqual({ value: 'ARISUN', count: 1 });
    expect(res.body).not.toHaveProperty('stock');
    expect(res.body).not.toHaveProperty('transacted');
  });

  it("leave out who added items and the balance checks when viewPricelist is the user's only way in", async () => {
    await addItem({ createdBy: viewer._id });

    const res = await as(viewer, 'servitek').get('/api/items/facets');

    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['brands', 'categories', 'typeDesigns']);
    expect(JSON.stringify(res.body)).not.toContain(viewer.name);
  });

  it.each(['viewItems', 'addTransactions', 'viewTransactions', 'viewDailyReport'])(
    'still has them for a user with %s, with or without viewPricelist',
    async (permission) => {
      await addItem({ createdBy: viewer._id });

      for (const permissions of [[permission], [permission, 'viewPricelist']]) {
        const user = await createUser({ permissions });
        const res = await as(user, 'servitek').get('/api/items/facets');

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({
          addedToday: 1,
          addedBy: [{ value: viewer.id, label: viewer.name, count: 1, todayCount: 1 }],
          checked: { yes: 0, no: 1 },
        });
      }
    },
  );
});

describe('GET /api/pricelist/:id', () => {
  // The same product in every warehouse: description, brand and category.
  const product = { code: '155 R12', brand: 'ARISUN', category: 'TIRES' };
  const details = (id: unknown, costCenter = 'servitek') => as(viewer, costCenter).get(`/api/pricelist/${id}`);
  type Warehouse = { costCenter: string; isCurrent: boolean; items: { itemId: string }[] };
  const inWarehouse = (res: { body: { warehouses: Warehouse[] } }, costCenter: string) =>
    res.body.warehouses.find((warehouse) => warehouse.costCenter === costCenter)!;

  it("sends the item with all its prices, texts and revision number", async () => {
    const prices = { fleetPrice: 100.25, wholesalePrice: 110, srp: 0, promo: 'Sample promo', fitment: 'Sample vehicle', additionalDetails: 'Sample details' };
    const item = await addItem({ ...product, typeDesign: 'TIRE', ...prices, priceRevision: 3 });

    const res = await details(item.id);

    expect(res.status).toBe(200);
    expect(res.body.item).toEqual({ _id: item.id, itemId: item.itemId, ...product, typeDesign: 'TIRE', ...prices, priceRevision: 3 });
  });

  it('sends empty values and revision 0 for an item that never had a price', async () => {
    const item = await addItem(product);

    expect((await details(item.id)).body.item).toMatchObject({
      fleetPrice: null,
      wholesalePrice: null,
      srp: null,
      promo: '',
      fitment: '',
      additionalDetails: '',
      priceRevision: 0,
    });
  });

  it("lists every warehouse with its own stock and prices, even ones the user isn't assigned to", async () => {
    const here = await addItem({ ...product, balance: 5, srp: 125 });
    const there = await addItem({ ...product, costCenter: 'tyrepro', balance: -2, fleetPrice: 90, priceRevision: 1 });

    const res = await details(here.id);

    expect(res.body.warehouses.map((w: Warehouse) => w.costCenter)).toEqual([
      'warehouse-1',
      'servitek',
      'repair-shop',
      'accessory-shop',
      'carlota',
      'ryan-peddling',
      'tyrepro',
    ]);
    expect(res.body.warehouses.filter((w: Warehouse) => w.isCurrent).map((w: Warehouse) => w.costCenter)).toEqual(['servitek']);
    expect(inWarehouse(res, 'servitek').items).toEqual([
      { _id: here.id, itemId: here.itemId, typeDesign: '', balance: 5, fleetPrice: null, wholesalePrice: null, srp: 125, priceRevision: 0 },
    ]);
    expect(inWarehouse(res, 'tyrepro').items).toEqual([
      { _id: there.id, itemId: there.itemId, typeDesign: '', balance: -2, fleetPrice: 90, wholesalePrice: null, srp: null, priceRevision: 1 },
    ]);
    // Not carried there: no items, which isn't the same as no stock.
    expect(inWarehouse(res, 'carlota').items).toEqual([]);
    expect(res.body.totalStock).toBe(3);
  });

  it('matches only active items with the same description, brand and category', async () => {
    const item = await addItem({ ...product, balance: 1 });
    await addItem({ ...product, costCenter: 'carlota', code: '155 R13', balance: 10 });
    await addItem({ ...product, costCenter: 'carlota', brand: 'IZUMI', balance: 10 });
    await addItem({ ...product, costCenter: 'carlota', category: 'TUBES', balance: 10 });
    await addItem({ ...product, costCenter: 'carlota', typeDesign: 'OLD', archivedAt: new Date(), balance: 10 });

    const res = await details(item.id);

    expect(inWarehouse(res, 'carlota').items).toEqual([]);
    expect(res.body.totalStock).toBe(1);
  });

  it('lists both when a warehouse has the product twice, by item ID', async () => {
    const item = await addItem(product);
    const first = await addItem({ ...product, costCenter: 'carlota', typeDesign: 'TUBE', balance: 2 });
    const second = await addItem({ ...product, costCenter: 'carlota', typeDesign: 'TIRE', balance: 3 });

    const res = await details(item.id);

    expect(inWarehouse(res, 'carlota').items.map(({ itemId }) => itemId)).toEqual([first.itemId, second.itemId]);
    expect(res.body.totalStock).toBe(5);
  });

  it('matches items saved before categories existed with ones that have none', async () => {
    const item = await addItem({ ...product, category: '' });
    const old = await addItem({ ...product, category: '', costCenter: 'carlota' });
    await Item.collection.updateOne({ _id: old._id }, { $unset: { category: 1 } });

    expect(inWarehouse(await details(item.id), 'carlota').items).toHaveLength(1);
    expect(inWarehouse(await details(old.id, 'carlota'), 'servitek').items).toHaveLength(1);
  });

  it('needs viewPricelist, and an active item of the picked warehouse', async () => {
    const item = await addItem(product);
    const archived = await addItem({ ...product, code: 'OLD', archivedAt: new Date() });
    const other = await createUser({ permissions: ['viewItems', 'viewItemStock'] });

    expect((await as(other).get(`/api/pricelist/${item.id}`)).status).toBe(403);
    expect((await details(item.id, 'carlota')).body).toEqual({ message: 'Item not found' });
    expect((await details(item.id, 'carlota')).status).toBe(404);
    expect((await details(archived.id)).status).toBe(404);
    expect((await details('nope')).status).toBe(400);
  });
});

import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi, inject } from 'vitest';
import type { TestUser } from '../helpers/factories';

const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs') as typeof import('exceljs');
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const Transaction = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const AuditLog = require('../../src/models/AuditLog') as typeof import('../../src/models/AuditLog');
const { recalculateItem } = require('../../src/services/balance.service') as typeof import('../../src/services/balance.service');
type ItemDoc = InstanceType<typeof Item>;

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());

const day = (text: string) => new Date(`${text}T00:00:00.000Z`);

// One known ledger for item A (balance after each entry on the right):
//   Nov  1  BALANCE FORWARDED IN 10    10
//   Nov  5  OUT 3                        7
//   Nov  6  RESERVE 2                    5
//   Nov 10  IN 4                         9
//   Nov 12  ADJUST counted 7             5   (7 counted - 2 reserved; change -4)
//   Nov 15  OUT 1                        4
// B has no entries. C is archived and D is in another cost center: neither is in the reports.
let admin: TestUser;
let a: ItemDoc;
let b: ItemDoc;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-28T10:00:00+08:00'));
  await db.clearDb();
  admin = await createUser({ role: 'admin', name: 'Ana Admin', costCenters: undefined });
  let c: ItemDoc;
  let d: ItemDoc;
  [a, b, c, d] = await Item.create([
    { costCenter: 'servitek', itemId: 'ITM-00001', category: 'TUBES', code: '2.25-17', brand: 'IZUMI' },
    { costCenter: 'servitek', itemId: 'ITM-00002', category: 'BATTERIES', code: 'NS40', brand: 'BOSCH' },
    { costCenter: 'servitek', itemId: 'ITM-00003', category: 'TIRES', code: 'OLD', archivedAt: new Date() },
    { costCenter: 'carlota', itemId: 'ITM-00004', category: 'TIRES', code: 'ELSEWHERE' },
  ]);
  await Transaction.create([
    { item: a._id, date: day('2026-11-01'), type: 'IN', quantity: 10, isBalanceForwarded: true, customerName: 'BALANCE FORWARDED' },
    { item: a._id, date: day('2026-11-05'), type: 'OUT', quantity: 3, customerName: 'JUAN', createdBy: admin._id },
    { item: a._id, date: day('2026-11-06'), type: 'RESERVE', quantity: 2 },
    { item: a._id, date: day('2026-11-10'), type: 'IN', quantity: 4 },
    { item: a._id, date: day('2026-11-12'), type: 'ADJUST', quantity: 0, countedQuantity: 7 },
    { item: a._id, date: day('2026-11-15'), type: 'OUT', quantity: 1 },
    { item: c._id, date: day('2026-11-05'), type: 'IN', quantity: 1 },
    { item: d._id, date: day('2026-11-05'), type: 'IN', quantity: 1 },
  ]);
  for (const item of [a, c, d]) await recalculateItem(item._id);
});
afterEach(() => vi.useRealTimers());

const rowOf = (res: { body: { rows: { itemId: string }[] } }, item: ItemDoc) => res.body.rows.find((row) => row.itemId === item.itemId);

describe('Daily Report', () => {
  it.each([
    ['2026-10-31', 0, null], // before anything
    ['2026-11-01', 10, '2026-11-01'],
    ['2026-11-06', 5, '2026-11-06'], // the reservation is deducted
    ['2026-11-12', 5, '2026-11-12'], // the count
    ['2026-11-20', 4, '2026-11-15'],
  ])('on %s shows A at %i', async (date, balance, last) => {
    const res = await as(admin).get(`/api/reports/daily?date=${date}`);
    expect(res.status).toBe(200);
    expect(rowOf(res, a)).toMatchObject({ endingBalance: balance, lastTransactionDate: last && day(last).toISOString() });
    expect(rowOf(res, a)).not.toHaveProperty('beginningBalance');
  });

  it('lists every active item of the cost center, with 0 for items without entries', async () => {
    const res = await as(admin).get('/api/reports/daily?date=2026-11-20');
    expect(res.body.rows.map((row: { itemId: string }) => row.itemId).sort()).toEqual(['ITM-00001', 'ITM-00002']);
    expect(rowOf(res, b)).toMatchObject({ endingBalance: 0, lastTransactionDate: null });
    expect(res.body.preparedBy).toBe('Ana Admin');
  });

  it('gives the beginning balance for a range: the stock at the end of the day before', async () => {
    const res = await as(admin).get('/api/reports/daily?from=2026-11-06&to=2026-11-12');
    expect(rowOf(res, a)).toMatchObject({ beginningBalance: 7, endingBalance: 5 });
    expect(rowOf(res, b)).toMatchObject({ beginningBalance: 0, endingBalance: 0 });
  });

  it('counts negative balances', async () => {
    await Transaction.create({ item: b._id, date: day('2026-11-20'), type: 'OUT', quantity: 2 });
    await recalculateItem(b._id);
    const res = await as(admin).get('/api/reports/daily?date=2026-11-20');
    expect(res.body.negativeCount).toBe(1);
  });

  it('is for today when no date is given', async () => {
    const res = await as(admin).get('/api/reports/daily');
    expect(res.body.to).toBe(day('2026-11-28').toISOString());
  });

  it.each(['', '&sort=category'])('sorts by category by default (%j)', async (query) => {
    const res = await as(admin).get(`/api/reports/daily?date=2026-11-20${query}`);
    expect(res.body.rows.map((row: { category: string }) => row.category)).toEqual(['BATTERIES', 'TUBES']);
  });

  it('sorts by item ID when asked', async () => {
    const res = await as(admin).get('/api/reports/daily?date=2026-11-20&sort=item-id');
    expect(res.body.rows.map((row: { itemId: string }) => row.itemId)).toEqual(['ITM-00001', 'ITM-00002']);
  });

  it.each([
    ['?date=2026-11-20&sort=price', 'Sort must be item-id, description or brand'],
    ['?from=2026-11-20&to=2026-11-10', 'Start date must be on or before end date'],
    ['?date=2026-02-30', 'Start date is not a valid date'], // one day is used as both start and end
    ['?from=2026-11-01&to=2026-11-31', 'End date is not a valid date'],
  ])('refuses %s', async (query, message) => {
    const res = await as(admin).get(`/api/reports/daily${query}`);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe(message);
  });

  it('exports an Excel file and logs the export', async () => {
    const res = await as(admin).get('/api/reports/daily/export?date=2026-11-20').buffer(true).parse(binary);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/EBR_Daily_Report_Servitek_2-7_2026-11-20\.xlsx/);
    expect(await sheetText(res.body)).toContain('2.25-17');
    expect(await AuditLog.countDocuments({ action: 'report.export' })).toBe(1);
  });

  it("exports the page's columns in the page's order", async () => {
    const res = await as(admin).get('/api/reports/daily/export?date=2026-11-20').buffer(true).parse(binary);
    const { header } = await sheetRows(res.body);
    expect(header).toEqual([
      'ITEM ID',
      'ITEM DESCRIPTION',
      'BRAND NAME',
      'CATEGORY',
      'ENDING BALANCE ',
      'LAST TRANSACTION DATE',
    ]);
  });

  it('leaves out the columns hidden on the page, but never the description or ending balance', async () => {
    const res = await as(admin)
      .get('/api/reports/daily/export?date=2026-11-20&hide=itemId,brand,typeDesign,category,description,endingBalance,bogus')
      .buffer(true)
      .parse(binary);
    const { rows, header } = await sheetRows(res.body);
    expect(header).toEqual(['ITEM DESCRIPTION', 'ENDING BALANCE ', 'LAST TRANSACTION DATE']);
    expect(rows.find((row) => row[0] === '2.25-17')!.slice(0, 2)).toEqual(['2.25-17', 4]);
    const log = await AuditLog.findOne({ action: 'report.export' }).lean();
    expect(log!.details).toMatchObject({ hide: ['itemId', 'brand', 'category'] });
  });

  it('hides beginning balance and net change for a range', async () => {
    const res = await as(admin)
      .get('/api/reports/daily/export?from=2026-11-01&to=2026-11-20&hide=netChange,lastTransactionDate')
      .buffer(true)
      .parse(binary);
    const { header } = await sheetRows(res.body);
    expect(header.slice(4)).toEqual(['BEGINNING BALANCE ON November 1, 2026', 'ENDING BALANCE ']);
  });
});

describe('Daily Report filters', () => {
  const ids = (res: { body: { rows: { itemId: string }[] } }) => res.body.rows.map((row) => row.itemId).sort();

  beforeEach(async () => {
    await Item.create({ costCenter: 'servitek', itemId: 'ITM-00005', category: 'TUBES', code: 'PLAIN TUBE' });
  });

  it.each([
    ['category=TUBES', ['ITM-00001', 'ITM-00005']],
    ['category=TUBES&category=BATTERIES', ['ITM-00001', 'ITM-00002', 'ITM-00005']],
    ['brand=IZUMI', ['ITM-00001']],
    ['brand=__NONE__', ['ITM-00005']],
    ['category=TUBES&brand=IZUMI', ['ITM-00001']],
    ['search=izumi%202.25', ['ITM-00001']], // every word, in any field
    ['search=00002', ['ITM-00002']],
    ['search=nothing-like-this', []],
    ['search=OLD', []], // archived
    ['search=ELSEWHERE', []], // another cost center
  ])('?%s lists only the matching items', async (query, expected) => {
    const res = await as(admin).get(`/api/reports/daily?date=2026-11-20&${query}`);
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual(expected);
  });

  it("uses the report day's balance for stock status, not today's", async () => {
    // A has 4 today, 10 on Nov 1 and none on Oct 31.
    const on = (date: string, stock: string) => as(admin).get(`/api/reports/daily?date=${date}&stock=${stock}`);
    expect(ids(await on('2026-11-01', 'in'))).toEqual(['ITM-00001']);
    expect(ids(await on('2026-10-31', 'in'))).toEqual([]);
    expect(ids(await on('2026-10-31', 'out'))).toEqual(['ITM-00001', 'ITM-00002', 'ITM-00005']);
  });

  it('counts negative balances among the filtered items only', async () => {
    await Transaction.create({ item: b._id, date: day('2026-11-20'), type: 'OUT', quantity: 2 });
    await recalculateItem(b._id);
    const negative = await as(admin).get('/api/reports/daily?date=2026-11-20&stock=negative');
    expect(ids(negative)).toEqual(['ITM-00002']);
    expect(negative.body.negativeCount).toBe(1);
    expect((await as(admin).get('/api/reports/daily?date=2026-11-20&brand=IZUMI')).body.negativeCount).toBe(0);
  });

  it.each(['', '/export'])('refuses an unknown stock status (daily%s)', async (path) => {
    const res = await as(admin).get(`/api/reports/daily${path}?stock=lots`);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Stock status must be in, out or negative');
  });

  it('exports only the matching items, names the filters and logs it', async () => {
    const res = await as(admin)
      .get('/api/reports/daily/export?date=2026-11-20&category=TUBES&brand=__NONE__&brand=IZUMI&stock=in&search=2.25')
      .buffer(true)
      .parse(binary);
    const { rows, header } = await sheetRows(res.body);
    expect(rows.slice(rows.indexOf(header) + 1).map((row) => row[0])).toEqual(['ITM-00001']);
    expect(await sheetText(res.body)).toContain(
      'filtered by Search: "2.25", Stock: In stock, Category: TUBES, Brand: No brand, IZUMI',
    );
    const log = await AuditLog.findOne({ action: 'report.export' }).lean();
    expect(log!.details).toMatchObject({ count: 1, filtered: true });
  });

  it('does not mention filters in an unfiltered export', async () => {
    const res = await as(admin).get('/api/reports/daily/export?date=2026-11-20').buffer(true).parse(binary);
    expect(await sheetText(res.body)).not.toContain('filtered by');
    const log = await AuditLog.findOne({ action: 'report.export' }).lean();
    expect(log!.details).not.toHaveProperty('filtered');
  });

  it('lets users with only the daily report load the filter choices', async () => {
    const clerk = await createUser({ permissions: ['viewDailyReport'] });
    const res = await as(clerk).get('/api/items/facets');
    expect(res.status).toBe(200);
    expect(res.body.categories).toContainEqual({ value: 'TUBES', count: 2 });
  });
});

it('keeps TYPE / DESIGN in the Items page export, which can be imported again', async () => {
  const res = await as(admin).get('/api/items/export').buffer(true).parse(binary);
  expect((await sheetRows(res.body)).header).toContain('TYPE / DESIGN');
});

describe('importing an exported file on the Items page', () => {
  const importExport = async (url: string) => {
    await Item.updateOne({ _id: a._id }, { typeDesign: 'TUBE' });
    const file = (await as(admin).get(url).buffer(true).parse(binary)).body;
    return as(admin).post('/api/items/import', file).set('Content-Type', 'application/octet-stream');
  };

  // Without TYPE / DESIGN, item A would look like a new item and be added a second time.
  it.each([
    '/api/reports/daily/export?date=2026-11-20',
    '/api/reports/daily/export?date=2026-11-20&hide=itemId',
    '/api/reports/transactions/export?from=2026-11-01&to=2026-11-20&hide=itemId',
  ])('refuses %s, adding nothing', async (url) => {
    const before = await Item.countDocuments();
    const res = await importExport(url);
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('Items page');
    expect(await Item.countDocuments()).toBe(before);
  });

  it('accepts the Items page export, skipping the items that exist', async () => {
    const before = await Item.countDocuments();
    expect((await importExport('/api/items/export')).status).toBeLessThan(300);
    expect(await Item.countDocuments()).toBe(before);
  });
});

describe('All Warehouses Balance', () => {
  type Row = { code: string; brand: string; category: string; balances: Record<string, number>; total: number };
  const url = '/api/reports/warehouses?date=2026-11-20';
  const codes = (res: { body: { rows: Row[] } }) => res.body.rows.map((row) => row.code);
  const find = (res: { body: { rows: Row[] } }, code: string, category: string) =>
    res.body.rows.filter((row) => row.code === code && row.category === category);

  // With the items above: 2.25-17 IZUMI is also in Carlota, once as a tube and once as a tire;
  // NS40 BOSCH is in Servitek twice; only the repair shop has the DRILL.
  beforeEach(async () => {
    const added = await Item.create([
      { costCenter: 'carlota', itemId: 'ITM-00011', category: 'TUBES', code: '2.25-17', brand: 'IZUMI' },
      { costCenter: 'carlota', itemId: 'ITM-00012', category: 'TIRES', code: '2.25-17', brand: 'IZUMI', typeDesign: 'TIRE' },
      { costCenter: 'servitek', itemId: 'ITM-00013', category: 'BATTERIES', code: 'NS40', brand: 'BOSCH', typeDesign: 'BATTERY' },
      { costCenter: 'repair-shop', itemId: 'ITM-00014', category: 'PARTS', code: 'DRILL', brand: 'ACME' },
    ]);
    await Transaction.create(
      [6, 3, 2, 9].map((quantity, i) => ({ item: added[i]._id, date: day('2026-11-10'), type: 'IN', quantity })),
    );
    for (const item of added) await recalculateItem(item._id);
  });

  it('puts the same product on one row, with a balance per warehouse and the total', async () => {
    const res = await as(admin).get(url);
    expect(res.status).toBe(200);
    expect(res.body.warehouses.map((w: { value: string }) => w.value)).toEqual([
      'warehouse-1', 'servitek', 'repair-shop', 'accessory-shop', 'carlota', 'ryan-peddling', 'tyrepro',
    ]);
    expect(res.body.warehouses[1].label).toBe('Servitek (#2 - #7)');
    const tubes = find(res, '2.25-17', 'TUBES');
    expect(tubes).toHaveLength(1);
    // Warehouses that don't carry it have no balance at all.
    expect(tubes[0]).toMatchObject({ brand: 'IZUMI', total: 10 });
    expect(tubes[0].balances).toEqual({ servitek: 4, carlota: 6 });
    expect(find(res, '2.25-17', 'TIRES')[0].balances).toEqual({ carlota: 3 });
  });

  it('adds up duplicates in a warehouse and leaves out archived items', async () => {
    const res = await as(admin).get(url);
    expect(find(res, 'NS40', 'BATTERIES')).toHaveLength(1);
    expect(find(res, 'NS40', 'BATTERIES')[0]).toMatchObject({ balances: { servitek: 2 }, total: 2 });
    expect(codes(res)).not.toContain('OLD');
  });

  it('shows the balances at the end of the day asked for, with 0 for items carried without stock', async () => {
    const res = await as(admin).get('/api/reports/warehouses?date=2026-11-01');
    expect(find(res, '2.25-17', 'TUBES')[0]).toMatchObject({ balances: { servitek: 10, carlota: 0 }, total: 10 });
    expect((await as(admin).get('/api/reports/warehouses')).body.to).toBe(day('2026-11-28').toISOString());
    expect((await as(admin).get('/api/reports/warehouses?date=2026-02-30')).status).toBe(400);
  });

  it('does not depend on the warehouse on screen', async () => {
    const [servitek, carlota] = [await as(admin, 'servitek').get(url), await as(admin, 'carlota').get(url)];
    expect(servitek.body.rows).toEqual(carlota.body.rows);
  });

  it("shows other users only their own warehouses, on the page and in Excel", async () => {
    const clerk = await createUser({ permissions: ['viewDailyReport'], costCenters: ['servitek', 'warehouse-1'] });
    const res = await as(clerk).get(`${url}&costCenter=carlota&warehouses=all`);
    expect(res.body.warehouses.map((w: { value: string }) => w.value)).toEqual(['warehouse-1', 'servitek']);
    expect(find(res, '2.25-17', 'TUBES')[0]).toMatchObject({ balances: { servitek: 4 }, total: 4 });
    expect(codes(res).sort()).toEqual(['2.25-17', 'NS40']);

    const file = await as(clerk).get('/api/reports/warehouses/export?date=2026-11-20').buffer(true).parse(binary);
    const text = await sheetText(file.body);
    expect(text).toContain('2.25-17');
    expect(text).not.toMatch(/DRILL|ELSEWHERE|Carlota|CARLOTA/);
  });

  it('needs the daily report permission', async () => {
    const clerk = await createUser({ permissions: ['viewTransactionReport', 'viewItems'] });
    expect((await as(clerk).get(url)).status).toBe(403);
    expect((await as(clerk).get('/api/reports/warehouses/export')).status).toBe(403);
  });

  it.each([
    ['category=PARTS', ['DRILL']],
    ['brand=BOSCH', ['NS40']],
    ['search=izumi%202.25', ['2.25-17', '2.25-17']],
    ['search=ITM-00011', []], // an item ID is one warehouse's copy, not the product
    ['stock=out', []],
    ['stock=in&category=TUBES', ['2.25-17']],
  ])('filters by ?%s', async (query, expected) => {
    expect(codes(await as(admin).get(`${url}&${query}`))).toEqual(expected);
  });

  it('uses the total for stock status', async () => {
    const carlota = await Item.findOne({ itemId: 'ITM-00011' });
    await Transaction.create({ item: carlota!._id, date: day('2026-11-19'), type: 'OUT', quantity: 10 }); // -4, and Servitek has 4
    await recalculateItem(carlota!._id);
    const res = await as(admin).get(`${url}&stock=out`);
    expect(res.body.rows).toEqual([expect.objectContaining({ code: '2.25-17', balances: { servitek: 4, carlota: -4 }, total: 0 })]);
    expect((await as(admin).get(`${url}&stock=lots`)).status).toBe(400);
  });

  it('sorts naturally by category, description or brand', async () => {
    await Item.create({ costCenter: 'servitek', itemId: 'ITM-00020', category: 'TUBES', code: '10.00-20', brand: 'AMS' });
    const categories = (await as(admin).get(url)).body.rows.map((row: Row) => row.category);
    expect(categories).toEqual([...categories].sort());
    expect(codes(await as(admin).get(`${url}&sort=description&category=TUBES`))).toEqual(['2.25-17', '10.00-20']);
    expect(codes(await as(admin).get(`${url}&sort=brand&category=TUBES`))).toEqual(['10.00-20', '2.25-17']);
    expect((await as(admin).get(`${url}&sort=item-id`)).status).toBe(400);
  });

  it('exports the same rows and warehouse columns, and logs it', async () => {
    const res = await as(admin)
      .get('/api/reports/warehouses/export?date=2026-11-20&category=TUBES&sort=brand')
      .buffer(true)
      .parse(binary);
    expect(res.headers['content-disposition']).toMatch(/EBR_All_Warehouses_Balance_2026-11-20\.xlsx/);
    const { rows, header } = await sheetRows(res.body);
    expect(header).toEqual([
      'ITEM DESCRIPTION', 'CATEGORY', 'BRAND NAME',
      'WAREHOUSE #1', 'SERVITEK (#2 - #7)', 'REPAIR SHOP', 'ACCESSORY SHOP', 'CARLOTA', 'RYAN PEDDLING', 'TYREPRO', 'TOTAL',
    ]);
    const [row, ...rest] = rows.slice(rows.indexOf(header) + 1);
    expect(rest).toEqual([]);
    expect([row[0], row[3], row[4], row[7], row[8], row[9], row[10]]).toEqual(['2.25-17', undefined, 4, 6, undefined, undefined, 10]);
    expect(await sheetText(res.body)).toContain('filtered by Category: TUBES');
    const log = await AuditLog.findOne({ action: 'report.warehouses_export' }).lean();
    expect(log!.details).toMatchObject({ date: '2026-11-20', count: 1, filtered: true });
  });

  it('leaves hidden warehouses out of the balances, the total and the items', async () => {
    const res = await as(admin).get(`${url}&hide=carlota,repair-shop`);
    expect(find(res, '2.25-17', 'TUBES')[0]).toMatchObject({ balances: { servitek: 4 }, total: 4 });
    expect(codes(res).sort()).toEqual(['2.25-17', 'NS40']); // the others are only in Carlota or the repair shop
    expect(res.body.warehouses).toHaveLength(7); // the Columns menu still lists them
    // With both of its warehouses hidden, the tube isn't listed at all.
    expect(codes(await as(admin).get(`${url}&hide=carlota,servitek&category=TUBES`))).toEqual([]);
  });

  it('uses the total of the visible warehouses for stock status', async () => {
    const a1 = await Item.findOne({ itemId: 'ITM-00001' });
    await Transaction.create({ item: a1!._id, date: day('2026-11-19'), type: 'OUT', quantity: 4 }); // Servitek: 0
    await recalculateItem(a1!._id);
    expect(codes(await as(admin).get(`${url}&stock=out`))).toEqual([]);
    expect(codes(await as(admin).get(`${url}&stock=out&hide=carlota`))).toEqual(['2.25-17']);
  });

  it('ignores hiding every warehouse, the description and unknown columns', async () => {
    const all = (await as(admin).get(url)).body.rows;
    const everyOne = 'warehouse-1,servitek,repair-shop,accessory-shop,carlota,ryan-peddling,tyrepro';
    for (const hide of [everyOne, 'description', 'bogus,code', 'brand,total']) {
      expect((await as(admin).get(`${url}&hide=${hide}`)).body.rows, hide).toEqual(all);
    }
  });

  it("can't be used to see another warehouse", async () => {
    const clerk = await createUser({ permissions: ['viewDailyReport'], costCenters: ['servitek', 'warehouse-1'] });
    // Hiding both of their own shows both, never the others.
    const res = await as(clerk).get(`${url}&hide=servitek,warehouse-1,carlota`);
    expect(res.body.warehouses.map((w: { value: string }) => w.value)).toEqual(['warehouse-1', 'servitek']);
    expect(find(res, '2.25-17', 'TUBES')[0].balances).toEqual({ servitek: 4 });
    expect(codes(res)).not.toContain('DRILL');
  });

  it('leaves the hidden columns out of the Excel file too', async () => {
    const res = await as(admin)
      .get('/api/reports/warehouses/export?date=2026-11-20&category=TUBES&hide=warehouse-1,carlota,brand,description')
      .buffer(true)
      .parse(binary);
    const { rows, header } = await sheetRows(res.body);
    expect(header).toEqual(['ITEM DESCRIPTION', 'CATEGORY', 'SERVITEK (#2 - #7)', 'REPAIR SHOP', 'ACCESSORY SHOP', 'RYAN PEDDLING', 'TYREPRO', 'TOTAL']);
    expect(rows.at(-1)).toEqual(['2.25-17', 'TUBES', 4, undefined, undefined, undefined, undefined, 4]);
    const text = await sheetText(res.body);
    expect(text).toContain('Servitek (#2 - #7), Repair shop, Accessory shop, Ryan Peddling, Tyrepro');
    expect(text).not.toContain('All warehouses');
    const log = await AuditLog.findOne({ action: 'report.warehouses_export' }).lean();
    expect(log!.details).toMatchObject({ hide: ['brand', 'warehouse-1', 'carlota'] });
  });

  it('offers filter choices from every warehouse the user has', async () => {
    const brands = async (user: TestUser) =>
      (await as(user, 'servitek').get('/api/items/facets?warehouses=all')).body.brands.map((b: { value: string }) => b.value);
    expect(await brands(admin)).toContain('ACME');
    const clerk = await createUser({ permissions: ['viewDailyReport'], costCenters: ['servitek', 'carlota'] });
    expect(await brands(clerk)).not.toContain('ACME');
  });
});

describe('Transaction Report', () => {
  it('totals IN, OUT and count changes for the period, leaving out reservations', async () => {
    const res = await as(admin).get('/api/reports/transactions?from=2026-11-06&to=2026-11-12');
    expect(res.status).toBe(200);
    expect(res.body.rows).toEqual([expect.objectContaining({ itemId: 'ITM-00001', in: 4, out: 0, adjust: -4, endingBalance: 5 })]);
    expect(res.body.totals).toEqual({ in: 4, out: 0, adjust: -4 });
  });

  it('does not count the balance forwarded as a movement', async () => {
    const res = await as(admin).get('/api/reports/transactions?from=2026-11-01&to=2026-11-01');
    expect(res.body.rows).toEqual([]);
  });

  it('leaves out items that only had a reservation in the period', async () => {
    const res = await as(admin).get('/api/reports/transactions?from=2026-11-06&to=2026-11-06');
    expect(res.body.rows).toEqual([]);
  });

  it('includes a count that changed nothing', async () => {
    await Transaction.create({ item: b._id, date: day('2026-11-20'), type: 'ADJUST', quantity: 0, countedQuantity: 0 });
    await recalculateItem(b._id);
    const res = await as(admin).get('/api/reports/transactions?from=2026-11-20&to=2026-11-20');
    expect(res.body.rows).toEqual([expect.objectContaining({ itemId: 'ITM-00002', adjust: 0 })]);
  });

  it('exports an Excel file', async () => {
    const res = await as(admin).get('/api/reports/transactions/export?from=2026-11-01&to=2026-11-30').buffer(true).parse(binary);
    expect(res.headers['content-disposition']).toMatch(/EBR_Transaction_Report_Servitek_2-7_2026-11-01_to_2026-11-30\.xlsx/);
    expect(await AuditLog.countDocuments({ action: 'report.transactions_export' })).toBe(1);
  });

  it("exports the page's columns, with Count adjustment only when there is one", async () => {
    const withCount = await as(admin).get('/api/reports/transactions/export?from=2026-11-06&to=2026-11-12').buffer(true).parse(binary);
    expect((await sheetRows(withCount.body)).header).toEqual([
      'ITEM ID',
      'ITEM DESCRIPTION',
      'BRAND NAME',
      'CATEGORY',
      'IN (November 6, 2026 TO November 12, 2026)',
      'OUT (November 6, 2026 TO November 12, 2026)',
      'COUNT ADJUSTMENT',
      'ENDING BALANCE AS OF November 12, 2026',
    ]);
    const noCount = await as(admin).get('/api/reports/transactions/export?from=2026-11-15&to=2026-11-15').buffer(true).parse(binary);
    expect((await sheetRows(noCount.body)).header).not.toContain('COUNT ADJUSTMENT');
  });

  it('leaves out hidden columns and keeps the totals under IN and OUT', async () => {
    const res = await as(admin)
      .get('/api/reports/transactions/export?from=2026-11-06&to=2026-11-12&hide=itemId,brand,typeDesign,category')
      .buffer(true)
      .parse(binary);
    const { rows, header } = await sheetRows(res.body);
    expect(header[0]).toBe('ITEM DESCRIPTION');
    expect(header.at(-1)).toBe('ENDING BALANCE AS OF November 12, 2026');
    expect(rows.find((row) => row[0] === '2.25-17')).toEqual(['2.25-17', 4, 0, -4, 5]);
    expect(rows.find((row) => row[0] === 'TOTAL')).toEqual(['TOTAL', 4, 0, -4]);
  });
});

describe('Stockcard', () => {
  it("exports each item's entries for the period with its beginning balance", async () => {
    const res = await as(admin).get('/api/reports/stockcard/export?from=2026-11-06&to=2026-11-12').buffer(true).parse(binary);

    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/EBR_Stockcard_Servitek_2-7_2026-11-06_to_2026-11-12\.xlsx/);
    const text = await sheetText(res.body);
    expect(text).toContain('2.25-17');
    expect(text).not.toContain('NS40'); // no entries in the period
    const log = await AuditLog.findOne({ action: 'report.stockcard_export' }).lean();
    expect(log!.details).toMatchObject({ count: 1, transactions: 3 });
  });

  it('has only the columns the company uses, and still lists physical counts', async () => {
    const res = await as(admin).get('/api/reports/stockcard/export?from=2026-11-06&to=2026-11-12').buffer(true).parse(binary);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(res.body);
    const rows: unknown[][] = [];
    workbook.getWorksheet('Stockcard')!.eachRow((row) => rows.push((row.values as unknown[]).slice(1)));

    expect(rows.find((row) => row[0] === 'DATE')).toEqual(['DATE', 'TYPE', 'IN', 'OUT', 'RESERVE', 'CUSTOMER', 'BALANCE']);
    const count = rows.find((row) => row[1] === 'PHYSICAL COUNT (7)')!;
    expect(count[6]).toBe(5);
    const ending = rows.find((row) => row[1] === 'ENDING BALANCE')!;
    expect([ending[2], ending[3], ending[4], ending[6]]).toEqual([4, 0, 2, 5]);
  });
});

describe('Reconcile', () => {
  it("lists one item's entries in ledger order with who recorded them", async () => {
    const res = await as(admin).get(`/api/reports/reconcile/${a.id}`);
    expect(res.status).toBe(200);
    expect(res.body.transactions.map((t: { type: string; endingBalance: number }) => [t.type, t.endingBalance])).toEqual([
      ['IN', 10],
      ['OUT', 7],
      ['RESERVE', 5],
      ['IN', 9],
      ['ADJUST', 5],
      ['OUT', 4],
    ]);
    expect(res.body.transactions[1].createdBy.name).toBe('Ana Admin');
  });

  it('limits the entries to a period', async () => {
    const res = await as(admin).get(`/api/reports/reconcile/${a.id}?from=2026-11-06&to=2026-11-12`);
    expect(res.body.transactions.map((t: { type: string }) => t.type)).toEqual(['RESERVE', 'IN', 'ADJUST']);
  });

  it('works for archived items but not for another cost center', async () => {
    const archived = await Item.findOne({ itemId: 'ITM-00003' });
    const elsewhere = await Item.findOne({ itemId: 'ITM-00004' });
    expect((await as(admin).get(`/api/reports/reconcile/${archived!.id}`)).status).toBe(200);
    expect((await as(admin).get(`/api/reports/reconcile/${elsewhere!.id}`)).status).toBe(404);
  });

  it('needs the reconcile permission', async () => {
    const clerk = await createUser({ permissions: ['viewDailyReport'] });
    expect((await as(clerk).get(`/api/reports/reconcile/${a.id}`)).status).toBe(403);
    expect((await as(clerk).get('/api/reports/daily')).status).toBe(200);
  });
});

// Collects a binary response body as a Buffer (supertest).
// superagent types the response loosely; under supertest it's Node's response stream.
function binary(response: unknown, done: (err: Error | null, body: Buffer) => void) {
  const res = response as NodeJS.ReadableStream;
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks)));
}

// The first sheet's rows (cell values, from column A), and its header row: the one with ITEM DESCRIPTION.
async function sheetRows(buffer: Buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const rows: unknown[][] = [];
  workbook.worksheets[0].eachRow((row) => rows.push((row.values as unknown[]).slice(1)));
  const header = rows.find((row) => row.includes('ITEM DESCRIPTION'))!;
  return { rows, header };
}

// Every cell's text in the workbook, for "does the export contain X" checks.
async function sheetText(buffer: Buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const parts: string[] = [];
  workbook.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => parts.push(String(cell.text)))));
  return parts.join('\n');
}

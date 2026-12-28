import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi, inject } from 'vitest';
import type { Types } from 'mongoose';
import type { TestUser } from '../helpers/factories';

const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs') as typeof import('exceljs');
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const Transaction = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const ItemImport = require('../../src/models/ItemImport') as typeof import('../../src/models/ItemImport');
const AuditLog = require('../../src/models/AuditLog') as typeof import('../../src/models/AuditLog');
const { recalculateItem } = require('../../src/services/balance.service') as typeof import('../../src/services/balance.service');
type ItemDoc = InstanceType<typeof Item>;

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());

// "Today" is Nov 28, 2026 in Manila. Only Date is faked.
let admin: TestUser;
let encoder: TestUser;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-28T10:00:00+08:00'));
  await db.clearDb();
  admin = await createUser({ role: 'admin', costCenters: undefined });
  encoder = await createUser({ role: 'encoder', permissions: ['viewItems', 'addItems'], costCenters: ['servitek'] });
});
afterEach(() => vi.useRealTimers());

const day = (text: string) => new Date(`${text}T00:00:00.000Z`);
const newItem = (body: object, user = encoder) =>
  as(user).post('/api/items', { category: 'TUBES', code: '2.25-17', brand: 'IZUMI', typeDesign: 'TUBE', ...body });
const openingOf = (item: { _id: Types.ObjectId | string }) => Transaction.findOne({ item: item._id, isBalanceForwarded: true }).lean();

describe('POST /api/items (Add Item)', () => {
  it('gives each new item the next item ID', async () => {
    const first = await newItem({});
    const second = await newItem({ code: '2.50-17' });
    expect(first.status).toBe(201);
    expect([first.body.item.itemId, second.body.item.itemId]).toEqual(['ITM-00001', 'ITM-00002']);
  });

  it('saves an opening balance as a BALANCE FORWARDED entry, dated today by default', async () => {
    const { body } = await newItem({ balanceForwarded: 12 });

    expect(body.item).toMatchObject({ balance: 12, transactionCount: 1, lastTransactionType: 'IN' });
    expect(await openingOf(body.item)).toMatchObject({
      type: 'IN',
      quantity: 12,
      customerName: 'BALANCE FORWARDED',
      date: day('2026-11-28'),
      endingBalance: 12,
    });
  });

  it('dates the opening balance on the given day, and saves a negative one as OUT', async () => {
    const { body } = await newItem({ balanceForwarded: -3, balanceForwardedDate: '2026-11-01' });
    expect(await openingOf(body.item)).toMatchObject({ type: 'OUT', quantity: 3, date: day('2026-11-01') });
    expect(body.item.balance).toBe(-3);
  });

  it('saves no entry for an opening balance of 0', async () => {
    const { body } = await newItem({ balanceForwarded: 0 });
    expect(await Transaction.countDocuments()).toBe(0);
    expect(body.item.balance).toBe(0);
  });

  it('refuses an item that already exists, whatever the spacing or case', async () => {
    await newItem({});
    const res = await newItem({ code: ' 2.25-17 ', brand: 'izumi', typeDesign: 'tube' });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('2.25-17 · IZUMI · TUBE already exists');
  });

  it('points to the archived item instead of adding it again', async () => {
    const { body } = await newItem({});
    await as(admin).delete(`/api/items/${body.item._id}`);
    const res = await newItem({});
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/matches archived item ITM-00001\. Restore it/);
  });

  it('lets the same item exist in another cost center', async () => {
    await newItem({});
    const res = await as(admin, 'carlota').post('/api/items', { category: 'TUBES', code: '2.25-17', brand: 'IZUMI', typeDesign: 'TUBE' });
    expect(res.status).toBe(201);
  });

  it('needs the addItems permission', async () => {
    const viewer = await createUser({ permissions: ['viewItems'] });
    expect((await newItem({}, viewer)).status).toBe(403);
  });
});

describe('typed-in categories', () => {
  it('saves a new category and offers it in every cost center, before OTHERS', async () => {
    const res = await newItem({ category: '  car   care ' });
    expect(res.status).toBe(201);
    expect(res.body.item.category).toBe('CAR CARE');

    const { body } = await as(admin, 'carlota').get('/api/items/categories');
    expect(body.categories.slice(-2)).toEqual(['CAR CARE', 'OTHERS']);
    expect(body.categories).toEqual(expect.arrayContaining([...Item.DEFAULT_CATEGORIES]));
  });

  it('lists the new category in the filter of the cost center whose items have it', async () => {
    await newItem({ category: 'CAR CARE' });

    const servitek = await as(admin, 'servitek').get('/api/items/facets');
    expect(servitek.body.categories).toContainEqual({ value: 'CAR CARE', count: 1 });
    expect(servitek.body.categories.at(-1)).toEqual({ value: 'OTHERS', count: 0 });
    const carlota = await as(admin, 'carlota').get('/api/items/facets');
    expect(carlota.body.categories.map((c: { value: string }) => c.value)).not.toContain('CAR CARE');
  });

  it('refuses a missing category', async () => {
    const res = await newItem({ category: ' ' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Select or type a category');
  });
});

describe('PATCH /api/items/:id (Edit Item)', () => {
  let item: ItemDoc;
  beforeEach(async () => {
    ({ item } = (await newItem({ balanceForwarded: 10, balanceForwardedDate: '2026-11-01' })).body);
    await Transaction.create({ item: item._id, date: day('2026-11-10'), type: 'OUT', quantity: 4 });
    await recalculateItem(item._id);
  });
  const edit = (body: object) => as(admin).patch(`/api/items/${item._id}`, { category: 'TUBES', code: '2.25-17', brand: 'IZUMI', typeDesign: 'TUBE', ...body });

  it('rewrites the opening entry and re-runs the ledger when the balance forwarded changes', async () => {
    const res = await edit({ balanceForwarded: 15 });
    expect(res.body.item.balance).toBe(11);
    expect(await openingOf(item)).toMatchObject({ type: 'IN', quantity: 15, date: day('2026-11-01') });
  });

  it('turns the opening entry into OUT when it goes negative', async () => {
    const res = await edit({ balanceForwarded: -2 });
    expect(res.body.item.balance).toBe(-6);
    expect(await openingOf(item)).toMatchObject({ type: 'OUT', quantity: 2 });
  });

  it('removes the opening entry when it becomes 0', async () => {
    const res = await edit({ balanceForwarded: 0 });
    expect(await openingOf(item)).toBeNull();
    expect(res.body.item.balance).toBe(-4);
  });

  // Current behaviour, pinned: an opening balance added later is dated today, after the item's
  // first entry (Nov 10), a date the edit-transaction rule itself wouldn't allow. It still comes
  // first in the ledger, so balances are right.
  it('dates a newly added opening balance today', async () => {
    await edit({ balanceForwarded: 0 });
    const res = await edit({ balanceForwarded: 5 });
    expect(await openingOf(item)).toMatchObject({ date: day('2026-11-28') });
    expect(res.body.item.balance).toBe(1);
  });

  it('records only the fields that changed', async () => {
    await edit({ balanceForwarded: 10, lowStockThreshold: 3 });
    const log = await AuditLog.findOne({ action: 'item.update' }).lean();
    expect(Object.keys(log!.changes)).toEqual(['lowStockThreshold']);
  });

  // Current behaviour, pinned: Edit Item replaces the whole form (the app always sends every
  // field). A missing balance forwarded counts as 0, so the opening entry is removed.
  it('treats a missing balance forwarded as 0', async () => {
    const res = await edit({ lowStockThreshold: 3 });
    expect(res.body.item.balanceForwarded).toBe(0);
    expect(await openingOf(item)).toBeNull();
  });

  it("refuses another item's code + brand + type", async () => {
    await newItem({ code: '2.50-17' });
    const res = await edit({ code: '2.50-17' });
    expect(res.status).toBe(409);
  });

  it('refuses an archived item', async () => {
    await as(admin).delete(`/api/items/${item._id}`);
    expect((await edit({ lowStockThreshold: 3 })).status).toBe(409);
  });

  it('needs editItems', async () => {
    const res = await as(encoder).patch(`/api/items/${item._id}`, { category: 'TUBES', code: 'X' });
    expect(res.status).toBe(403);
  });

  it('lets a warehouse user with editItems edit, keeping the balance forwarded the list gave them', async () => {
    const keeper = await createUser({ permissions: ['viewItems', 'editItems'] });
    const [listed] = (await as(keeper).get('/api/items')).body.items;
    expect(listed).toHaveProperty('balanceForwarded', 10);
    expect(listed).not.toHaveProperty('transactionCount'); // still no stock details

    const res = await as(keeper).patch(`/api/items/${item._id}`, {
      category: 'TUBES', code: '2.25-17', brand: 'IZUMI', typeDesign: 'TUBE', balanceForwarded: listed.balanceForwarded, lowStockThreshold: 3,
    });
    expect(res.status).toBe(200);
    expect(res.body.item).toMatchObject({ balanceForwarded: 10, lowStockThreshold: 3 });
  });

  it('keeps archive, restore and the Correct balance mark for admins', async () => {
    const keeper = await createUser({ permissions: ['viewItems', 'editItems'] });
    expect((await as(keeper).delete(`/api/items/${item._id}`)).status).toBe(403);
    expect((await as(keeper).post(`/api/items/${item._id}/restore`)).status).toBe(403);
    expect((await as(keeper).post(`/api/items/${item._id}/balance-check`)).status).toBe(403);
  });
});

describe('archive, restore and the Correct balance mark', () => {
  let item: ItemDoc;
  beforeEach(async () => {
    ({ item } = (await newItem({ balanceForwarded: 5 })).body);
  });

  it('archives and restores once, logging only real changes', async () => {
    await as(admin).delete(`/api/items/${item._id}`);
    await as(admin).delete(`/api/items/${item._id}`);
    expect((await Item.findById(item._id))!.archivedAt).toBeInstanceOf(Date);
    expect(await Transaction.countDocuments({ item: item._id })).toBe(1); // ledger kept

    await as(admin).post(`/api/items/${item._id}/restore`);
    await as(admin).post(`/api/items/${item._id}/restore`);
    expect((await Item.findById(item._id))!.archivedAt).toBeNull();

    expect(await AuditLog.countDocuments({ action: 'item.archive' })).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'item.restore' })).toBe(1);
  });

  it('hides archived items from the Items page unless asked', async () => {
    await as(admin).delete(`/api/items/${item._id}`);
    expect((await as(admin).get('/api/items')).body.total).toBe(0);
    expect((await as(admin).get('/api/items?archived=1')).body.total).toBe(1);
    expect((await as(encoder).get('/api/items?archived=1')).status).toBe(403);
  });

  it("marks the balance as of today, leaving out future-dated entries", async () => {
    await Transaction.create({ item: item._id, date: day('2026-12-05'), type: 'IN', quantity: 100 });
    await recalculateItem(item._id);

    const res = await as(admin).post(`/api/items/${item._id}/balance-check`);

    expect(res.status).toBe(200);
    expect((await Item.findById(item._id))!.balanceCheck).toMatchObject({ on: day('2026-11-28'), balance: 5 });
  });

  it('archives a picked batch, and refuses an unknown action or too many items', async () => {
    const { body: other } = await newItem({ code: 'OTHER' });
    const res = await as(admin).post('/api/items/batch', { action: 'archive', ids: [item._id, other.item._id] });
    expect(res.body).toEqual({ action: 'archive', count: 2 });

    expect((await as(admin).post('/api/items/batch', { action: 'explode', ids: [item._id] })).status).toBe(400);
    const tooMany = Array(1001).fill(item._id);
    expect((await as(admin).post('/api/items/batch', { action: 'archive', ids: tooMany })).status).toBe(400);
  });
});

// An .xlsx in the Summary Report format, built in memory. rows[0] is the header.
async function xlsx(rows: unknown[][]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Summary Report');
  rows.forEach((row) => sheet.addRow(row));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
const HEADER = ['ITEM DESCRIPTION', 'BRAND NAME', 'TYPE / DESIGN', 'ENDING BALANCE AS OF NOVEMBER 20, 2026', 'DATE'];
const upload = (file: Buffer, user = admin, costCenter?: string) =>
  as(user, costCenter).post('/api/items/import', file).set('Content-Type', 'application/octet-stream').set('X-File-Name', 'stock%20nov.xlsx');

describe('POST /api/items/import', () => {
  let file: Buffer;
  beforeEach(async () => {
    file = await xlsx([
      HEADER,
      ['185/65 R14', 'GOODYEAR', 'TIRE', 12, ''],
      ['2.25-17', 'IZUMI', 'TUBE', -3, '11/15/2026'],
      ['VALVE', '', '', 0, ''],
      ['185/65 R14', 'GOOD YEAR', 'TIRE', 4, ''], // same item as row 2 once normalized
      ['', 'NO CODE', '', 1, ''],
    ]);
  });

  it('adds new items with their opening balances and reports what it skipped', async () => {
    const res = await upload(file);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ added: 3, asOf: day('2026-11-20').toISOString() });
    expect(res.body.skippedDuplicates).toEqual([expect.objectContaining({ row: 5, sameAsRow: 2 })]);
    expect(res.body.invalid).toEqual([expect.objectContaining({ row: 6, reason: 'No item description' })]);

    const items = await Item.find().sort({ itemId: 1 }).lean();
    expect(items.map((i) => [i.itemId, i.code, i.category, i.balance])).toEqual([
      ['ITM-00001', '185/65 R14', 'TIRES', 12],
      ['ITM-00002', '2.25-17', 'TUBES', -3],
      ['ITM-00003', 'VALVE', 'OTHERS', 0],
    ]);
    const openings = await Transaction.find().sort({ date: 1 }).lean();
    expect(openings.map((t) => [t.type, t.quantity, t.date.toISOString().slice(0, 10)])).toEqual([
      ['OUT', 3, '2026-11-15'], // its own DATE
      ['IN', 12, '2026-11-20'], // the "as of" date
    ]);
    const log = await AuditLog.findOne({ action: 'item.import' }).lean();
    expect(log!.details).toMatchObject({ fileName: 'stock nov.xlsx', added: 3, skippedDuplicates: 1, invalid: 1 });
  });

  // The import fills in each item's balance and ledger fields itself instead of running the ledger:
  // they must be exactly what recalculateItem would work out.
  it('saves the same balances and ledger fields that recalculating would', async () => {
    await upload(file);

    for (const imported of await Item.find().lean()) {
      const entries = await Transaction.find({ item: imported._id }).lean();
      const recalculated = (await recalculateItem(imported._id))!.toObject();
      const after = await Transaction.find({ item: imported._id }).lean();

      expect(imported.balance, imported.code).toBe(recalculated.balance);
      expect(imported.transactionCount, imported.code).toBe(recalculated.transactionCount);
      expect(imported.lastTransactionDate ?? null, imported.code).toEqual(recalculated.lastTransactionDate);
      expect(imported.lastTransactionType ?? null, imported.code).toBe(recalculated.lastTransactionType);
      expect(imported.lastTransactionAt ?? null, imported.code).toEqual(recalculated.lastTransactionAt);
      expect(after.map((e) => e.endingBalance), imported.code).toEqual(entries.map((e) => e.endingBalance));
    }
  });

  it('keeps a CATEGORY that items already have, and works out one it has never seen', async () => {
    await newItem({ code: 'WAX', category: 'CAR CARE' });
    const withCategories = await xlsx([
      [...HEADER, 'CATEGORY'],
      ['SHAMPOO', '', '', 1, '', 'car care'],
      ['155 R12', '', 'TIRE', 1, '', 'TYPO TIRES'],
    ]);

    expect((await upload(withCategories, admin, 'carlota')).status).toBe(201);

    const items = await Item.find({ costCenter: 'carlota' }).sort({ itemId: 1 }).lean();
    expect(items.map((i) => [i.code, i.category])).toEqual([
      ['SHAMPOO', 'CAR CARE'],
      ['155 R12', 'TIRES'],
    ]);
  });

  it('skips items that already exist, archived ones included', async () => {
    await upload(file);
    const tire = await Item.findOne({ code: '185/65 R14' });
    await as(admin).delete(`/api/items/${tire!._id}`);

    const res = await upload(file);

    expect(res.body.added).toBe(0);
    expect(res.body.skippedExisting).toHaveLength(3);
    expect(await Item.countDocuments()).toBe(3);
  });

  it.each(['ryan-peddling', 'tyrepro'])('fills the empty warehouse %s without touching the others', async (costCenter) => {
    await upload(file); // the same items in Servitek
    const servitek = JSON.stringify(await Item.find({ costCenter: 'servitek' }).sort({ itemId: 1 }).lean());
    expect((await as(admin, costCenter).get('/api/items')).body.total).toBe(0);

    const res = await upload(file, admin, costCenter);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ added: 3, skippedExisting: [] });
    expect((await as(admin, costCenter).get('/api/items')).body.total).toBe(3);
    expect(JSON.stringify(await Item.find({ costCenter: 'servitek' }).sort({ itemId: 1 }).lean())).toBe(servitek);
  });

  it('refuses an empty upload and non-Excel files', async () => {
    expect((await upload(Buffer.alloc(0))).status).toBe(400);
    expect((await upload(Buffer.from('hello'))).status).toBe(400);
  });

  it('is for admins only', async () => {
    expect((await upload(file, encoder)).status).toBe(403);
  });
});

describe('undoing an import', () => {
  beforeEach(async () => {
    await upload(await xlsx([HEADER, ['TIRE A', 'X', 'TIRE', 5, ''], ['TIRE B', 'X', 'TIRE', 2, '']]));
  });
  const latest = async () => (await as(admin).get('/api/items/imports/latest')).body.import;
  const undo = (id: string) => as(admin).post(`/api/items/imports/${id}/undo`);

  it('removes the items it added with their opening entries', async () => {
    const found = await latest();
    expect(found).toMatchObject({ fileName: 'stock nov.xlsx', added: 2 });

    const res = await undo(found._id);

    expect(res.status).toBe(200);
    expect(res.body.removed).toBe(2);
    expect(await Item.countDocuments()).toBe(0);
    expect(await Transaction.countDocuments()).toBe(0);
    expect(await latest()).toBeNull();
  });

  it('never hands out the removed item IDs again', async () => {
    await undo((await latest())._id);
    const { body } = await newItem({});
    expect(body.item.itemId).toBe('ITM-00003');
  });

  it('only undoes the newest import, once', async () => {
    const first = await latest();
    await upload(await xlsx([HEADER, ['TIRE C', 'X', 'TIRE', 1, '']]));

    expect((await undo(first._id)).status).toBe(409);
    const second = await latest();
    expect((await undo(second._id)).status).toBe(200);
    expect((await undo(second._id)).status).toBe(409);
  });

  it('is refused once an imported item has had a transaction', async () => {
    const tire = await Item.findOne({ code: 'TIRE A' });
    await Transaction.create({ item: tire!._id, date: day('2026-11-25'), type: 'OUT', quantity: 1 });

    const res = await undo((await latest())._id);

    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      "Can't undo this import: 1 of its items has transactions since (ITM-00001). Roll those back first, or archive the items instead.",
    );
    expect(await Item.countDocuments()).toBe(2);
    expect((await ItemImport.findOne())!.undoneAt).toBeNull();
  });

  it('is refused once an imported item is on a receiving report', async () => {
    const tire = await Item.findOne({ code: 'TIRE B' });
    const clerk = await createUser({ permissions: ['addTransactions'] });
    await as(clerk).post('/api/receiving-reports', { date: '2026-11-25', lines: [{ itemId: tire!.id, quantity: 1 }] });

    expect((await undo((await latest())._id)).status).toBe(409);
  });
});

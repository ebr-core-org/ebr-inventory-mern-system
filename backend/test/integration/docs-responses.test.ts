// What the API really sends must match what the docs (src/docs) say: same fields, same types,
// nothing extra. Changed a response? Update its schema and sample in src/docs.
import { createRequire } from 'node:module';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import type { Response } from 'supertest';
import { operationById, schemaErrors } from '../helpers/openapi';

const require = createRequire(import.meta.url);
const request = require('supertest') as typeof import('supertest');
const app = require('../../src/app') as typeof import('../../src/app');
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser, PASSWORD } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');

const EXCEL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DAY = '2026-12-01';

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());

let admin: Awaited<ReturnType<typeof createUser>>;
let api: ReturnType<typeof as>;
beforeEach(async () => {
  await db.clearDb();
  admin = await createUser({ role: 'admin', costCenters: undefined });
  api = as(admin);
});

// Checks a response against the docs of the endpoint, and gives back its body.
function documented(id: string, status: number, res: Response) {
  expect(res.status, `${id}: ${JSON.stringify(res.body)}`).toBe(status);
  const response = operationById(id).responses[status];
  expect(response, `${id} has no documented ${status}`).toBeDefined();
  const json = response.content?.['application/json'];
  if (json) expect(schemaErrors(json.schema, res.body), `${id} ${status}: ${JSON.stringify(res.body)}`).toEqual([]);
  return res.body;
}

async function addItem(code = '2.25-17 TUBE', costCenter = 'servitek', more = {}) {
  const res = await as(admin, costCenter).post('/api/items', { category: 'TUBES', code, brand: 'SAMPLE', typeDesign: 'TUBE', balanceForwarded: 50, balanceForwardedDate: DAY, ...more });
  return documented('createItem', 201, res).item;
}
const addEntry = async (itemId: string, more = {}) =>
  documented('createTransaction', 201, await api.post('/api/transactions', { itemId, date: DAY, type: 'OUT', quantity: 10, customerName: 'Sample', ...more })).transaction;

describe('sign-in and users', () => {
  it('match', async () => {
    documented('getHealth', 200, await request(app).get('/api/health'));
    documented('me', 401, await request(app).get('/api/auth/me'));
    documented('me', 200, await api.get('/api/auth/me'));

    const body = { userId: 'new.clerk', name: 'New Clerk', password: PASSWORD, role: 'warehouse', costCenters: ['servitek'] };
    const { user } = documented('createUser', 201, await api.post('/api/users', body));
    documented('createUser', 201, await api.post('/api/users', { ...body, userId: 'new.admin', role: 'admin' }));
    documented('createUser', 409, await api.post('/api/users', body));
    documented('createUser', 400, await api.post('/api/users', {}));
    documented('updateUser', 200, await api.patch(`/api/users/${user._id}`, { name: 'Renamed', costCenters: ['carlota'] }));
    documented('updateUser', 409, await api.patch(`/api/users/${admin.id}`, { isActive: false }));

    const login = (password: string) => request(app).post('/api/auth/login').send({ userId: 'new.clerk', password });
    documented('login', 200, await login(PASSWORD));
    documented('login', 400, await login(''));
    documented('login', 401, await login('wrong'));
    documented('login', 401, await login('wrong'));
    documented('login', 429, await login('wrong'));
    const { users } = documented('listUsers', 200, await api.get('/api/users'));
    expect(users.some((u: { lockedUntil: string | null }) => u.lockedUntil)).toBe(true);
    expect(documented('unlockUser', 200, await api.post(`/api/users/${user._id}/unlock`))).toEqual({ unlocked: true });

    documented('listAuditLog', 200, await api.get('/api/audit'));
    documented('listAuditLog', 400, await api.get('/api/audit?type=nope'));
    documented('listAuditFacets', 200, await api.get('/api/audit/facets'));
    documented('listUsers', 403, await as(await createUser()).get('/api/users'));
    documented('logout', 204, await api.post('/api/auth/logout'));
  });
});

describe('items', () => {
  it('match', async () => {
    const item = await addItem();
    await addItem('NO STOCK', 'servitek', { balanceForwarded: 0, brand: '', typeDesign: '' });
    documented('createItem', 409, await api.post('/api/items', { category: 'TUBES', code: item.code, brand: item.brand, typeDesign: item.typeDesign }));
    documented('createItem', 400, await api.post('/api/items', {}));

    documented('listItems', 200, await api.get(`/api/items?addedBy=${admin.id}`));
    documented('listItems', 400, await api.get('/api/items?stock=nope'));
    documented('listItems', 200, await as(await createUser({ permissions: ['viewItems'] })).get('/api/items'));
    documented('listFacets', 200, await api.get('/api/items/facets'));
    documented('listFacets', 200, await as(await createUser({ permissions: ['viewItems'] })).get('/api/items/facets'));
    documented('listTypes', 200, await api.get('/api/items/types'));
    documented('listCategories', 200, await api.get('/api/items/categories'));
    documented('listBrands', 200, await api.get('/api/items/brands'));
    expect(documented('similarItems', 200, await api.get('/api/items/similar?code=2.25-17')).items).toHaveLength(1);
    expect(documented('searchItems', 200, await api.get('/api/items/search?q=2.25')).items).toHaveLength(1);
    documented('findByItemId', 200, await api.get(`/api/items/by-item-id/${item.itemId}`));
    documented('findByItemId', 400, await api.get('/api/items/by-item-id/nope'));
    documented('findByItemId', 404, await api.get('/api/items/by-item-id/999'));

    const url = `/api/items/${item._id}`;
    documented('updateItem', 200, await api.patch(url, { category: 'TUBES', code: item.code, balanceForwarded: 60 }));
    documented('markBalanceCorrect', 200, await api.post(`${url}/balance-check`));
    documented('unmarkBalanceCorrect', 200, await api.delete(`${url}/balance-check`));
    documented('listItemTransactions', 200, await api.get(`${url}/transactions`));
    documented('archiveItem', 200, await api.delete(url));
    documented('updateItem', 409, await api.patch(url, { category: 'TUBES', code: item.code }));
    documented('listItems', 200, await api.get('/api/items?archived=1'));
    documented('restoreItem', 200, await api.post(`${url}/restore`));
    expect(documented('batchItems', 200, await api.post('/api/items/batch', { action: 'balance_check', ids: [item._id] })).count).toBe(1);
    documented('batchItems', 400, await api.post('/api/items/batch', {}));
  });

  it('clears the fields an edit leaves out, as the docs warn', async () => {
    const item = await addItem('CLEARED', 'servitek', { lowStockThreshold: 5 });

    const { item: edited } = documented('updateItem', 200, await api.patch(`/api/items/${item._id}`, { category: 'TUBES', code: 'CLEARED' }));

    expect(edited).toMatchObject({ brand: '', typeDesign: '', balanceForwarded: 0, lowStockThreshold: null });
  });

  it('match when importing', async () => {
    const ExcelJS = require('exceljs') as typeof import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Summary Report');
    sheet.addRow(['ITEM DESCRIPTION', 'BRAND NAME', 'TYPE / DESIGN', 'ENDING BALANCE AS OF DECEMBER 1, 2026']);
    sheet.addRow(['EXISTING', 'SAMPLE', 'TUBE', 5]);
    sheet.addRow(['NEW', 'SAMPLE', 'TUBE', 5]);
    sheet.addRow(['NEW', 'SAMPLE', 'TUBE', 5]);
    sheet.addRow(['', 'SAMPLE', 'TUBE', 5]);
    const file = Buffer.from(await workbook.xlsx.writeBuffer());
    await addItem('EXISTING');
    documented('latestImport', 200, await api.get('/api/items/imports/latest'));

    const send = (body: Buffer | string) => api.post('/api/items/import').set('Content-Type', EXCEL).set('X-File-Name', 'items.xlsx').send(body);
    const imported = documented('importItems', 201, await send(file));

    expect(imported).toMatchObject({ added: 1, skippedExisting: [{ row: 2 }], skippedDuplicates: [{ row: 4, sameAsRow: 3 }], invalid: [{ row: 5 }] });
    expect(documented('importItems', 201, await send(file))).toMatchObject({ added: 0, importId: null });
    documented('importItems', 400, await send('not excel'));
    documented('latestImport', 200, await api.get('/api/items/imports/latest'));
    documented('undoImport', 200, await api.post(`/api/items/imports/${imported.importId}/undo`));
    documented('undoImport', 409, await api.post(`/api/items/imports/${imported.importId}/undo`));
  });
});

describe('transactions', () => {
  it('match', async () => {
    const item = await addItem();
    const out = await addEntry(item._id, { customerName: 'BIS# 10001' });
    const url = `/api/transactions/${out._id}`;
    documented('createTransaction', 400, await api.post('/api/transactions', {}));

    documented('listTransactions', 200, await api.get('/api/transactions'));
    documented('getTransaction', 200, await api.get(url));
    documented('getTransaction', 400, await api.get('/api/transactions/nope'));
    documented('getTransaction', 404, await as(admin, 'carlota').get(url));
    expect(documented('listBis', 200, await api.get('/api/transactions/bis?number=10001')).items).toHaveLength(1);
    expect(documented('updateTransaction', 200, await api.patch(url, { quantity: 10 })).item).toBeNull();
    documented('updateTransaction', 200, await api.patch(url, { quantity: 12, date: '2026-12-02' }));
    documented('updateTransaction', 400, await api.patch(url, { type: 'RESERVE' }));

    const reserve = () => addEntry(item._id, { type: 'RESERVE', quantity: 5, neededBy: '2026-12-05', notes: 'Later' });
    const [first, second] = [await reserve(), await reserve()];
    await addEntry(item._id, { type: 'RESERVE', quantity: 1 });
    expect(documented('listReservations', 200, await api.get('/api/transactions/reservations')).reservations).toHaveLength(3);
    documented('reservationCounts', 200, await api.get('/api/transactions/reservations/count'));
    documented('dashboard', 200, await api.get('/api/dashboard'));
    documented('dashboard', 200, await as(await createUser({ permissions: ['viewItems'] })).get('/api/dashboard'));
    documented('updateTransaction', 200, await api.patch(`/api/transactions/${first._id}`, { neededBy: null }));
    documented('releaseReservation', 200, await api.post(`/api/transactions/${first._id}/release`));
    documented('releaseReservation', 409, await api.post(`/api/transactions/${first._id}/release`));
    documented('getTransaction', 200, await api.get(`/api/transactions/${first._id}`));
    documented('cancelReservation', 200, await api.delete(`/api/transactions/${second._id}`));

    documented('rollbackTransaction', 200, await api.post(`${url}/rollback`));
    documented('rollbackTransaction', 404, await api.post(`${url}/rollback`));
  });

  it('match for a physical count, and its worked example is right', async () => {
    // As in the docs: the system says 40 with 5 reserved, 43 are counted.
    const item = await addItem('COUNTED', 'servitek', { balanceForwarded: 45 });
    await addEntry(item._id, { type: 'RESERVE', quantity: 5 });
    const count = (countedQuantity: number) => api.post('/api/transactions/adjust', { itemId: item._id, date: DAY, countedQuantity });

    expect(documented('adjustPreview', 200, await api.get(`/api/transactions/adjust/preview?itemId=${item._id}&date=${DAY}`))).toMatchObject({ systemBalance: 40, reserved: 5 });
    expect(documented('adjustToCount', 200, await count(45)).verified).toBe(true);
    const saved = documented('adjustToCount', 201, await count(43));

    expect(saved.transaction.adjustment).toBe(-2);
    expect(saved.item.balance).toBe(38);
    documented('getTransaction', 200, await api.get(`/api/transactions/${saved.transaction._id}`));
    documented('updateTransaction', 409, await api.patch(`/api/transactions/${saved.transaction._id}`, { quantity: 1 }));
    documented('listTransactions', 200, await api.get('/api/transactions?type=ADJUST'));
    documented('reconcileReport', 200, await api.get(`/api/reports/reconcile/${item._id}`));
  });
});

describe('slips and transfers', () => {
  it('match', async () => {
    const [here, there] = [await addItem(), await addItem('2.25-17 TUBE', 'carlota')];
    const slip = { date: DAY, reportNo: '20001', customerName: 'Sample', receivedBy: 'Staff', lines: [{ itemId: here._id, quantity: 5 }] };

    documented('checkReportNo', 200, await api.get('/api/receiving-reports/check?reportNo=20001'));
    const { report } = documented('createReceivingReport', 201, await api.post('/api/receiving-reports', slip));
    expect(documented('createReceivingReport', 409, await api.post('/api/receiving-reports', slip)).code).toBe('DUPLICATE_REPORT');
    documented('createReceivingReport', 400, await api.post('/api/receiving-reports', {}));
    documented('createBatchOut', 201, await api.post('/api/receiving-reports/out', { ...slip, releasedBy: 'Staff' }));
    documented('checkReportNo', 200, await api.get('/api/receiving-reports/check?reportNo=20001'));
    const onSlip = report.lines[0].transaction;
    const redate = (date: string) => api.patch(`/api/receiving-reports/by-transaction/${onSlip}/date`, { date });
    expect(documented('updateSlipDate', 200, await redate('2026-12-02')).changed).toBe(true);
    expect(documented('updateSlipDate', 200, await redate('2026-12-02')).changed).toBe(false);
    expect(documented('listBrr', 200, await api.get('/api/transactions/brr?number=20001')).items).toHaveLength(1);
    expect(documented('getTransaction', 200, await api.get(`/api/transactions/${onSlip}`)).receiving).not.toBeNull();

    const line = { fromItemId: here._id, toItemId: there._id, quantity: 3 };
    const { transfer } = documented(
      'createTransfer',
      201,
      await api.post('/api/transfers', { fromCostCenter: 'servitek', toCostCenter: 'carlota', date: DAY, lines: [line] }),
    );
    documented('createTransfer', 400, await api.post('/api/transfers', {}));
    expect(documented('getTransaction', 200, await api.get(`/api/transactions/${transfer.lines[0].outTransaction}`)).transfer).not.toBeNull();
    documented('rollbackTransaction', 200, await api.post(`/api/transactions/${transfer.lines[0].outTransaction}/rollback`));
  });
});

describe('reports', () => {
  it('match', async () => {
    const item = await addItem();
    await addItem('2.25-17 TUBE', 'carlota');
    await addEntry(item._id);
    const range = 'from=2026-12-01&to=2026-12-31';

    documented('dailyReport', 200, await api.get(`/api/reports/daily?date=${DAY}`));
    documented('dailyReport', 200, await api.get(`/api/reports/daily?${range}`));
    documented('dailyReport', 400, await api.get('/api/reports/daily?sort=nope'));
    documented('warehouseReport', 200, await api.get('/api/reports/warehouses'));
    expect(documented('transactionReport', 200, await api.get(`/api/reports/transactions?${range}`)).rows).toHaveLength(1);
    documented('reconcileReport', 200, await api.get(`/api/reports/reconcile/${item._id}`));
    documented('reconcileReport', 404, await as(admin, 'carlota').get(`/api/reports/reconcile/${item._id}`));

    for (const [id, url] of [
      ['exportItems', '/api/items/export'],
      ['exportItemList', '/api/items/export/list'],
      ['exportDailyReport', '/api/reports/daily/export'],
      ['exportWarehouseReport', '/api/reports/warehouses/export'],
      ['exportTransactionReport', `/api/reports/transactions/export?${range}`],
      ['exportStockcard', `/api/reports/stockcard/export?${range}`],
      ['exportReconcileReport', `/api/reports/reconcile/${item._id}/export`],
    ]) {
      const res = await api.get(url);
      documented(id, 200, res);
      expect(res.headers['content-type']).toContain(EXCEL);
      // Up to its dates and item ID, the file name is made the same way as the sample's.
      const start = (header: string) => /filename=(EBR_[A-Za-z_]+)/.exec(header)![1];
      expect(start(res.headers['content-disposition'])).toBe(start(operationById(id).responses[200].headers['Content-Disposition'].example));
    }
  });
});

describe('the pricelist', () => {
  it('matches', async () => {
    await addItem();
    const noAccess = await createUser({ permissions: ['viewItems'] });

    expect(documented('listPricelist', 200, await api.get('/api/pricelist')).items).toHaveLength(1);
    documented('listPricelist', 403, await as(noAccess).get('/api/pricelist'));
  });

  it('matches for one item', async () => {
    const item = await addItem();
    await addItem('2.25-17 TUBE', 'carlota');

    expect(documented('getPricelistItem', 200, await api.get(`/api/pricelist/${item._id}`)).warehouses).toHaveLength(7);
    documented('getPricelistItem', 400, await api.get('/api/pricelist/nope'));
    documented('getPricelistItem', 404, await as(admin, 'carlota').get(`/api/pricelist/${item._id}`));
  });

  it('matches for the filter choices of a user with only viewPricelist', async () => {
    await addItem();
    const user = await createUser({ permissions: ['viewPricelist'] });

    expect(documented('listFacets', 200, await as(user).get('/api/items/facets')).brands).toHaveLength(2);
  });
});

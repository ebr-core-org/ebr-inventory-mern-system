import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';
import type { TestUser } from '../helpers/factories';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const Transaction = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const ReceivingReport = require('../../src/models/ReceivingReport') as typeof import('../../src/models/ReceivingReport');
const AuditLog = require('../../src/models/AuditLog') as typeof import('../../src/models/AuditLog');
type ItemDoc = InstanceType<typeof Item>;

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());

let admin: TestUser;
let clerk: TestUser;
let tube: ItemDoc;
let tire: ItemDoc;
beforeEach(async () => {
  await db.clearDb();
  admin = await createUser({ role: 'admin', costCenters: undefined });
  clerk = await createUser({ permissions: ['addTransactions'], costCenters: ['servitek'] });
  [tube, tire] = await Item.create([
    { costCenter: 'servitek', itemId: 'ITM-00001', code: 'TUBE' },
    { costCenter: 'servitek', itemId: 'ITM-00002', code: 'TIRE' },
  ]);
});

// A receiving report (BRR, IN) or, with path '/out', a Batch Out slip.
const slip = (body: object = {}, path = '', user = clerk) =>
  as(user).post(`/api/receiving-reports${path}`, {
    date: '2026-11-20',
    reportNo: '46954',
    customerName: 'bis# 92479',
    receivedBy: 'pedro',
    lines: [
      { itemId: tube.id, quantity: 5, unit: 'pcs' },
      { itemId: tire.id, quantity: 2, unit: 'sets' },
    ],
    ...body,
  });
const balanceOf = async (item: ItemDoc) => (await Item.findById(item._id))!.balance;
const day = (text: string) => new Date(`${text}T00:00:00.000Z`);

describe('saving a slip', () => {
  it('saves a receiving report: one IN per line, and the report itself', async () => {
    const res = await slip();

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ customerName: 'BIS# 92479 - No. 46954', totalQuantity: 7 });
    expect(await balanceOf(tube)).toBe(5);
    expect(await balanceOf(tire)).toBe(2);

    const report = await ReceivingReport.findOne().lean();
    expect(report).toMatchObject({ kind: 'IN', reportNo: '46954', customerName: 'BIS# 92479', receivedBy: 'PEDRO' });
    const entries = await Transaction.find().lean();
    expect(entries.map((e) => e.type)).toEqual(['IN', 'IN']);
    expect(report!.lines.map((l) => String(l.transaction)).sort()).toEqual(entries.map((e) => String(e._id)).sort());
    expect(await AuditLog.countDocuments({ action: 'receiving.create' })).toBe(1);
  });

  it('saves a Batch Out slip as OUT entries', async () => {
    const res = await slip({ releasedBy: 'maria' }, '/out');
    expect(res.status).toBe(201);
    expect(await balanceOf(tube)).toBe(-5);
    expect((await ReceivingReport.findOne().lean())!.releasedBy).toBe('MARIA');
    expect(await AuditLog.countDocuments({ action: 'batchout.create' })).toBe(1);
  });

  it('adds up an item that is on more than one line', async () => {
    await slip({ lines: [{ itemId: tube.id, quantity: 5 }, { itemId: tube.id, quantity: 3 }] });
    expect(await balanceOf(tube)).toBe(8);
  });

  it('uses just the number when there is no customer name', async () => {
    const res = await slip({ customerName: '' });
    expect(res.body.customerName).toBe('No. 46954');
  });

  it.each([
    [{ reportNo: 'BRR-1' }, 'Ref. No.: type only the number printed on the slip (e.g. 46954)'],
    [{ lines: [] }, 'Enter at least one quantity and item'],
    [{ lines: [{ itemId: 'x', quantity: 1 }] }, 'Line 1: item is not valid'],
    [{ lines: [{ itemId: 'x', quantity: 1, unit: 'crates' }] }, 'Line 1: unit must be one of pcs, sets, pairs, boxes, rolls'],
  ])('refuses %j', async (change, message) => {
    const res = await slip(change);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe(message);
  });

  it('allows at most 12 lines', async () => {
    const res = await slip({ lines: Array(13).fill({ itemId: tube.id, quantity: 1 }) });
    expect(res.status).toBe(400);
  });

  it("saves nothing when one line's item is in another cost center", async () => {
    const other = await Item.create({ costCenter: 'carlota', code: 'OTHER' });
    const res = await slip({ lines: [{ itemId: tube.id, quantity: 1 }, { itemId: other.id, quantity: 1 }] });
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Line 2: item not found');
    expect(await Transaction.countDocuments()).toBe(0);
    expect(await ReceivingReport.countDocuments()).toBe(0);
  });
});

describe('a Ref. No. that was saved before', () => {
  it('is refused, so the stock is not moved twice', async () => {
    await slip();
    const res = await slip();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'DUPLICATE_REPORT' });
    expect(res.body.message).toMatch(/Receiving report No. 46954 was already saved/);
    expect(await balanceOf(tube)).toBe(5);
  });

  it('is saved again when the user confirms', async () => {
    await slip();
    const res = await slip({ allowDuplicate: true });
    expect(res.status).toBe(201);
    expect(await balanceOf(tube)).toBe(10);
  });

  it('is numbered separately for receiving reports and Batch Out', async () => {
    await slip();
    expect((await slip({}, '/out')).status).toBe(201);
  });

  it('is shown by the check endpoint', async () => {
    expect((await as(clerk).get('/api/receiving-reports/check?reportNo=46954')).body.existing).toBeNull();
    await slip();
    const res = await as(clerk).get('/api/receiving-reports/check?reportNo=46954');
    expect(res.body.existing.savedAt).toBeTruthy();
    expect((await as(clerk).get('/api/receiving-reports/check?reportNo=46954&kind=OUT')).body.existing).toBeNull();
  });
});

describe('changing a slip', () => {
  const entryOf = async (item: ItemDoc) => Transaction.findOne({ item: item._id }).lean();

  it('moves the whole slip to a new date', async () => {
    await slip();
    const entry = await entryOf(tube);

    const res = await as(admin).patch(`/api/receiving-reports/by-transaction/${entry!._id}/date`, { date: '2026-11-18' });

    expect(res.status).toBe(200);
    expect(res.body.changed).toBe(true);
    const dates = (await Transaction.find().lean()).map((e) => e.date.toISOString());
    expect(dates).toEqual([day('2026-11-18').toISOString(), day('2026-11-18').toISOString()]);
    expect((await ReceivingReport.findOne())!.date).toEqual(day('2026-11-18'));
    expect(await AuditLog.countDocuments({ action: 'receiving.redate' })).toBe(1);
  });

  it('does nothing when the date is the same', async () => {
    await slip();
    const entry = await entryOf(tube);
    const res = await as(admin).patch(`/api/receiving-reports/by-transaction/${entry!._id}/date`, { date: '2026-11-20' });
    expect(res.body.changed).toBe(false);
  });

  it('lets only admins move a slip', async () => {
    await slip();
    const entry = await entryOf(tube);
    const res = await as(clerk).patch(`/api/receiving-reports/by-transaction/${entry!._id}/date`, { date: '2026-11-18' });
    expect(res.status).toBe(403);
  });

  it("won't change one slip entry's date or type on its own", async () => {
    await slip();
    const entry = await entryOf(tube);
    const date = await as(admin).patch(`/api/transactions/${entry!._id}`, { date: '2026-11-18' });
    const type = await as(admin).patch(`/api/transactions/${entry!._id}`, { type: 'OUT' });
    expect(date.status).toBe(400);
    expect(date.body.message).toMatch(/Change slip date/);
    expect(type.status).toBe(400);
  });

  it("puts an edited quantity on the slip's line too", async () => {
    await slip();
    const entry = await entryOf(tube);

    await as(admin).patch(`/api/transactions/${entry!._id}`, { quantity: 9 });

    const line = (await ReceivingReport.findOne().lean())!.lines.find((l) => String(l.item) === tube.id);
    expect(line!.quantity).toBe(9);
    expect(await balanceOf(tube)).toBe(9);
  });

  it('takes a rolled-back entry off its slip, and removes the slip with its last line', async () => {
    await slip();
    const tubeEntry = await entryOf(tube);
    const tireEntry = await entryOf(tire);

    await as(admin).post(`/api/transactions/${tubeEntry!._id}/rollback`);
    expect((await ReceivingReport.findOne().lean())!.lines).toHaveLength(1);

    await as(admin).post(`/api/transactions/${tireEntry!._id}/rollback`);
    expect(await ReceivingReport.countDocuments()).toBe(0);
    expect(await balanceOf(tube)).toBe(0);
  });
});

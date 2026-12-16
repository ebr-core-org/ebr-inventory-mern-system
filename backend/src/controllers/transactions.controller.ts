import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import Item from '../models/Item';
import Transaction from '../models/Transaction';
import ReceivingReport from '../models/ReceivingReport';
import StockTransfer from '../models/StockTransfer';
import { recalculateItem, balanceOn } from '../services/balance.service';
import { broadcast, sourceClientId, TRANSACTION_VIEWERS } from '../services/events.service';
import { record, diff, itemTarget } from '../services/audit.service';
import HttpError from '../utils/httpError';
import { parseDay, today, parseWholeNumber, parseObjectId, containsRegex, searchWords, parsePage } from '../utils/parse';
import { itemConditions, entryMatch, andFilter, itemSort } from '../utils/filters';
import type { CostCenter } from '../config/costCenters';

const { ACTIVE } = Item;
const { ENTRY_TYPES } = Transaction;
const { kindFilter } = ReceivingReport;
const { lineQuantities } = StockTransfer;

type ObjectId = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;
// A MongoDB filter, built up from the request.
type Filter = Record<string, any>; // TODO(ts): typed Item / Transaction filters

// The item fields these endpoints read (lean).
interface ItemRow {
  _id: ObjectId;
  costCenter?: string;
  itemId?: string | null;
  code: string;
  brand?: string | null;
  typeDesign?: string | null;
  archivedAt?: Date | null;
}

// A ledger entry as these endpoints read it (lean); each query selects some of these.
interface EntryRow {
  _id: ObjectId;
  item: ObjectId;
  date: Date;
  type: string;
  quantity: number;
  customerName?: string;
  neededBy?: Date | null;
  notes?: string;
  isBalanceForwarded?: boolean;
  releasedAt?: Date | null;
  transfer?: ObjectId | null;
}

// One line of a Stock Transfer document.
interface TransferLineDoc {
  fromItem: ObjectId;
  toItem: ObjectId;
  outQuantity?: number | null;
  inQuantity?: number | null;
  quantity?: number | null;
  outTransaction?: ObjectId;
  inTransaction?: ObjectId;
}

// What StockTransfer's lineOf method (models/StockTransfer.js) gives; Mongoose doesn't type
// methods added after the schema.
type LineOf = { index: number; line: TransferLineDoc; side: 'OUT' | 'IN' } | null;
type WithLineOf = { lineOf(transactionId: unknown): LineOf };

// What an announcement says happened (shown to the other PCs).
type Activity = Record<string, unknown>;
// A recalculated item (balance.service recalculateItem), as announce reads it.
type AnnouncedItem = { _id: unknown; code?: string } | null;

// Entries shown under each item group before "View all".
const PREVIEW_ENTRIES = 2;

// GET /api/transactions?search=&page=&limit=&sort= plus the filters in utils/filters.js.
// One group per item, most recent activity first (or ?sort=, see itemSort), each with its latest entries.
// With a type or date filter, only items with matching entries are listed, and only
// those entries are shown. `summary` totals the matching entries across all pages.
export async function listTransactions(req: Request, res: Response) {
  const { page, limit, skip } = parsePage(req.query);
  const search = String(req.query.search ?? '').trim();
  const match = entryMatch(req.query);

  const conditions: unknown[] = [{ costCenter: req.costCenter }, ACTIVE, ...itemConditions(req.query)];
  // Every word must match the item ID, code, brand or a customer on the item's transactions.
  const words = searchWords(search);
  const customerItemIds = await Promise.all(
    words.map((word) => Transaction.distinct('item', { customerName: containsRegex(word) })),
  );
  words.forEach((word, i) => {
    const rx = containsRegex(word);
    conditions.push({ $or: [{ itemId: rx }, { code: rx }, { brand: rx }, { _id: { $in: customerItemIds[i] } }] });
  });
  if (match) conditions.push({ _id: { $in: await Transaction.distinct('item', match) } });
  const filter: Filter = andFilter(conditions);
  const { sort, collation } = itemSort(req.query, { lastTransactionDate: -1, updatedAt: -1, _id: -1 });

  const [total, items] = await Promise.all([
    Item.countDocuments(filter),
    Item.find(filter)
      .sort(sort)
      .collation(collation)
      .skip(skip)
      .limit(limit)
      .select('itemId category code brand typeDesign balance transactionCount lastTransactionDate lastTransactionType')
      .lean<ItemRow[]>(),
  ]);

  const previews = await Transaction.aggregate<{ _id: ObjectId; matchCount: number; entries: unknown[] }>([
    { $match: { item: { $in: items.map((item) => item._id) }, ...match } },
    { $sort: { isBalanceForwarded: 1, date: -1, _id: -1 } },
    {
      $group: {
        _id: '$item',
        matchCount: { $sum: 1 },
        entries: {
          $push: {
            _id: '$_id',
            date: '$date',
            type: '$type',
            quantity: '$quantity',
            customerName: '$customerName',
            neededBy: '$neededBy',
            notes: '$notes',
            endingBalance: '$endingBalance',
            countedQuantity: '$countedQuantity',
            adjustment: '$adjustment',
          },
        },
      },
    },
    { $project: { matchCount: 1, entries: { $slice: ['$entries', PREVIEW_ENTRIES] } } },
  ]);
  const previewByItem = new Map(previews.map((p) => [String(p._id), p]));

  res.json({
    groups: items.map((item) => {
      const preview = previewByItem.get(String(item._id));
      return { item, entries: preview?.entries ?? [], matchCount: preview?.matchCount ?? 0 };
    }),
    summary: await summarize(filter, match),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
}

// IN and OUT quantity totals of the entries behind a filtered list. itemFilter always
// includes the cost center, so only its entries are counted.
async function summarize(itemFilter: Filter, match: Filter | null | undefined) {
  const entryFilter = { ...match, item: { $in: await Item.distinct('_id', itemFilter) } };
  const totals = await Transaction.aggregate<{ _id: string; quantity: number; adjustment: number }>([
    { $match: entryFilter },
    { $group: { _id: '$type', quantity: { $sum: '$quantity' }, adjustment: { $sum: { $ifNull: ['$adjustment', 0] } } } },
  ]);
  const byType: Record<string, (typeof totals)[number] | undefined> = Object.fromEntries(totals.map((t) => [t._id, t]));
  return {
    in: byType.IN?.quantity ?? 0,
    out: byType.OUT?.quantity ?? 0,
    reserve: byType.RESERVE?.quantity ?? 0,
    // The net change made by physical counts.
    adjust: byType.ADJUST?.adjustment ?? 0,
  };
}

// GET /api/transactions/:id — one entry for the details panel: its item, who recorded it
// and when, and the slip it came from (receiving report or Batch Out), if any.
export async function getTransaction(req: Request, res: Response) {
  const id = parseObjectId(req.params.id as string, 'Transaction');
  const [transaction, report] = await Promise.all([
    Transaction.findById(id)
      .select(
        'item date type quantity countedQuantity adjustment customerName neededBy notes endingBalance isBalanceForwarded transfer createdBy createdAt releasedAt releasedBy',
      )
      .populate<{ item: ItemRow | null }>('item', 'costCenter itemId category code brand typeDesign')
      .populate('createdBy', 'userId name role')
      .populate('releasedBy', 'userId name role')
      .lean(),
    ReceivingReport.findOne({ 'lines.transaction': id })
      .select('kind reportNo receivedBy releasedBy lines')
      .lean<{ kind?: string; reportNo?: string; receivedBy?: string; releasedBy?: string; lines: { transaction?: ObjectId; unit?: string }[] }>(),
  ]);
  // Another cost center's entry is answered like a missing one.
  if (!transaction || transaction.item?.costCenter !== req.costCenter) throw new HttpError(404, 'Transaction not found');

  const receiving = report && {
    kind: report.kind === 'OUT' ? 'OUT' : 'IN',
    reportNo: report.reportNo,
    receivedBy: report.receivedBy,
    releasedBy: report.releasedBy,
    unit: report.lines.find((line) => String(line.transaction) === String(id))?.unit,
    lineCount: report.lines.length,
  };
  res.json({ transaction, receiving: receiving ?? null, transfer: await transferInfo(transaction) });
}

// For a Stock Transfer leg: both cost centers, the reference and the item on the other side.
async function transferInfo(transaction: { _id: unknown; transfer?: unknown }) {
  if (!transaction.transfer) return null;
  const transfer = await StockTransfer.findById(transaction.transfer).lean();
  const found = transfer && (StockTransfer.hydrate(transfer) as unknown as WithLineOf).lineOf(transaction._id);
  if (!found) return null;
  const partnerId = found.side === 'OUT' ? found.line.toItem : found.line.fromItem;
  const partner = await Item.findById(partnerId).select('itemId code brand typeDesign').lean();
  // found: the transfer was found.
  return {
    fromCostCenter: transfer!.fromCostCenter,
    toCostCenter: transfer!.toCostCenter,
    reference: transfer!.reference,
    notes: transfer!.notes,
    side: found.side,
    outQuantity: lineQuantities(found.line).out,
    inQuantity: lineQuantities(found.line).in,
    partner,
  };
}

// Pending reservations are few, so the Reservations page gets them all at once.
const MAX_RESERVATIONS = 500;
const DUE_FILTERS = ['overdue', 'today', 'upcoming'];

// Pending reservations on the cost center's active items, optionally narrowed by item ID,
// code, brand or customer.
export async function reservationMatch(costCenter: CostCenter | undefined, search: string) {
  const itemFilter = { costCenter, ...ACTIVE };
  const match: Filter = { type: 'RESERVE' };
  // Every word must match the item (ID, code, brand) or the customer.
  const words = searchWords(search);
  if (words.length) {
    const itemIds = await Promise.all(
      words.map((word) => {
        const rx = containsRegex(word);
        return Item.distinct('_id', { ...itemFilter, $or: [{ itemId: rx }, { code: rx }, { brand: rx }] });
      }),
    );
    match.$and = words.map((word, i) => ({ $or: [{ item: { $in: itemIds[i] } }, { customerName: containsRegex(word) }] }));
  }
  match.item = { $in: await Item.distinct('_id', itemFilter) };
  return match;
}

// The neededBy condition of each due filter. No needed-by date counts as upcoming.
function dueConditions(day: Date): Record<string, Filter> {
  return {
    overdue: { neededBy: { $lt: day } },
    today: { neededBy: day },
    upcoming: { $or: [{ neededBy: { $gt: day } }, { neededBy: null }] },
  };
}

export async function countReservations(match: Filter, day: Date) {
  const due = dueConditions(day);
  const [all, overdue, dueToday, upcoming] = await Promise.all([
    Transaction.countDocuments(match),
    Transaction.countDocuments({ $and: [match, due.overdue] }),
    Transaction.countDocuments({ $and: [match, due.today] }),
    Transaction.countDocuments({ $and: [match, due.upcoming] }),
  ]);
  return { all, overdue, today: dueToday, upcoming };
}

// GET /api/transactions/reservations?search=&due=overdue|today|upcoming — the Reservations
// page: every pending reservation, soonest needed first (no needed-by date last).
// `counts` ignore `due` but respect `search`, for the due filter's numbers.
export async function listReservations(req: Request, res: Response) {
  const search = String(req.query.search ?? '').trim();
  const due = String(req.query.due ?? '').toLowerCase();
  if (due && !DUE_FILTERS.includes(due)) throw new HttpError(400, 'Due must be overdue, today or upcoming');

  const day = today();
  const match = await reservationMatch(req.costCenter, search);
  const filter = due ? { $and: [match, dueConditions(day)[due]] } : match;

  const [ordered, counts] = await Promise.all([
    Transaction.aggregate<{ _id: ObjectId }>([
      { $match: filter },
      // Far-future stand-in, so reservations without a needed-by date sort last.
      { $addFields: { sortDay: { $ifNull: ['$neededBy', new Date(8.64e15)] } } },
      { $sort: { sortDay: 1, date: 1, _id: 1 } },
      { $limit: MAX_RESERVATIONS },
      { $project: { _id: 1 } },
    ]),
    countReservations(match, day),
  ]);

  const ids = ordered.map((r) => r._id);
  const found = await Transaction.find({ _id: { $in: ids } })
    .select('item date quantity customerName neededBy notes createdBy createdAt')
    .populate('item', 'itemId category code brand typeDesign balance')
    .populate('createdBy', 'name')
    .lean();
  const byId = new Map(found.map((r) => [String(r._id), r]));

  res.json({ reservations: ids.map((id) => byId.get(String(id))).filter(Boolean), counts, today: day });
}

// GET /api/transactions/reservations/count — for the sidebar badge.
export async function reservationCounts(req: Request, res: Response) {
  const { all, overdue } = await countReservations(await reservationMatch(req.costCenter, ''), today());
  res.json({ pending: all, overdue });
}

// POST /api/transactions — Add Transaction. Saves the entry and updates the item's
// balance in one MongoDB transaction; back-dated entries re-run the item's ledger.
export async function createTransaction(req: Request, res: Response) {
  const body = req.body ?? {};
  const itemId = parseObjectId(body.itemId as string, 'Item');
  const date = parseDay(body.date);
  const type = String(body.type ?? '').toUpperCase();
  if (!ENTRY_TYPES.includes(type)) throw new HttpError(400, 'Choose IN, OUT or RESERVE');
  const quantity = parseWholeNumber(body.quantity, 'Quantity', { min: 1 });
  const customerName = String(body.customerName ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
  // Reservation details; IN and OUT entries don't keep them.
  const isReserve = type === 'RESERVE';
  const neededBy = isReserve && body.neededBy ? parseDay(body.neededBy, 'Needed-by date') : undefined;
  const notes = isReserve ? String(body.notes ?? '').trim().slice(0, 300) : '';

  const result = await mongoose.connection.transaction(async (session) => {
    const target = await Item.findOne({ _id: itemId, costCenter: req.costCenter })
      .select('itemId code brand typeDesign archivedAt')
      .session(session)
      .lean<ItemRow>();
    if (!target) throw new HttpError(404, 'Item not found');
    if (target.archivedAt) throw new HttpError(409, 'This item is archived. Restore it on the Items page first.');

    const [transaction] = await Transaction.create(
      [{ item: itemId, date, type, quantity, customerName, neededBy, notes, createdBy: req.user!._id }],
      { session },
    );
    await record(
      req,
      {
        action: 'transaction.create',
        target: itemTarget(target),
        details: { transactionId: transaction._id, date, type, quantity, customerName, ...(isReserve && { neededBy, notes }) },
      },
      session,
    );
    const item = await recalculateItem(itemId, session);
    const saved = await Transaction.findById(transaction._id).session(session).lean();
    return { transaction: saved, item };
  });

  announce(req, result.item, { kind: 'transaction', type, quantity });
  res.status(201).json(result);
}

// POST /api/transactions/:id/release { date } — confirms a reservation is out of stock.
// The entry becomes OUT on the release date (default today), so the Daily Report shows
// the stock leaving on the day it left.
export async function releaseReservation(req: Request, res: Response) {
  const id = parseObjectId(req.params.id as string, 'Transaction');
  const date = req.body?.date ? parseDay(req.body.date, 'Release date') : today();

  const result = await mongoose.connection.transaction(async (session) => {
    const { entry, target } = await loadReservation(req, id, session);
    await Transaction.updateOne(
      { _id: id },
      { type: 'OUT', date, releasedAt: new Date(), releasedBy: req.user!._id },
      { session },
    );
    await record(
      req,
      {
        action: 'transaction.release',
        target: itemTarget(target),
        details: { transactionId: id, reservedOn: entry.date, date, quantity: entry.quantity, customerName: entry.customerName },
      },
      session,
    );
    const item = await recalculateItem(entry.item, session);
    const saved = await Transaction.findById(id).session(session).lean();
    return { transaction: saved, item, quantity: entry.quantity };
  });

  announce(req, result.item, { kind: 'release', quantity: result.quantity });
  res.json({ transaction: result.transaction, item: result.item });
}

// DELETE /api/transactions/:id — cancels a reservation; the stock goes back. Only
// reservations can be deleted: IN and OUT entries stay in the ledger.
export async function cancelReservation(req: Request, res: Response) {
  const id = parseObjectId(req.params.id as string, 'Transaction');

  const result = await mongoose.connection.transaction(async (session) => {
    const { entry, target } = await loadReservation(req, id, session);
    await Transaction.deleteOne({ _id: id }, { session });
    await record(
      req,
      {
        action: 'transaction.cancel',
        target: itemTarget(target),
        details: {
          transactionId: id,
          date: entry.date,
          quantity: entry.quantity,
          customerName: entry.customerName,
          neededBy: entry.neededBy,
          notes: entry.notes,
        },
      },
      session,
    );
    const item = await recalculateItem(entry.item, session);
    return { item, quantity: entry.quantity };
  });

  announce(req, result.item, { kind: 'cancel', quantity: result.quantity });
  res.json({ item: result.item });
}

// POST /api/transactions/:id/rollback — rollbackTransactions. Removes any entry except the balance
// forwarded (changed with Edit Item) as if it was never recorded: its line comes off the
// receiving report it came from (the report goes when it has no lines left) and the item's
// ledger is re-run. Only the Activity log keeps a record of it.
export async function rollbackTransaction(req: Request, res: Response) {
  const id = parseObjectId(req.params.id as string, 'Transaction');

  // A rolled-back transfer line also returns the other leg's item (partner).
  type RollbackResult = { item: AnnouncedItem; type: string; quantity: number; partner?: { item: AnnouncedItem; costCenter: string; type: string; quantity: number } };
  const result = await mongoose.connection.transaction(async (session): Promise<RollbackResult> => {
    const entry = await Transaction.findById(id)
      .select('item date type quantity customerName neededBy notes isBalanceForwarded releasedAt transfer')
      .session(session)
      .lean<EntryRow>();
    if (!entry) throw new HttpError(404, 'Transaction not found');
    if (entry.isBalanceForwarded) {
      throw new HttpError(409, 'The balance forwarded can only be changed with Edit Item on the Items page.');
    }
    const target = await Item.findOne({ _id: entry.item, costCenter: req.costCenter })
      .select('itemId code brand typeDesign archivedAt')
      .session(session)
      .lean<ItemRow>();
    if (!target) throw new HttpError(404, 'Transaction not found');
    if (target.archivedAt) throw new HttpError(409, 'This item is archived. Restore it on the Items page first.');
    if (entry.transfer) return rollbackTransferLine(req, entry, session);

    await Transaction.deleteOne({ _id: id }, { session });
    const report = await ReceivingReport.findOneAndUpdate(
      { 'lines.transaction': id },
      { $pull: { lines: { transaction: id } } },
      { returnDocument: 'after', session },
    ).lean<{ _id: ObjectId; reportNo?: string; lines: unknown[] }>();
    if (report && !report.lines.length) await ReceivingReport.deleteOne({ _id: report._id }, { session });

    await record(
      req,
      {
        action: 'transaction.rollback',
        target: itemTarget(target),
        details: {
          transactionId: id,
          date: entry.date,
          type: entry.type,
          quantity: entry.quantity,
          customerName: entry.customerName,
          ...(entry.releasedAt && { wasReserved: true }),
          ...(report && { reportNo: report.reportNo }),
        },
      },
      session,
    );
    const item = await recalculateItem(entry.item, session);
    return { item, type: entry.type, quantity: entry.quantity };
  });

  if (result.partner) {
    // A transfer line: both legs went, so both cost centers hear about it.
    const activity = { kind: 'rollback', quantity: result.quantity };
    announceIn(req, result.partner.costCenter, [result.partner.item], { ...activity, type: result.partner.type, quantity: result.partner.quantity });
  }
  announce(req, result.item, { kind: 'rollback', type: result.type, quantity: result.quantity });
  res.json({ item: result.item });
}

// The other leg of a Stock Transfer line, with the transfer and the line, for rollback and edit.
async function loadTransferLine(entry: EntryRow, session: Session) {
  const transfer = await StockTransfer.findById(entry.transfer).session(session);
  const found = (transfer as unknown as WithLineOf | null)?.lineOf(entry._id);
  if (!found) throw new HttpError(409, "This entry's stock transfer could not be found.");
  const otherId = found.side === 'OUT' ? found.line.inTransaction : found.line.outTransaction;
  const other = await Transaction.findById(otherId).select('item date type quantity customerName').session(session).lean<EntryRow>();
  if (!other) throw new HttpError(409, "The other side of this stock transfer could not be found.");
  const otherItem = await Item.findById(other.item).select('costCenter itemId code brand typeDesign archivedAt').session(session).lean<ItemRow>();
  if (otherItem?.archivedAt) {
    throw new HttpError(409, `The other side of this transfer (${otherItem.itemId}) is archived. Restore it on the Items page first.`);
  }
  // found: the transfer was found.
  const otherCostCenter = found.side === 'OUT' ? transfer!.toCostCenter : transfer!.fromCostCenter;
  return { transfer: transfer!, ...found, other, otherItem, otherCostCenter };
}

// Rolls back both legs of a Stock Transfer line: the line comes off the transfer (which goes
// when it has no lines left), both items' ledgers are re-run, and both Activity logs record it.
async function rollbackTransferLine(req: Request, entry: EntryRow, session: Session) {
  const { transfer, index, other, otherItem, otherCostCenter } = await loadTransferLine(entry, session);
  await Transaction.deleteMany({ _id: { $in: [entry._id, other._id] } }, { session });
  transfer.lines.splice(index, 1);
  if (transfer.lines.length) await transfer.save({ session });
  else await transfer.deleteOne({ session });

  const target = await Item.findById(entry.item).select('itemId code brand typeDesign').session(session).lean<ItemRow>();
  const details = {
    transferId: transfer._id,
    reference: transfer.reference,
    fromCostCenter: transfer.fromCostCenter,
    toCostCenter: transfer.toCostCenter,
    date: entry.date,
    quantity: entry.quantity,
  };
  await record(
    req,
    {
      action: 'transfer.rollback',
      // The entry's item was found by the caller.
      target: itemTarget(target!),
      details: { ...details, transactionId: entry._id, type: entry.type, otherQuantity: other.quantity },
    },
    session,
  );
  await record(
    inCostCenter(req, otherCostCenter),
    {
      action: 'transfer.rollback',
      // The other leg's item exists (it may be in another cost center).
      target: itemTarget(otherItem!),
      details: { ...details, transactionId: other._id, type: other.type, quantity: other.quantity, otherQuantity: entry.quantity },
    },
    session,
  );
  const item = await recalculateItem(entry.item, session);
  const partnerItem = await recalculateItem(other.item, session);
  return {
    item,
    type: entry.type,
    quantity: entry.quantity,
    partner: { item: partnerItem, costCenter: otherCostCenter, type: other.type, quantity: other.quantity },
  };
}

const EDIT_FIELDS = ['date', 'type', 'quantity', 'customerName', 'neededBy', 'notes'];
// An entry's editable fields with dates as YYYY-MM-DD, so diff() compares values and the
// Activity log shows plain days.
const dayText = (date: Date | string | null | undefined) => (date ? new Date(date).toISOString().slice(0, 10) : '');
const editable = (entry: Partial<EntryRow> & { date?: Date; type?: string; quantity?: number }) => ({
  date: dayText(entry.date),
  type: entry.type,
  quantity: entry.quantity,
  customerName: entry.customerName ?? '',
  neededBy: dayText(entry.neededBy),
  notes: entry.notes ?? '',
});

// PATCH /api/transactions/:id { date?, type?, quantity?, customerName?, neededBy?, notes? } — editTransactions.
// Corrects an entry in place; only the fields sent change. Not entries of archived items. The
// balance forwarded can only change its date (its amount is set with Edit Item), and not to a day
// after the item's first other entry. IN ↔ OUT only (reservations keep their type: use Confirm out or
// Cancel); needed-by and notes are for pending reservations. Entries on a receiving report /
// batch out slip keep the slip's date and type; a new quantity also goes on the slip's line.
// Stock Transfer entries keep their type; a new date also goes on the other leg, a new quantity
// only on this one (each side has its own), and both go on the transfer's line. The item's ledger is re-run.
export async function updateTransaction(req: Request, res: Response) {
  const id = parseObjectId(req.params.id as string, 'Transaction');
  const body = req.body ?? {};
  const has = (field: string) => body[field] !== undefined;

  const result = await mongoose.connection.transaction(async (session) => {
    const entry = await Transaction.findById(id)
      .select('item date type quantity customerName neededBy notes isBalanceForwarded transfer')
      .session(session)
      .lean<EntryRow>();
    if (!entry) throw new HttpError(404, 'Transaction not found');
    if (entry.isBalanceForwarded && ['type', 'quantity', 'customerName', 'neededBy', 'notes'].some(has)) {
      throw new HttpError(400, 'Only the date of the balance forwarded can change here. Change its amount with Edit Item on the Items page.');
    }
    if (entry.type === 'ADJUST') {
      throw new HttpError(409, 'A physical count can’t be edited. Roll it back and enter the count again.');
    }
    const target = await Item.findOne({ _id: entry.item, costCenter: req.costCenter })
      .select('itemId code brand typeDesign archivedAt')
      .session(session)
      .lean<ItemRow>();
    if (!target) throw new HttpError(404, 'Transaction not found');
    if (target.archivedAt) throw new HttpError(409, 'This item is archived. Restore it on the Items page first.');
    const slip = await ReceivingReport.findOne({ 'lines.transaction': id }).select('kind reportNo').session(session).lean<{ kind?: string; reportNo?: string }>();

    const update: { date?: Date; type?: string; quantity?: number; customerName?: string; neededBy?: Date | null; notes?: string } = {};
    if (has('date')) update.date = parseDay(body.date);
    // The balance forwarded opens the ledger, so it can't be dated after the item's first entry.
    if (entry.isBalanceForwarded && update.date) {
      const first = await Transaction.findOne({ item: entry.item, isBalanceForwarded: { $ne: true } })
        .sort({ date: 1 })
        .select('date')
        .session(session)
        .lean<{ date: Date }>();
      if (first && update.date > first.date) {
        const [y, m, d] = dayText(first.date).split('-');
        throw new HttpError(400, `The balance forwarded date can't be after the item's first transaction (${m}/${d}/${y}).`);
      }
    }
    if (has('type')) {
      const type = String(body.type).toUpperCase();
      if (type !== entry.type) {
        if (entry.type === 'RESERVE' || type === 'RESERVE' || !ENTRY_TYPES.includes(type)) {
          throw new HttpError(400, 'The type can only change between IN and OUT. Use Confirm out or Cancel for reservations.');
        }
        update.type = type;
      }
    }
    if (has('quantity')) update.quantity = parseWholeNumber(body.quantity, 'Quantity', { min: 1 });
    if (has('customerName')) {
      update.customerName = String(body.customerName ?? '').trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 120);
    }
    if (has('neededBy') || has('notes')) {
      if (entry.type !== 'RESERVE') throw new HttpError(400, 'Needed-by date and notes are only for pending reservations');
      if (has('neededBy')) update.neededBy = body.neededBy ? parseDay(body.neededBy, 'Needed-by date') : null;
      if (has('notes')) update.notes = String(body.notes ?? '').trim().slice(0, 300);
    }

    const changes = diff(editable(entry), editable({ ...entry, ...update } as EntryRow), EDIT_FIELDS);
    if (!changes) {
      const saved = await Transaction.findById(id).session(session).lean();
      return { transaction: saved, item: null };
    }
    if (slip && (changes.date || changes.type)) {
      const slipName = slip.kind === 'OUT' ? 'batch out slip' : 'receiving report';
      throw new HttpError(
        400,
        changes.date
          ? `This entry is on a ${slipName}, so its date follows the slip. Use Change slip date to move the whole slip.`
          : `This entry is on a ${slipName}, so its type follows the slip. Roll it back and add it again to change it.`,
      );
    }

    if (entry.transfer && changes.type) {
      throw new HttpError(400, 'Stock transfer entries keep their OUT / IN type. Roll it back and transfer again instead.');
    }
    const linked = entry.transfer && (changes.date || changes.quantity) ? await loadTransferLine(entry, session) : null;

    await Transaction.updateOne({ _id: id }, update, { session, runValidators: true });
    let partner: { item: AnnouncedItem; costCenter: string; type: string; quantity: number } | null = null;
    if (linked) {
      // This side's quantity goes on the line; lines saved with one quantity get both sides now.
      if (changes.quantity) {
        const { out, in: inQty } = lineQuantities(linked.line);
        // changes.quantity: update.quantity is set.
        linked.line.outQuantity = linked.side === 'OUT' ? update.quantity! : out;
        linked.line.inQuantity = linked.side === 'IN' ? update.quantity! : inQty;
      }
      // changes.date: update.date is set.
      if (changes.date && linked.transfer.lines.length === 1) linked.transfer.date = update.date!;
      await linked.transfer.save({ session });
      // Only the date moves the other leg.
      if (changes.date) {
        const otherChanges = diff(editable(linked.other), editable({ ...linked.other, date: update.date }), EDIT_FIELDS);
        await Transaction.updateOne({ _id: linked.other._id }, { date: update.date }, { session, runValidators: true });
        await record(
          inCostCenter(req, linked.otherCostCenter),
          {
            action: 'transaction.update',
            target: itemTarget(linked.otherItem!),
            changes: otherChanges,
            details: { transactionId: linked.other._id, transferId: linked.transfer._id, linkedTo: id },
          },
          session,
        );
        partner = {
          item: await recalculateItem(linked.other.item, session),
          costCenter: linked.otherCostCenter,
          type: linked.other.type,
          quantity: linked.other.quantity,
        };
      }
    }
    if (slip && changes.quantity) {
      await ReceivingReport.updateOne(
        { 'lines.transaction': id },
        { $set: { 'lines.$.quantity': update.quantity } },
        { session },
      );
    }
    await record(
      req,
      {
        action: 'transaction.update',
        target: itemTarget(target),
        changes,
        details: {
          transactionId: id,
          ...(slip && { reportNo: slip.reportNo }),
          ...(entry.transfer && { transferId: entry.transfer }),
        },
      },
      session,
    );
    const item = await recalculateItem(entry.item, session);
    const saved = await Transaction.findById(id).session(session).lean();
    return { transaction: saved, item, partner };
  });

  const { partner, ...saved } = result;
  if (result.item) {
    // An item was recalculated, so the entry was saved.
    announce(req, result.item, { kind: 'edit', type: result.transaction!.type, quantity: result.transaction!.quantity });
  }
  if (partner) announceIn(req, partner.costCenter, [partner.item], { kind: 'edit', type: partner.type, quantity: partner.quantity });
  res.json(saved);
}

// The count date for Adjust to Count: a day, not in the future. Default today.
function countDay(value: unknown) {
  const day = value ? parseDay(value, 'Count date') : today();
  if (day > today()) throw new HttpError(400, 'The count date can’t be in the future');
  return day;
}

// An active item of the cost center, for Adjust to Count.
async function loadCountItem(req: Request, itemId: string, session?: Session) {
  const item = await Item.findOne({ _id: itemId, costCenter: req.costCenter })
    .select('itemId code brand typeDesign archivedAt')
    .session(session as Session)
    .lean<ItemRow>();
  if (!item) throw new HttpError(404, 'Item not found');
  if (item.archivedAt) throw new HttpError(409, 'This item is archived. Restore it on the Items page first.');
  return item;
}

// GET /api/transactions/adjust/preview?itemId=&date= — admin only. The item's system balance and
// pending reservations at the end of the count date, so Adjust to Count can show the difference.
export async function adjustPreview(req: Request, res: Response) {
  const itemId = parseObjectId(req.query.itemId as string, 'Item');
  const day = countDay(req.query.date);
  await loadCountItem(req, itemId);
  const { balance, reserved } = await balanceOn(itemId, day);
  res.json({ date: day, systemBalance: balance, reserved });
}

// POST /api/transactions/adjust { itemId, date, countedQuantity, notes } — admin only. Sets the
// item's balance on the count date to a physical count with an ADJUST entry (see balance.service.js).
// A count that matches the system balance saves no entry; it's only logged as verified.
export async function adjustToCount(req: Request, res: Response) {
  const body = req.body ?? {};
  const itemId = parseObjectId(body.itemId as string, 'Item');
  const date = countDay(body.date);
  const countedQuantity = parseWholeNumber(body.countedQuantity, 'Physical count', { min: 0 });
  const notes = String(body.notes ?? '').trim().slice(0, 300);

  const result = await mongoose.connection.transaction(async (session) => {
    const target = await loadCountItem(req, itemId, session);
    const { balance: systemBalance, reserved } = await balanceOn(itemId, date, session);
    const adjustment = countedQuantity - reserved - systemBalance;
    const details = { date, countedQuantity, systemBalance, reserved, adjustment, notes };

    if (adjustment === 0) {
      await record(req, { action: 'transaction.count_verified', target: itemTarget(target), details }, session);
      const item = await Item.findById(itemId).session(session).lean();
      return { verified: true, transaction: null, item, adjustment };
    }

    const [transaction] = await Transaction.create(
      [{ item: itemId, date, type: 'ADJUST', quantity: Math.abs(adjustment), countedQuantity, adjustment, notes, createdBy: req.user!._id }],
      { session },
    );
    await record(
      req,
      { action: 'transaction.adjust', target: itemTarget(target), details: { transactionId: transaction._id, ...details } },
      session,
    );
    const item = await recalculateItem(itemId, session);
    const saved = await Transaction.findById(transaction._id).session(session).lean();
    return { verified: false, transaction: saved, item, adjustment };
  });

  if (!result.verified) announce(req, result.item, { kind: 'adjust', adjustment: result.adjustment });
  res.status(result.verified ? 200 : 201).json({ verified: result.verified, transaction: result.transaction, item: result.item });
}

// The reservation and its item; 404 if it's gone or in another cost center, 409 if it's not
// a reservation (any more).
async function loadReservation(req: Request, id: string, session: Session) {
  const entry = await Transaction.findById(id).select('item date type quantity customerName neededBy notes').session(session).lean<EntryRow>();
  const target =
    entry &&
    (await Item.findOne({ _id: entry.item, costCenter: req.costCenter }).select('itemId code brand typeDesign').session(session).lean<ItemRow>());
  if (!target) throw new HttpError(404, 'Transaction not found');
  // target: the entry was found.
  if (entry!.type !== 'RESERVE') throw new HttpError(409, 'This entry is not a reservation (it may already be out).');
  return { entry: entry!, target };
}

// Sent after the MongoDB transaction commits, so other PCs re-fetch the saved data.
// `activity` is shown to everyone else, e.g. "[name] has added a transaction".
// costCenter: the item's cost center, when it isn't the request's (Stock Transfer).
// item: a recalculated item; the callers' items always exist.
function announce(req: Request, item: AnnouncedItem, activity: Activity | undefined, costCenter: string | undefined = req.costCenter) {
  broadcast('item-changed', {
    itemId: String(item!._id),
    activity: activity && { ...activity, actorName: req.user!.name, itemCode: item!.code },
    sourceClientId: sourceClientId(req),
  }, { costCenter });
  // Items page users who can't open the Transactions page only learn that the item changed (its balance).
  broadcast('item-changed', { itemId: String(item!._id) }, {
    permission: 'viewItems',
    unless: TRANSACTION_VIEWERS,
    costCenter,
  });
}

// Announces several items of one cost center; only the first carries `activity`, so other PCs
// get one notice per cost center instead of one per item.
export function announceIn(req: Request, costCenter: string, items: AnnouncedItem[], activity: Activity) {
  items.forEach((item, i) => announce(req, item, i === 0 ? activity : undefined, costCenter));
}

// The request seen from another cost center, so its audit entry lands in that cost center's
// Activity log (audit.service.js record() reads req.costCenter).
export const inCostCenter = (req: Request, costCenter: string): Request => Object.assign(Object.create(req), { costCenter });

// "92479", "BIS-92479", "BIS# 92479" or "#92479" → "92479". Throws unless what's left is 1 to 12 digits.
export function parseBisNumber(value: unknown) {
  const number = String(value ?? '').trim().replace(/^(?:BIS)?\s*(?:NO\.?)?[\s#:.-]*/i, '');
  if (!/^\d{1,12}$/.test(number)) throw new HttpError(400, 'Enter the BIS number, digits only (e.g. 92479)');
  return number;
}

// A customer name on that BIS: "BIS-92479", "BIS# 92479", "BIS #92479", "BIS 92479" or "BIS NO. 92479",
// anywhere in the name (e.g. "BIS-92479/ JO-55772/ FATIMA FUNERAL - No. 46954").
// Not 924790, and not a slip's "No. 92479". Leading zeros don't matter: 092479 is 92479.
export const bisRegex = (number: string) => new RegExp(`(?<![A-Z])BIS\\s*(?:NO\\.?)?[\\s#:.-]*0*${number.replace(/^0+(?=\d)/, '')}(?!\\d)`, 'i');

// "46954", "BRR 46954", "BRR# 46954" or "No. 46954" → "46954". Throws unless what's left is 1 to 12 digits.
export function parseBrrNumber(value: unknown) {
  const number = String(value ?? '').trim().replace(/^(?:BRR)?\s*(?:NO\.?)?[\s#:.-]*/i, '');
  if (!/^\d{1,12}$/.test(number)) throw new HttpError(400, 'Enter the BRR number, digits only (e.g. 46954)');
  return number;
}

// The items in the cost center with entries matching `match`, in the order they first appear,
// each with those entries (oldest first) and their totals. Shared by the BIS and BRR lookups.
async function itemsOnEntries(match: Filter, costCenter: CostCenter | undefined) {
  const rows = await Transaction.aggregate<{ item: unknown; entries: { type: string; quantity: number }[] }>([
    { $match: match },
    { $lookup: { from: Item.collection.name, localField: 'item', foreignField: '_id', as: 'item' } },
    { $unwind: '$item' },
    { $match: { 'item.costCenter': costCenter, 'item.archivedAt': null } },
    { $project: { date: 1, type: 1, quantity: 1, customerName: 1, item: { _id: 1, itemId: 1, code: 1, brand: 1, typeDesign: 1, balance: 1 } } },
    { $sort: { date: 1, _id: 1 } },
    {
      $group: {
        _id: '$item._id',
        item: { $first: '$item' },
        firstDate: { $first: '$date' },
        entries: { $push: { _id: '$_id', date: '$date', type: '$type', quantity: '$quantity', customerName: '$customerName' } },
      },
    },
    { $sort: { firstDate: 1, _id: 1 } },
  ]);
  return rows.map(({ item, entries }) => {
    const totals: Record<string, number> = { IN: 0, OUT: 0, RESERVE: 0 };
    for (const entry of entries) if (entry.type in totals) totals[entry.type] += entry.quantity;
    return { item, totals, entries };
  });
}

// GET /api/transactions/bis?number=92479 — the items in the cost center with entries on that BIS.
export async function listBis(req: Request, res: Response) {
  const number = parseBisNumber(req.query.number);
  const items = await itemsOnEntries({ customerName: bisRegex(number), isBalanceForwarded: { $ne: true } }, req.costCenter);
  res.json({ number, items });
}

// GET /api/transactions/brr?number=46954 — the items on the Bodega Receiving Report slip(s) with
// that Ref. No. in the cost center. Uses the saved slips (receiving.controller.js), not the
// customer name's "No. 46954", which Batch Out slips and Stock Transfers write too. IN slips only;
// a Ref. No. saved more than once shows every save's entries. 046954 is the same as 46954.
export async function listBrr(req: Request, res: Response) {
  const number = parseBrrNumber(req.query.number);
  const reports = await ReceivingReport.find({ costCenter: req.costCenter, ...kindFilter('IN'), reportNo: new RegExp(`^0*${number.replace(/^0+(?=\d)/, '')}$`) })
    .select('lines.transaction')
    .lean<{ lines: { transaction?: ObjectId }[] }[]>();
  const ids = reports.flatMap((report) => report.lines.map((line) => line.transaction)).filter(Boolean);
  const items = ids.length ? await itemsOnEntries({ _id: { $in: ids } }, req.costCenter) : [];
  res.json({ number, items });
}


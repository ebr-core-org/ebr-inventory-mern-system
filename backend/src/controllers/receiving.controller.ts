import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import Item from '../models/Item';
import Transaction from '../models/Transaction';
import ReceivingReport from '../models/ReceivingReport';
import { recalculateItem } from '../services/balance.service';
import { broadcast, sourceClientId, EVERYONE } from '../services/events.service';
import { record } from '../services/audit.service';
import HttpError from '../utils/httpError';
import type { CostCenter } from '../config/costCenters';
import { parseDay, parseWholeNumber, parseObjectId } from '../utils/parse';

const { LINE_LIMIT, UNITS, kindFilter } = ReceivingReport;

type SlipKind = 'IN' | 'OUT';

// The fields of an item a slip reads.
interface SlipItem {
  _id: mongoose.Types.ObjectId;
  itemId?: string | null;
  code?: string;
  archivedAt?: Date | null;
}

// A saved slip, as updateSlipDate reads it.
interface SavedSlip {
  _id: mongoose.Types.ObjectId;
  kind?: string;
  reportNo?: string;
  date: Date;
  lines: { item: mongoose.Types.ObjectId; quantity: number; unit: string; transaction?: mongoose.Types.ObjectId | null }[];
}

// One slip line, as checked from the body; transaction is added once it's saved.
interface SlipLine {
  item: string;
  quantity: number;
  unit: string;
  transaction?: mongoose.Types.ObjectId;
}

// Same clean-up as a transaction's customer name: trimmed, single spaces, uppercase.
const clean = (value: unknown, max: number) => String(value ?? '').trim().replace(/\s+/g, ' ').toUpperCase().slice(0, max);

// The CUSTOMER NAME saved on each transaction, as the workbook's BRR form writes it:
// both → "BIS# 92479 - No. 46954", only one → just that one.
export function customerText(customerName: string, reportNo: string) {
  if (customerName && reportNo) return `${customerName} - No. ${reportNo}`;
  return reportNo ? `No. ${reportNo}` : customerName;
}

// What differs between the two slips.
const SLIPS: Record<SlipKind, { person: 'receivedBy' | 'releasedBy'; action: string; redateAction: string; name: string }> = {
  IN: { person: 'receivedBy', action: 'receiving.create', redateAction: 'receiving.redate', name: 'Receiving report' },
  OUT: { person: 'releasedBy', action: 'batchout.create', redateAction: 'batchout.redate', name: 'Batch out' },
};

// A date as YYYY-MM-DD, for the Activity log's from → to.
const dayText = (date: Date) => new Date(date).toISOString().slice(0, 10);

// The last slip of this kind with this Ref. No. in the cost center.
const findSlip = (costCenter: CostCenter | undefined, kind: SlipKind, reportNo: string) =>
  ReceivingReport.findOne({ costCenter, reportNo, ...kindFilter(kind) }).sort({ createdAt: -1 }).select('createdAt').lean<{ createdAt: Date }>();

// GET /api/receiving-reports/check?reportNo=&kind=IN|OUT — has this slip been saved before in the
// cost center? Receiving reports and Batch Out slips are numbered separately.
export async function checkReportNo(req: Request, res: Response) {
  const reportNo = String(req.query.reportNo ?? '').trim();
  const kind: SlipKind = String(req.query.kind ?? 'IN').toUpperCase() === 'OUT' ? 'OUT' : 'IN';
  if (!reportNo) return res.json({ existing: null });
  const existing = await findSlip(req.costCenter, kind, reportNo);
  res.json({ existing: existing && { savedAt: existing.createdAt } });
}

// POST /api/receiving-reports — save a BRR: every line becomes an IN transaction.
// POST /api/receiving-reports/out — save a Batch Out slip: every line becomes an OUT transaction.
// All in one MongoDB transaction, so a slip is never half saved.
// Body: { date, customerName, receivedBy | releasedBy, reportNo, lines: [{ itemId, quantity, unit }],
//         allowDuplicate }. A Ref. No. saved before needs allowDuplicate: true (409 otherwise),
// because saving it again moves the stock a second time.
export const createReceivingReport = (req: Request, res: Response) => createSlip(req, res, 'IN');
export const createBatchOut = (req: Request, res: Response) => createSlip(req, res, 'OUT');

async function createSlip(req: Request, res: Response, kind: SlipKind) {
  const slip = SLIPS[kind];
  const body = req.body ?? {};
  const date = parseDay(body.date);
  const reportNo = String(body.reportNo ?? '').trim();
  if (reportNo && !/^\d{1,12}$/.test(reportNo)) {
    throw new HttpError(400, 'Ref. No.: type only the number printed on the slip (e.g. 46954)');
  }
  const customerName = clean(body.customerName, 120);
  const person = clean(body[slip.person], 80);

  const rawLines: (Record<string, unknown> | null)[] = Array.isArray(body.lines) ? body.lines : [];
  if (!rawLines.length) throw new HttpError(400, 'Enter at least one quantity and item');
  if (rawLines.length > LINE_LIMIT) throw new HttpError(400, `A slip has at most ${LINE_LIMIT} lines`);
  const lines = rawLines.map((line, i): SlipLine => {
    const label = `Line ${i + 1}`;
    const unit = String(line?.unit ?? 'pcs').toLowerCase();
    if (!UNITS.includes(unit)) throw new HttpError(400, `${label}: unit must be one of ${UNITS.join(', ')}`);
    return {
      item: parseObjectId(line?.itemId, `${label}: item`) as string,
      quantity: parseWholeNumber(line?.quantity, `${label}: quantity`, { min: 1 }),
      unit,
    };
  });

  if (reportNo && !body.allowDuplicate) {
    const existing = await findSlip(req.costCenter, kind, reportNo);
    if (existing) {
      return res.status(409).json({
        code: 'DUPLICATE_REPORT',
        savedAt: existing.createdAt,
        message: `${slip.name} No. ${reportNo} was already saved. Saving it again moves its items a second time.`,
      });
    }
  }

  const custText = customerText(customerName, reportNo);
  const result = await mongoose.connection.transaction(async (session) => {
    const itemIds = [...new Set(lines.map((line) => String(line.item)))];
    const items = await Item.find({ _id: { $in: itemIds }, costCenter: req.costCenter }).select('itemId code brand typeDesign archivedAt').session(session).lean<SlipItem[]>();
    const byId = new Map(items.map((item) => [String(item._id), item]));
    lines.forEach((line, i) => {
      const item = byId.get(String(line.item));
      if (!item) throw new HttpError(404, `Line ${i + 1}: item not found`);
      if (item.archivedAt) throw new HttpError(409, `Line ${i + 1}: ${item.itemId} is archived. Restore it on the Items page first.`);
    });

    const transactions = await Transaction.create(
      lines.map((line) => ({
        item: line.item,
        date,
        type: kind,
        quantity: line.quantity,
        customerName: custText,
        createdBy: req.user!._id,
      })),
      { session, ordered: true },
    );
    lines.forEach((line, i) => {
      line.transaction = transactions[i]._id;
    });

    const [report] = await ReceivingReport.create(
      [{ costCenter: req.costCenter, kind, reportNo, date, customerName, [slip.person]: person, lines, createdBy: req.user!._id }],
      { session },
    );
    for (const id of itemIds) await recalculateItem(id, session);

    const totalQuantity = lines.reduce((sum, line) => sum + line.quantity, 0);
    await record(
      req,
      {
        action: slip.action,
        target: { type: 'receiving', id: report._id, label: reportNo ? `${slip.name} No. ${reportNo}` : slip.name },
        details: {
          reportNo,
          date,
          customerName: custText,
          [slip.person]: person,
          lineCount: lines.length,
          totalQuantity,
          // Every line's item was found above.
          lines: lines.map((line) => ({
            itemId: byId.get(String(line.item))!.itemId,
            code: byId.get(String(line.item))!.code,
            quantity: line.quantity,
            unit: line.unit,
          })),
          duplicateOf: body.allowDuplicate ? reportNo : undefined,
        },
      },
      session,
    );
    return { report, itemIds, totalQuantity };
  });

  // After the commit: other PCs re-fetch each item, and see one notification for the slip.
  // The per-item refreshes carry no transaction details, so everyone gets them (balances).
  for (const itemId of result.itemIds) {
    broadcast('item-changed', { itemId, sourceClientId: sourceClientId(req) }, { permission: EVERYONE, costCenter: req.costCenter });
  }
  broadcast('item-changed', {
    activity: {
      kind: 'transaction',
      actorName: req.user!.name,
      type: kind,
      quantity: result.totalQuantity,
      itemCode: `${result.itemIds.length} item${result.itemIds.length === 1 ? '' : 's'}${reportNo ? ` (${slip.name.toLowerCase()} No. ${reportNo})` : ''}`,
    },
    sourceClientId: sourceClientId(req),
  }, { costCenter: req.costCenter });

  res.status(201).json({ report: result.report, customerName: custText, totalQuantity: result.totalQuantity });
}

// PATCH /api/receiving-reports/by-transaction/:transactionId/date { date } — admin only. Moves a whole
// slip (receiving report or Batch Out) to another day: the slip and every transaction on it get the new
// date together, in one MongoDB transaction, so its lines never drift apart. A single slip entry's date
// can't be edited on its own (transactions.controller.js updateTransaction). Each item's ledger is re-run.
export async function updateSlipDate(req: Request, res: Response) {
  const transactionId = parseObjectId(req.params.transactionId, 'Transaction');
  const date = parseDay(req.body?.date);

  const result = await mongoose.connection.transaction(async (session) => {
    const report = await ReceivingReport.findOne({ 'lines.transaction': transactionId, costCenter: req.costCenter })
      .session(session)
      .lean<SavedSlip>();
    if (!report) throw new HttpError(404, 'This transaction is not on a slip');
    const kind: SlipKind = report.kind === 'OUT' ? 'OUT' : 'IN';
    const slip = SLIPS[kind];
    if (report.date.getTime() === date.getTime()) return { report, kind, changed: false };

    const itemIds = [...new Set(report.lines.map((line) => String(line.item)))];
    const items = await Item.find({ _id: { $in: itemIds } }).select('itemId code archivedAt').session(session).lean<SlipItem[]>();
    const byId = new Map(items.map((item) => [String(item._id), item]));
    const archived = items.find((item) => item.archivedAt);
    if (archived) throw new HttpError(409, `${archived.itemId} is archived. Restore it on the Items page first.`);

    const transactionIds = report.lines.map((line) => line.transaction).filter(Boolean);
    await Transaction.updateMany({ _id: { $in: transactionIds } }, { date }, { session, runValidators: true });
    await ReceivingReport.updateOne({ _id: report._id }, { date }, { session });
    for (const id of itemIds) await recalculateItem(id, session);

    const totalQuantity = report.lines.reduce((sum, line) => sum + line.quantity, 0);
    const label = report.reportNo ? `${slip.name} No. ${report.reportNo}` : slip.name;
    await record(
      req,
      {
        action: slip.redateAction,
        target: { type: 'receiving', id: report._id, label },
        changes: { date: { from: dayText(report.date), to: dayText(date) } },
        details: {
          reportNo: report.reportNo,
          lineCount: report.lines.length,
          totalQuantity,
          lines: report.lines.map((line) => ({
            itemId: byId.get(String(line.item))?.itemId,
            code: byId.get(String(line.item))?.code,
            quantity: line.quantity,
            unit: line.unit,
          })),
        },
      },
      session,
    );
    return { report: { ...report, date }, kind, changed: true, itemIds, totalQuantity };
  });

  if (result.changed) {
    const slip = SLIPS[result.kind];
    // changed: the itemIds were set.
    const itemIds = result.itemIds!;
    for (const itemId of itemIds) {
      broadcast('item-changed', { itemId, sourceClientId: sourceClientId(req) }, { permission: EVERYONE, costCenter: req.costCenter });
    }
    broadcast('item-changed', {
      activity: {
        kind: 'edit',
        actorName: req.user!.name,
        type: result.kind,
        quantity: result.totalQuantity,
        itemCode: `${itemIds.length} item${itemIds.length === 1 ? '' : 's'} (${slip.name.toLowerCase()}${result.report.reportNo ? ` No. ${result.report.reportNo}` : ''} date)`,
      },
      sourceClientId: sourceClientId(req),
    }, { costCenter: req.costCenter });
  }

  res.json({ report: result.report, changed: result.changed });
}


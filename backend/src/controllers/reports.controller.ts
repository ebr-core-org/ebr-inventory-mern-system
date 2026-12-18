import type { Request, Response } from 'express';
import type mongoose from 'mongoose';
import Item from '../models/Item';
import Transaction from '../models/Transaction';
import {
  buildSummaryReport,
  buildTransactionReport,
  buildReconcileReport,
  buildStockcard,
  buildWarehouseReport,
  DAILY_REPORT_COLUMNS,
  TRANSACTION_REPORT_COLUMNS,
  LOCKED_REPORT_COLUMNS,
} from '../services/summaryReport.service';
import { record } from '../services/audit.service';
import { parseDay, today, parseObjectId, allWordsFilter, searchWords } from '../utils/parse';
import { NO_BRAND, entryMatch, itemConditions, listParam, stockCheck } from '../utils/filters';
import { COST_CENTERS, costCenterFileName, costCenterLabel, userCostCenters, type CostCenter } from '../config/costCenters';
import HttpError from '../utils/httpError';

const { ACTIVE } = Item;
const { LEDGER_ORDER } = Transaction;

// The item fields the reports list. A type (not an interface) so it fits the report builders' rows.
type ReportItemRow = {
  _id: mongoose.Types.ObjectId;
  itemId?: string | null;
  category?: string | null;
  code: string;
  brand?: string | null;
  typeDesign?: string | null;
};

// A MongoDB sort: field -> 1 or -1.
type Sort = Record<string, 1 | -1>;

// What a request's query holds (strings, or lists when a key repeats).
type Query = Request['query'];

// Each item's balance and last transaction date over its entries matching `dateMatch` (a
// condition on `date`). Each entry's endingBalance is the running balance in ledger order
// (balance.service.js), so an item's balance on a day is the endingBalance of its last entry
// on or before it.
async function balancesBy(itemIds: mongoose.Types.ObjectId[], dateMatch: Record<string, Date>) {
  const balances = await Transaction.aggregate<{ _id: mongoose.Types.ObjectId; balance: number; lastTransactionDate: Date }>([
    { $match: { item: { $in: itemIds }, date: dateMatch } },
    // Ledger order (models/Transaction.js LEDGER_ORDER), per item.
    { $sort: { item: 1, isBalanceForwarded: -1, date: 1, _id: 1 } },
    { $group: { _id: '$item', balance: { $last: '$endingBalance' }, lastTransactionDate: { $max: '$date' } } },
  ]);
  return new Map(balances.map((b) => [String(b._id), b]));
}

// The Daily Report's orders (?sort=): '' (the default) is category, the rest by item ID or
// alphabetical. Each ends on _id so the order is always the same. Keep in step with frontend
// utils/sorts.ts DAILY_REPORT_SORTS.
export const DAILY_SORTS: Record<string, { label: string; sort: Sort }> = {
  '': { label: 'Category (A–Z)', sort: { category: 1, code: 1, brand: 1, typeDesign: 1, _id: 1 } },
  'item-id': { label: 'Item ID', sort: { itemId: 1, _id: 1 } },
  description: { label: 'Item description (A–Z)', sort: { code: 1, brand: 1, typeDesign: 1, _id: 1 } },
  brand: { label: 'Brand name (A–Z)', sort: { brand: 1, code: 1, typeDesign: 1, _id: 1 } },
};

function dailySort(query: Query) {
  // 'category' was its own value before it became the default; old links still work.
  const value = query.sort === 'category' ? '' : String(query.sort ?? '');
  if (!DAILY_SORTS[value]) throw new HttpError(400, 'Sort must be item-id, description or brand');
  return DAILY_SORTS[value];
}

// The item filter of the Daily Report and All Warehouses Balance: ?search=&category=&brand=&stock= (category and brand repeatable).
// stock is checked against the report's ending balance, not the item's balance today.
// searchFields: the item fields ?search= looks in.
// label: the filters as text for the export ("Category: TUBES, Brand: IZUMI"), '' when none are set.
function reportFilter(query: Query, searchFields: string[]) {
  const { category, brand } = query;
  const conditions = itemConditions({ category, brand });
  const search = allWordsFilter(query.search, searchFields);
  if (search) conditions.push(search);
  const stock = stockCheck(query.stock);
  const categories = listParam(category);
  const brands = listParam(brand).map((value) => (value === NO_BRAND ? 'No brand' : value));
  const label = [
    search && `Search: "${searchWords(query.search).join(' ')}"`,
    stock && `Stock: ${stock.label}`,
    categories.length && `Category: ${categories.join(', ')}`,
    brands.length && `Brand: ${brands.join(', ')}`,
  ]
    .filter(Boolean)
    .join(', ');
  return { conditions, stock, label };
}

const dailyFilter = (query: Query) => reportFilter(query, ['itemId', 'code', 'brand', 'typeDesign']);

// Every active item in the cost center that matches `filter`, with its ending balance at the end of `to` and the date of
// its last transaction up to then. For a range (from < to) also its beginning balance: the stock
// on hand when `from` starts, i.e. at the end of the day before. Items with no entries show 0.
// sort: from DAILY_SORTS. Alphabetical orders are "natural": "2" before "10", case ignored.
async function dailyRows(costCenter: CostCenter | undefined, from: Date, to: Date, sort: Sort, filter: ReturnType<typeof dailyFilter>) {
  const items = await Item.find({ $and: [{ costCenter, ...ACTIVE }, ...filter.conditions] })
    .sort(sort)
    .collation({ locale: 'en', numericOrdering: true })
    .select('itemId category code brand typeDesign')
    .lean<ReportItemRow[]>();
  const itemIds = items.map((item) => item._id);
  const isRange = from < to;
  const [ending, beginning] = await Promise.all([
    balancesBy(itemIds, { $lte: to }),
    isRange ? balancesBy(itemIds, { $lt: from }) : null,
  ]);

  const rows = items.map((item) => {
    const end = ending.get(String(item._id));
    const row: ReportItemRow & { endingBalance: number; lastTransactionDate: Date | null; beginningBalance?: number } = {
      ...item,
      endingBalance: end?.balance ?? 0,
      lastTransactionDate: end?.lastTransactionDate ?? null,
    };
    // isRange: beginning was fetched.
    if (isRange) row.beginningBalance = beginning!.get(String(item._id))?.balance ?? 0;
    return row;
  });
  const { stock } = filter;
  return stock ? rows.filter((row) => stock.matches(row.endingBalance)) : rows;
}

// ?date=YYYY-MM-DD (one day) or ?from=&to= (a range) for the Daily Report.
const dailyPeriod = (query: Query) => reportPeriod({ from: query.from || query.date, to: query.to || query.date });

const dayText = (date: Date) => date.toISOString().slice(0, 10);

// ?hide=category,brand — the report columns hidden on the page, so the export leaves them out too.
// Keys not in `columns`, and the columns that are always shown, are ignored.
function hiddenColumns(query: Query, columns: string[]) {
  return String(query.hide ?? '')
    .split(',')
    .map((key) => key.trim())
    .filter((key, index, keys) => columns.includes(key) && !LOCKED_REPORT_COLUMNS.includes(key) && keys.indexOf(key) === index);
}

// GET /api/reports/daily?date=YYYY-MM-DD or ?from=&to=, &sort=, &search=&category=&brand=&stock= —
// the Daily Report. All matching rows are returned (≈1,800 without a filter), so the page can print the whole report; it pages them on screen.
export async function dailyReport(req: Request, res: Response) {
  const { from, to } = dailyPeriod(req.query);
  const { sort } = dailySort(req.query);
  const rows = await dailyRows(req.costCenter, from, to, sort, dailyFilter(req.query));

  res.json({
    from,
    to,
    asOf: to,
    generatedAt: new Date(),
    preparedBy: req.user!.name,
    rows,
    negativeCount: rows.filter((row) => row.endingBalance < 0).length,
  });
}

// GET /api/reports/daily/export?date= or ?from=&to=, &sort=, &hide= and the filters — the same report as an .xlsx,
// with the page's columns in the page's order, less the hidden ones.
export async function exportDailyReport(req: Request, res: Response) {
  const { from, to } = dailyPeriod(req.query);
  const { sort, label } = dailySort(req.query);
  const filter = dailyFilter(req.query);
  const rows = await dailyRows(req.costCenter, from, to, sort, filter);
  const hidden = hiddenColumns(req.query, DAILY_REPORT_COLUMNS);
  const buffer = await buildSummaryReport(
    rows.map((row) => ({ ...row, balance: row.endingBalance })),
    to,
    {
      beginningOf: from < to ? from : null,
      title: 'Daily Report',
      costCenterName: costCenterLabel(req.costCenter!),
      preparedBy: req.user!.name,
      sortLabel: label,
      filterLabel: filter.label,
      columns: DAILY_REPORT_COLUMNS.filter((key) => !hidden.includes(key)),
    },
  );
  const period = from < to ? `${dayText(from)}_to_${dayText(to)}` : dayText(to);
  const details: Record<string, unknown> = { date: dayText(to), count: rows.length };
  if (filter.label) details.filtered = true;
  if (req.query.sort) details.sort = String(req.query.sort);
  if (from < to) details.from = dayText(from);
  if (hidden.length) details.hide = hidden;
  await record(req, { action: 'report.export', details });
  res
    .attachment(`EBR_Daily_Report_${costCenterFileName(req.costCenter!)}_${period}.xlsx`)
    .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .send(Buffer.from(buffer));
}

// All Warehouses Balance: one product's balance in each warehouse that carries it.
interface WarehouseRow {
  code: string;
  category: string;
  brand: string;
  // Cost center → balance. A warehouse that doesn't carry the product has no entry (0 means no stock).
  balances: Record<string, number>;
  total: number;
}

// All Warehouses Balance orders (?sort=), like DAILY_SORTS. Keep in step with frontend utils/sorts.ts
// WAREHOUSE_REPORT_SORTS.
export const WAREHOUSE_SORTS: Record<string, { label: string; fields: ('category' | 'code' | 'brand')[] }> = {
  '': { label: 'Category (A–Z)', fields: ['category', 'code', 'brand'] },
  description: { label: 'Item description (A–Z)', fields: ['code', 'brand', 'category'] },
  brand: { label: 'Brand name (A–Z)', fields: ['brand', 'code', 'category'] },
};

function warehouseSort(query: Query) {
  const value = String(query.sort ?? '');
  if (!Object.hasOwn(WAREHOUSE_SORTS, value)) throw new HttpError(400, 'Sort must be description or brand');
  return WAREHOUSE_SORTS[value];
}

// "2" before "10", case ignored, as the Daily Report's collation sorts.
const naturalOrder = new Intl.Collator('en', { numeric: true });

// The active items of `costCenters` with their balances at the end of `date`, one row per product.
// Each warehouse's copy of a product is its own item with its own item ID, so products are matched
// by description, brand and category. Several copies in one warehouse are added up.
async function warehouseRows(
  costCenters: CostCenter[],
  date: Date,
  { fields }: (typeof WAREHOUSE_SORTS)[string],
  { conditions, stock }: ReturnType<typeof reportFilter>,
) {
  const items = await Item.find({ $and: [{ costCenter: { $in: costCenters }, ...ACTIVE }, ...conditions] })
    .select('costCenter category code brand')
    .lean<(ReportItemRow & { costCenter: CostCenter })[]>();
  const balances = await balancesBy(items.map((item) => item._id), { $lte: date });

  const products = new Map<string, WarehouseRow>();
  for (const { _id, costCenter, code, ...item } of items) {
    const category = item.category ?? '';
    const brand = item.brand ?? '';
    const key = JSON.stringify([code, brand, category]);
    let row = products.get(key);
    if (!row) products.set(key, (row = { code, category, brand, balances: {}, total: 0 }));
    const balance = balances.get(String(_id))?.balance ?? 0;
    row.balances[costCenter] = (row.balances[costCenter] ?? 0) + balance;
    row.total += balance;
  }

  const rows = [...products.values()].filter((row) => !stock || stock.matches(row.total));
  return rows.sort((a, b) => {
    for (const field of fields) {
      const order = naturalOrder.compare(a[field], b[field]);
      if (order) return order;
    }
    return 0;
  });
}

// What both All Warehouses Balance endpoints read. The warehouses are always the signed-in user's own
// (admins: every one); ?hide= can only take some of them away.
// allowed: every warehouse the user may open. warehouses: the ones not hidden, which the rows, totals
// and stock status are about. columns / hidden: the column keys shown and hidden.
async function warehouseBalances(req: Request) {
  const date = req.query.date ? parseDay(req.query.date, 'Report date') : today();
  const sort = warehouseSort(req.query);
  // No item ID search: an ID is one warehouse's copy, so the product's other balances would go missing.
  const filter = reportFilter(req.query, ['code', 'brand']);
  const own = userCostCenters(req.user);
  const allowed = COST_CENTERS.filter(({ value }) => own.includes(value));
  const isWarehouse = (key: string) => allowed.some(({ value }) => value === key);

  const allColumns = ['description', 'category', 'brand', ...allowed.map(({ value }) => value), 'total'];
  let hidden = hiddenColumns(req.query, allColumns);
  // At least one warehouse is always shown: hiding every one hides none (as readHiddenWarehouses in
  // frontend utils/reportColumns.ts).
  if (allowed.every(({ value }) => hidden.includes(value))) hidden = hidden.filter((key) => !isWarehouse(key));
  const warehouses = allowed.filter(({ value }) => !hidden.includes(value));
  return {
    date,
    sort,
    filter,
    allowed,
    warehouses,
    hidden: allColumns.filter((key) => hidden.includes(key)),
    columns: allColumns.filter((key) => !hidden.includes(key)),
    rows: await warehouseRows(warehouses.map(({ value }) => value), date, sort, filter),
  };
}

// GET /api/reports/warehouses?date=YYYY-MM-DD&sort=&search=&category=&brand=&stock=&hide= — All
// Warehouses Balance. stock is checked against the total. hide: column keys; a hidden warehouse is left
// out of the balances and total, but `warehouses` still lists it for the Columns menu.
export async function warehouseReport(req: Request, res: Response) {
  const { date, allowed, rows } = await warehouseBalances(req);
  res.json({ from: date, to: date, generatedAt: new Date(), preparedBy: req.user!.name, warehouses: allowed, rows });
}

// GET /api/reports/warehouses/export — the same report as an .xlsx.
export async function exportWarehouseReport(req: Request, res: Response) {
  const { date, sort, filter, warehouses, hidden, columns, rows } = await warehouseBalances(req);
  const buffer = await buildWarehouseReport(rows, warehouses, date, {
    costCenterName:
      warehouses.length === COST_CENTERS.length ? 'All warehouses' : warehouses.map(({ label }) => label).join(', '),
    preparedBy: req.user!.name,
    sortLabel: sort.label,
    filterLabel: filter.label,
    columns,
  });
  const details: Record<string, unknown> = { date: dayText(date), count: rows.length };
  if (filter.label) details.filtered = true;
  if (req.query.sort) details.sort = String(req.query.sort);
  if (hidden.length) details.hide = hidden;
  await record(req, { action: 'report.warehouses_export', details });
  res
    .attachment(`EBR_All_Warehouses_Balance_${dayText(date)}.xlsx`)
    .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .send(Buffer.from(buffer));
}

// The report period from ?from=&to= (YYYY-MM-DD). One of them alone is a single day; neither is today.
function reportPeriod(query: Query) {
  const from = query.from ? parseDay(query.from, 'Start date') : null;
  const to = query.to ? parseDay(query.to, 'End date') : null;
  const period = { from: from ?? to ?? today(), to: to ?? from ?? today() };
  if (period.from > period.to) throw new HttpError(400, 'Start date must be on or before end date');
  return period;
}

// The active items in the cost center with IN, OUT or physical count (ADJUST) entries from `from` to
// `to` (both days included): their IN and OUT totals and net count adjustment for the period and their
// ending balance at the end of `to`. Pending reservations and the opening balance forwarded entry are
// not movements, so they aren't counted.
async function transactionRows(costCenter: CostCenter | undefined, from: Date, to: Date) {
  const items = await Item.find({ costCenter, ...ACTIVE })
    .sort({ itemId: 1, _id: 1 })
    .select('itemId category code brand typeDesign')
    .lean<ReportItemRow[]>();
  const inPeriod = { $gte: ['$date', from] };
  const quantityIf = (condition: unknown) => ({ $sum: { $cond: [{ $and: [inPeriod, condition] }, '$quantity', 0] } });
  const totals = await Transaction.aggregate<{ _id: mongoose.Types.ObjectId; in: number; out: number; adjust: number; endingBalance: number }>([
    { $match: { item: { $in: items.map((item) => item._id) }, date: { $lte: to } } },
    // Ledger order (models/Transaction.js LEDGER_ORDER), per item, so $last is the balance at the end of `to`.
    { $sort: { item: 1, isBalanceForwarded: -1, date: 1, _id: 1 } },
    {
      $group: {
        _id: '$item',
        in: quantityIf({ $and: [{ $eq: ['$type', 'IN'] }, { $ne: ['$isBalanceForwarded', true] }] }),
        out: quantityIf({ $and: [{ $eq: ['$type', 'OUT'] }, { $ne: ['$isBalanceForwarded', true] }] }),
        adjust: { $sum: { $cond: [{ $and: [inPeriod, { $eq: ['$type', 'ADJUST'] }] }, { $ifNull: ['$adjustment', 0] }, 0] } },
        hasAdjust: { $max: { $and: [inPeriod, { $eq: ['$type', 'ADJUST'] }] } },
        endingBalance: { $last: '$endingBalance' },
      },
    },
    { $match: { $or: [{ in: { $gt: 0 } }, { out: { $gt: 0 } }, { hasAdjust: true }] } },
  ]);
  const byItem = new Map(totals.map((t) => [String(t._id), t]));

  const rows = items
    .filter((item) => byItem.has(String(item._id)))
    .map((item) => {
      // Filtered to items with totals just above.
      const t = byItem.get(String(item._id))!;
      return { ...item, in: t.in, out: t.out, adjust: t.adjust, endingBalance: t.endingBalance };
    });
  return {
    rows,
    totals: rows.reduce(
      (sum, row) => ({ in: sum.in + row.in, out: sum.out + row.out, adjust: sum.adjust + row.adjust }),
      { in: 0, out: 0, adjust: 0 },
    ),
  };
}

// GET /api/reports/transactions?from=YYYY-MM-DD&to=YYYY-MM-DD — the Transaction Report: what moved
// in the period, with a total. All rows are returned so the page can print the whole report.
export async function transactionReport(req: Request, res: Response) {
  const { from, to } = reportPeriod(req.query);
  const { rows, totals } = await transactionRows(req.costCenter, from, to);
  res.json({ from, to, generatedAt: new Date(), preparedBy: req.user!.name, rows, totals });
}

// GET /api/reports/transactions/export?from=&to=, &hide= — the same report as an .xlsx, with the
// page's columns in the page's order, less the hidden ones.
export async function exportTransactionReport(req: Request, res: Response) {
  const { from, to } = reportPeriod(req.query);
  const { rows, totals } = await transactionRows(req.costCenter, from, to);
  const hidden = hiddenColumns(req.query, TRANSACTION_REPORT_COLUMNS);
  // Like the page: Count adjustment only when an item has one.
  const hasAdjust = rows.some((row) => row.adjust);
  const buffer = await buildTransactionReport(rows, totals, from, to, {
    costCenterName: costCenterLabel(req.costCenter!),
    preparedBy: req.user!.name,
    columns: TRANSACTION_REPORT_COLUMNS.filter((key) => !hidden.includes(key) && (key !== 'adjust' || hasAdjust)),
  });
  const fromDay = from.toISOString().slice(0, 10);
  const toDay = to.toISOString().slice(0, 10);
  const period = fromDay === toDay ? fromDay : `${fromDay}_to_${toDay}`;
  const details: Record<string, unknown> = { from: fromDay, to: toDay, count: rows.length };
  if (hidden.length) details.hide = hidden;
  await record(req, { action: 'report.transactions_export', details });
  res
    .attachment(`EBR_Transaction_Report_${costCenterFileName(req.costCenter!)}_${period}.xlsx`)
    .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .send(Buffer.from(buffer));
}

// One item of the cost center (archived too, so old stock can still be reconciled) and its ledger,
// oldest first, with who recorded each entry. ?from=&to= (YYYY-MM-DD, both optional) limit the entries.
async function reconcileRows(costCenter: CostCenter | undefined, itemParam: string, query: Query) {
  const id = parseObjectId(itemParam, 'Item');
  const match = entryMatch({ from: query.from, to: query.to });
  const item = await Item.findOne({ _id: id, costCenter })
    .select('itemId category code brand typeDesign balance archivedAt')
    .lean<ReportItemRow & { balance: number; archivedAt?: Date | null }>();
  if (!item) throw new HttpError(404, 'Item not found');
  const transactions = await Transaction.find({ item: id, ...match })
    .sort(LEDGER_ORDER)
    .select('date type quantity countedQuantity adjustment customerName neededBy notes endingBalance isBalanceForwarded createdBy createdAt')
    .populate<{ createdBy: { userId: string; name: string } | null }>('createdBy', 'userId name')
    .lean();
  const dates = (match as { date?: { $gte?: Date; $lte?: Date } } | undefined)?.date;
  return { item, transactions, from: dates?.$gte ?? null, to: dates?.$lte ?? null };
}

// GET /api/reports/reconcile/:itemId?from=&to= — the Reconcile page: one item's transactions.
export async function reconcileReport(req: Request, res: Response) {
  const { item, transactions, from, to } = await reconcileRows(req.costCenter, req.params.itemId as string, req.query);
  res.json({ item, transactions, from, to, generatedAt: new Date(), preparedBy: req.user!.name });
}

// GET /api/reports/reconcile/:itemId/export?from=&to= — the same transactions as an .xlsx.
export async function exportReconcileReport(req: Request, res: Response) {
  const { item, transactions, from, to } = await reconcileRows(req.costCenter, req.params.itemId as string, req.query);
  const buffer = await buildReconcileReport(item, transactions as Parameters<typeof buildReconcileReport>[1], {
    from,
    to,
    costCenterName: costCenterLabel(req.costCenter!),
    preparedBy: req.user!.name,
  });
  const fromDay = from && dayText(from);
  const toDay = to && dayText(to);
  const period = fromDay || toDay ? `${fromDay ?? 'start'}_to_${toDay ?? 'latest'}` : 'all';
  const details: Record<string, unknown> = { itemId: item.itemId, code: item.code, count: transactions.length };
  if (fromDay) details.from = fromDay;
  if (toDay) details.to = toDay;
  await record(req, { action: 'report.reconcile_export', details });
  res
    .attachment(`EBR_Reconcile_${costCenterFileName(req.costCenter!)}_${item.itemId}_${period}.xlsx`)
    .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .send(Buffer.from(buffer));
}

// The active items in the cost center with entries from `from` to `to` (both days included): those
// entries in ledger order, and each item's balance when `from` starts (the end of the day before).
// Items with no entries in the period are left out.
async function stockcardRows(costCenter: CostCenter | undefined, from: Date, to: Date) {
  const allItems = await Item.find({ costCenter, ...ACTIVE })
    .sort({ itemId: 1, _id: 1 })
    .select('itemId category code brand typeDesign')
    .lean<ReportItemRow[]>();
  const withEntries = new Set(
    (await Transaction.distinct('item', { item: { $in: allItems.map((item) => item._id) }, date: { $gte: from, $lte: to } })).map(String),
  );
  const items = allItems.filter((item) => withEntries.has(String(item._id)));
  const itemIds = items.map((item) => item._id);
  const [beginning, transactions] = await Promise.all([
    balancesBy(itemIds, { $lt: from }),
    Transaction.find({ item: { $in: itemIds }, date: { $gte: from, $lte: to } })
      .sort({ item: 1, ...LEDGER_ORDER })
      .select('item date type quantity countedQuantity customerName endingBalance isBalanceForwarded')
      .lean(),
  ]);
  type StockcardEntry = Parameters<typeof buildStockcard>[1] extends Map<string, (infer E)[]> ? E : never;
  const transactionsByItem = new Map<string, StockcardEntry[]>();
  for (const t of transactions) {
    const key = String(t.item);
    if (!transactionsByItem.has(key)) transactionsByItem.set(key, []);
    transactionsByItem.get(key)!.push(t as StockcardEntry);
  }
  const beginningByItem = new Map([...beginning].map(([key, b]) => [key, b.balance]));
  return { items, transactionsByItem, beginningByItem, count: transactions.length };
}

// GET /api/reports/stockcard/export?from=&to= — every item's stockcard for the period as an .xlsx.
export async function exportStockcard(req: Request, res: Response) {
  const { from, to } = reportPeriod(req.query);
  const { items, transactionsByItem, beginningByItem, count } = await stockcardRows(req.costCenter, from, to);
  const buffer = await buildStockcard(items, transactionsByItem, beginningByItem, from, to, {
    costCenterName: costCenterLabel(req.costCenter!),
    preparedBy: req.user!.name,
  });
  const fromDay = dayText(from);
  const toDay = dayText(to);
  const period = fromDay === toDay ? fromDay : `${fromDay}_to_${toDay}`;
  await record(req, {
    action: 'report.stockcard_export',
    details: { from: fromDay, to: toDay, count: items.length, transactions: count },
  });
  res
    .attachment(`EBR_Stockcard_${costCenterFileName(req.costCenter!)}_${period}.xlsx`)
    .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .send(Buffer.from(buffer));
}


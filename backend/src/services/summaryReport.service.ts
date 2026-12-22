import ExcelJS from 'exceljs';
import Item from '../models/Item';
import HttpError from '../utils/httpError';
import { today } from '../utils/parse';

const { DEFAULT_CATEGORIES } = Item;

// A row read from an imported file. date: that row's ending-balance day, or null.
export interface ImportedRow {
  row: number;
  code: string;
  brand: string;
  typeDesign: string;
  category: string;
  balance: number;
  date: Date | null;
}

// A row that can't be imported, and why.
export interface InvalidRow {
  row: number;
  code: string;
  brand: string;
  typeDesign: string;
  reason: string;
}

// One column of a report table. header: its title; the rest is ExcelJS's column (key, width, style).
interface ReportColumn extends Partial<ExcelJS.Column> {
  header: string;
  key: string;
}

// The title block above a report table (see addReportTable).
interface ReportHeader {
  title?: string;
  subtitle: string;
  costCenterName?: string;
  dateLabel: string;
  dateText: string;
  generatedAt: Date;
  preparedBy?: string;
}

// Who the report is for; the controllers pass these to every report.
interface ReportFor {
  costCenterName?: string;
  preparedBy?: string;
}

// An item row of the Summary Report / Daily Report and of the Transaction Report and Item List.
interface ReportItem {
  _id?: unknown;
  itemId?: string | null;
  category?: string | null;
  code: string;
  brand?: string | null;
  typeDesign?: string | null;
  balance?: number;
  beginningBalance?: number;
  lastTransactionDate?: Date | null;
  [field: string]: unknown;
}

// A ledger entry in the Reconcile and Stockcard sheets.
interface ReportEntry {
  date: Date;
  type: string;
  quantity: number;
  countedQuantity?: number | null;
  adjustment?: number | null;
  isBalanceForwarded?: boolean;
  customerName?: string;
  notes?: string;
  endingBalance: number;
  createdBy?: { name?: string } | null;
}

const SHEET_NAME = 'Summary Report';
// How the first line of every export starts; the importer recognizes exports by it.
const REPORT_EYEBROW = 'EBR Inventory System';
// How far down the importer looks for the column headers.
const HEADER_SEARCH_ROWS = 20;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

// TYPE / DESIGN → category, for files that have no CATEGORY column.
const CATEGORY_BY_TYPE: Record<string, string> = {
  TIRE: 'TIRES',
  TUBE: 'TUBES',
  FLAP: 'FLAPS',
  BATTERY: 'BATTERIES',
  OIL: 'OIL',
  GULF: 'OIL',
  CHEMICAL: 'CHEMICAL',
  'BRAKE FLUID': 'FLUID',
  COOLANT: 'FLUID',
  GAS: 'GASES',
};

// BOSCH rows are mostly parts (filters, brake pads, spark plugs, wipers) plus some batteries ("... BATT BOSCH").
// Anything that isn't a current category falls back to OTHERS, so a renamed category can't break an import.
export function categoryFor(code: string, typeDesign: string): string {
  const category: string | undefined =
    typeDesign === 'BOSCH' ? (/\bBATT/.test(code) ? 'BATTERIES' : 'PARTS & ACCESSORIES') : CATEGORY_BY_TYPE[typeDesign];
  return DEFAULT_CATEGORIES.includes(category as string) ? (category as string) : 'OTHERS';
}

// The value Excel shows, whatever the cell holds (formula, rich text, hyperlink, ...).
export function cellValue(cell: Pick<ExcelJS.Cell, 'value'>): unknown {
  const value = cell.value as unknown;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    if ('result' in value) return value.result ?? null;
    if ('richText' in value) return (value.richText as { text: string }[]).map((part) => part.text).join('');
    if ('text' in value) return value.text;
    if ('error' in value) return null;
  }
  return value ?? null;
}

const cellText = (cell: ExcelJS.Cell) => {
  const value = cellValue(cell);
  return value instanceof Date ? '' : String(value ?? '');
};

// "October 26, 2026" → Date at UTC midnight, or null (also for a day that doesn't exist, such as
// February 30).
export function parseLongDate(text: string): Date | null {
  const match = /([a-z]+)\s+(\d{1,2}),?\s+(\d{4})/i.exec(text);
  const month = match ? MONTHS.indexOf(match[1].toLowerCase()) : -1;
  // month is only 0 or more when match is set.
  return month < 0 ? null : utcDay(+match![3], month, +match![2]);
}

// Headers of the per-row date of the ending balance. Matched exactly, so an export's
// LAST TRANSACTION DATE isn't taken for it.
const DATE_HEADERS = ['DATE', 'BALANCE DATE', 'AS OF'];
// Excel's day 0 for serial dates (1900 date system, with its leap-year bug already absorbed).
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
const DAY_MS = 24 * 60 * 60 * 1000;

const utcDay = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day ? date : null;
};

// A DATE cell → that calendar day at UTC midnight, or null when it isn't a date. Accepts real Excel
// dates (ExcelJS reads them as UTC), Excel serial numbers, and text: MM/DD/YYYY, YYYY-MM-DD or
// "October 26, 2026".
export function parseRowDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : utcDay(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate());
  }
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value <= 0) return null;
    const date = new Date(EXCEL_EPOCH + value * DAY_MS);
    return utcDay(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  }
  const text = String(value ?? '').trim();
  let match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (match) return utcDay(+match[3], +match[1] - 1, +match[2]);
  match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (match) return utcDay(+match[1], +match[2] - 1, +match[3]);
  return parseLongDate(text);
}

// Reads the "Summary Report" sheet: ITEM DESCRIPTION (or ITEM CODE, in older files), BRAND NAME and
// "ENDING BALANCE AS OF <date>". Optional: DATE (the day of that row's ending balance; blank uses the
// "as of" date), TYPE / DESIGN and CATEGORY. Columns are found by their header, so files exported
// from the Items page can be imported again. The app's other exports have no TYPE / DESIGN, which is part
// of what identifies an item, so they are refused: their items would be added a second time.
// Returns the valid rows (each with `date`, or null when it has none), the rows that can't be
// imported, and the "as of" date.
export async function readSummaryReport(
  buffer: ArrayBuffer | Buffer,
  // The categories a CATEGORY cell may name (the defaults and the ones items already have); any other
  // value is worked out from TYPE / DESIGN instead, so a typo in a sheet doesn't add a new category.
  knownCategories: readonly string[] = DEFAULT_CATEGORIES,
): Promise<{ rows: ImportedRow[]; invalid: InvalidRow[]; asOf: Date | null }> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as ArrayBuffer);
  } catch {
    throw new HttpError(400, 'This file could not be read. Choose an Excel file (.xlsx or .xlsm).');
  }

  const sheet =
    workbook.worksheets.find((ws) => ws.name.trim().toLowerCase() === SHEET_NAME.toLowerCase()) ??
    workbook.worksheets[0];
  if (!sheet) throw new HttpError(400, 'This file has no sheets.');

  // Exports start with a title block (report name, dates, prepared by), so the column headers
  // are on the first row that has ITEM DESCRIPTION (or ITEM CODE), not always row 1.
  const isCodeHeader = (cell: ExcelJS.Cell) => ['ITEM DESCRIPTION', 'ITEM CODE'].includes(Item.normalize(cellText(cell)));
  let headerRow = 1;
  for (let r = 1; r <= Math.min(sheet.rowCount, HEADER_SEARCH_ROWS); r++) {
    let found = false;
    sheet.getRow(r).eachCell((cell) => {
      if (isCodeHeader(cell)) found = true;
    });
    if (found) {
      headerRow = r;
      break;
    }
  }

  // Column numbers, by what they hold. asOf: the date in the ENDING BALANCE header.
  const columns: {
    itemId?: number;
    code?: number;
    brand?: number;
    typeDesign?: number;
    category?: number;
    date?: number;
    balance?: number;
    asOf?: Date | null;
  } = {};
  sheet.getRow(headerRow).eachCell((cell, col) => {
    const header = Item.normalize(cellText(cell));
    if (header === 'ITEM DESCRIPTION' || header === 'ITEM CODE') columns.code = col;
    else if (header === 'ITEM ID') columns.itemId = col;
    else if (header === 'BRAND NAME') columns.brand = col;
    else if (header === 'TYPE / DESIGN' || header === 'TYPE/DESIGN') columns.typeDesign = col;
    else if (header === 'CATEGORY') columns.category = col;
    else if (DATE_HEADERS.includes(header)) columns.date = col;
    else if (header.startsWith('ENDING BALANCE')) {
      columns.balance = col;
      columns.asOf = parseLongDate(header);
    }
  });
  const missing = [
    ['code', 'ITEM DESCRIPTION'],
    ['brand', 'BRAND NAME'],
    ['balance', 'ENDING BALANCE'],
  ].filter(([key]) => !columns[key as 'code' | 'brand' | 'balance']);
  if (missing.length) {
    throw new HttpError(
      400,
      `The "${sheet.name}" sheet doesn't follow the Summary Report format. Missing column: ${missing.map(([, label]) => label).join(', ')}.`,
    );
  }

  // An export starts with the title block (see addReportTable), or has item IDs if that was deleted.
  const isExport =
    (headerRow > 1 && cellText(sheet.getRow(1).getCell(1)).trim().startsWith(REPORT_EYEBROW)) || columns.itemId;
  if (isExport && !columns.typeDesign) {
    throw new HttpError(
      400,
      "This exported report has no TYPE / DESIGN column, so its items can't be matched with the ones you already have. Use Export on the Items page instead.",
    );
  }

  const rows: ImportedRow[] = [];
  const invalid: InvalidRow[] = [];
  const latestDay = today();
  for (let r = headerRow + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    // code, brand and balance are set: missing ones were refused above.
    const code = Item.normalize(cellText(row.getCell(columns.code!)));
    const brand = Item.normalizeBrand(cellText(row.getCell(columns.brand!)));
    const typeDesign = columns.typeDesign ? Item.normalize(cellText(row.getCell(columns.typeDesign))) : '';
    const rawBalance = cellValue(row.getCell(columns.balance!));
    const rawDate = columns.date ? cellValue(row.getCell(columns.date)) : null;
    const hasDate = rawDate != null && String(rawDate).trim() !== '';
    if (!code && !brand && !typeDesign && rawBalance == null && !hasDate) continue; // empty row

    const entry = { row: r, code, brand, typeDesign };
    if (!code) {
      invalid.push({ ...entry, reason: 'No item description' });
      continue;
    }

    const balance = rawBalance == null || rawBalance === '' ? 0 : Number(rawBalance);
    // Negative balances are kept: the item starts with more out than on hand, as in the sheet.
    if (!Number.isInteger(balance)) {
      invalid.push({ ...entry, reason: `Ending balance "${rawBalance}" is not a whole number` });
      continue;
    }

    const date = hasDate ? parseRowDate(rawDate) : null;
    if (hasDate && !date) {
      invalid.push({ ...entry, reason: `Date "${String(rawDate).trim()}" is not a valid date` });
      continue;
    }
    if (date && date > latestDay) {
      invalid.push({ ...entry, reason: `Date ${longDate(date)} is in the future` });
      continue;
    }

    const givenCategory = columns.category && Item.normalize(cellText(row.getCell(columns.category)));
    const category = knownCategories.includes(givenCategory as string) ? (givenCategory as string) : categoryFor(code, typeDesign);
    rows.push({ ...entry, category, balance, date });
  }

  return { rows, invalid, asOf: columns.asOf ?? null };
}

const longDate = (date: Date) =>
  date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

// "11/06/2026, 3:45 PM" in the server's time zone, like the Generated line on the report pages.
const dateTime = (date: Date) =>
  date.toLocaleString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' });

// The period as the report pages show it: one day, or "<from> – <to>".
const periodText = (from: Date, to: Date) => (from.getTime() === to.getTime() ? longDate(to) : `${longDate(from)} – ${longDate(to)}`);

const MUTED = { argb: 'FF6B7280' };

// Writes the report's title block above the table, like the report page header (without the logo):
//   EBR Inventory System · <cost center>
//   <Title>
//   As of <date> | For <period>
//
//   Report date | Period   <value>
//   Generated              <value>
//   Prepared by            <value>
//
// then the column headers. `header.columns` are the table's columns; returns the header row.
function addReportTable(sheet: ExcelJS.Worksheet, columns: ReportColumn[], header: ReportHeader) {
  const { title, subtitle, costCenterName, dateLabel, dateText, generatedAt, preparedBy } = header;
  sheet.columns = columns.map(({ header: _label, ...column }) => column);
  const lastCol = columns.length;
  const fullWidth = (row: ExcelJS.Row) => sheet.mergeCells(row.number, 1, row.number, lastCol);

  const eyebrow = sheet.addRow([`${REPORT_EYEBROW} · ${costCenterName}`]);
  eyebrow.font = { size: 10, color: MUTED };
  fullWidth(eyebrow);
  const titleRow = sheet.addRow([title]);
  titleRow.font = { bold: true, size: 16 };
  titleRow.height = 24;
  fullWidth(titleRow);
  const subtitleRow = sheet.addRow([subtitle]);
  subtitleRow.font = { size: 11, color: MUTED };
  fullWidth(subtitleRow);
  sheet.addRow([]);

  for (const [label, value] of [
    [dateLabel, dateText],
    ['Generated', dateTime(generatedAt)],
    ['Prepared by', preparedBy || '—'],
  ]) {
    const row = sheet.addRow([label, value]);
    row.getCell(1).font = { bold: true, size: 10, color: MUTED };
    row.getCell(2).alignment = { horizontal: 'left' };
    sheet.mergeCells(row.number, 2, row.number, Math.max(2, Math.min(lastCol, 4)));
  }
  sheet.addRow([]);

  const headerRow = sheet.addRow(columns.map((column) => column.header));
  headerRow.font = { bold: true };
  headerRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
    cell.border = { bottom: { style: 'thin' } };
  });
  sheet.views = [{ state: 'frozen', ySplit: headerRow.number }];
  sheet.pageSetup.printTitlesRow = `${headerRow.number}:${headerRow.number}`;
  return headerRow;
}

// The columns of the Daily Report and Transaction Report pages, in their order. The keys are the
// ones ?hide= uses (see the frontend's utils/reportColumns.ts); the exports follow the page.
export const DAILY_REPORT_COLUMNS = [
  'itemId',
  'description',
  'brand',
  'category',
  'beginningBalance',
  'netChange',
  'endingBalance',
  'lastTransactionDate',
];
export const TRANSACTION_REPORT_COLUMNS = ['itemId', 'description', 'brand', 'category', 'in', 'out', 'adjust', 'endingBalance'];
// Columns that can't be hidden.
export const LOCKED_REPORT_COLUMNS = ['description', 'endingBalance'];

// The given columns (keys above) that `available` has, in the given order.
const pickColumns = (keys: string[], available: Record<string, ReportColumn | undefined>) =>
  keys.map((key) => available[key]).filter((column): column is ReportColumn => Boolean(column));

// Builds an .xlsx in the Summary Report layout, with the item ID and category in front, under the
// report's title block (report.title, costCenterName, preparedBy; see addReportTable).
// With beginningOf (a Daily Report for a range), each item's beginningBalance and the net change
// come before the ending balance; the importer ignores those columns and the title block.
// sortLabel, when given, names the rows' order in the subtitle (e.g. "Brand name (A–Z)").
// filterLabel, when given, says what the rows were filtered by, so a partial report shows it is one.
// columns (DAILY_REPORT_COLUMNS keys), when given, are the columns and their order, as on the
// Daily Report page; without them it's the Summary Report layout the importer reads.
export async function buildSummaryReport(
  items: ReportItem[],
  asOf: Date,
  {
    beginningOf = null,
    title,
    costCenterName,
    preparedBy,
    sortLabel,
    filterLabel,
    columns,
  }: ReportFor & { beginningOf?: Date | null; title?: string; sortLabel?: string; filterLabel?: string; columns?: string[] } = {},
) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(SHEET_NAME);
  const isRange = beginningOf && beginningOf.getTime() !== asOf.getTime();
  const available: Record<string, ReportColumn | undefined> = {
    itemId: { header: 'ITEM ID', key: 'itemId', width: 12 },
    category: { header: 'CATEGORY', key: 'category', width: 22 },
    description: { header: 'ITEM DESCRIPTION', key: 'code', width: 48 },
    brand: { header: 'BRAND NAME', key: 'brand', width: 22 },
    typeDesign: { header: 'TYPE / DESIGN', key: 'typeDesign', width: 16 },
    beginningBalance: beginningOf
      ? { header: `BEGINNING BALANCE ON ${longDate(beginningOf)}`, key: 'beginningBalance', width: 24 }
      : undefined,
    netChange: beginningOf ? { header: 'NET CHANGE', key: 'netChange', width: 14 } : undefined,
    endingBalance: { header: `ENDING BALANCE `, key: 'balance', width: 22 },
    lastTransactionDate: { header: 'LAST TRANSACTION DATE', key: 'lastTransactionDate', width: 22, style: { numFmt: 'mm/dd/yyyy' } },
  };
  const summaryLayout = ['itemId', 'category', 'description', 'brand', 'typeDesign', 'beginningBalance', 'netChange', 'endingBalance', 'lastTransactionDate'];
  addReportTable(
    sheet,
    pickColumns(columns ?? summaryLayout, available),
    {
      title,
      // isRange: beginningOf is set.
      subtitle: [
        isRange ? `For ${periodText(beginningOf!, asOf)}` : `As of ${longDate(asOf)}`,
        sortLabel && `sorted by ${sortLabel}`,
        filterLabel && `filtered by ${filterLabel}`,
      ]
        .filter(Boolean)
        .join(' · '),
      costCenterName,
      dateLabel: isRange ? 'Period' : 'Report date',
      dateText: isRange ? periodText(beginningOf!, asOf) : longDate(asOf),
      generatedAt: new Date(),
      preparedBy,
    },
  );
  sheet.addRows(
    items.map((item) => ({
      ...item,
      ...(beginningOf && { netChange: item.balance! - (item.beginningBalance ?? 0) }),
      // ExcelJS writes Dates in UTC, which is how calendar days are stored.
      lastTransactionDate: item.lastTransactionDate ?? null,
    })),
  );
  return workbook.xlsx.writeBuffer();
}

// Builds the Transaction Report .xlsx: each item's IN and OUT for the period, its ending
// balance at the end of `to`, and a TOTAL row, under the report's title block.
// columns (TRANSACTION_REPORT_COLUMNS keys) are the columns and their order, as on the page.
export async function buildTransactionReport(
  rows: ReportItem[],
  totals: { in: number; out: number; adjust: number },
  from: Date,
  to: Date,
  { costCenterName, preparedBy, columns = TRANSACTION_REPORT_COLUMNS }: ReportFor & { columns?: string[] } = {},
) {
  const period = from.getTime() === to.getTime() ? longDate(to) : `${longDate(from)} TO ${longDate(to)}`;
  const isSingleDay = from.getTime() === to.getTime();
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Transaction Report');
  addReportTable(
    sheet,
    pickColumns(columns, {
      itemId: { header: 'ITEM ID', key: 'itemId', width: 12 },
      category: { header: 'CATEGORY', key: 'category', width: 22 },
      description: { header: 'ITEM DESCRIPTION', key: 'code', width: 48 },
      brand: { header: 'BRAND NAME', key: 'brand', width: 22 },
      in: { header: `IN (${period})`, key: 'in', width: 18 },
      out: { header: `OUT (${period})`, key: 'out', width: 18 },
      adjust: { header: 'COUNT ADJUSTMENT', key: 'adjust', width: 18 },
      endingBalance: { header: `ENDING BALANCE AS OF ${longDate(to)}`, key: 'endingBalance', width: 22 },
    }),
    {
      title: 'Transaction Report',
      subtitle: `For ${periodText(from, to)}`,
      costCenterName,
      dateLabel: isSingleDay ? 'Report date' : 'Period',
      dateText: periodText(from, to),
      generatedAt: new Date(),
      preparedBy,
    },
  );
  sheet.addRows(rows);
  const total = sheet.addRow({ code: 'TOTAL', in: totals.in, out: totals.out, adjust: totals.adjust });
  total.font = { bold: true };
  return workbook.xlsx.writeBuffer();
}

// Builds the All Warehouses Balance .xlsx: one row per product with its balance at the end of `date`
// in each of `warehouses` (blank where it isn't carried) and the total. columns: the keys of the columns
// to include, in order (warehouses by their value); every column when left out.
export async function buildWarehouseReport(
  rows: { code: string; category: string; brand: string; balances: Record<string, number>; total: number }[],
  warehouses: { value: string; label: string }[],
  date: Date,
  {
    costCenterName,
    preparedBy,
    sortLabel,
    filterLabel,
    columns = ['description', 'category', 'brand', ...warehouses.map(({ value }) => value), 'total'],
  }: ReportFor & { sortLabel?: string; filterLabel?: string; columns?: string[] } = {},
) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('All Warehouses Balance');
  addReportTable(
    sheet,
    pickColumns(columns, {
      description: { header: 'ITEM DESCRIPTION', key: 'code', width: 48 },
      category: { header: 'CATEGORY', key: 'category', width: 22 },
      brand: { header: 'BRAND NAME', key: 'brand', width: 22 },
      ...Object.fromEntries(warehouses.map(({ value, label }) => [value, { header: label.toUpperCase(), key: value, width: 20 }])),
      total: { header: 'TOTAL', key: 'total', width: 14 },
    }),
    {
      title: 'All Warehouses Balance',
      subtitle: [`As of ${longDate(date)}`, sortLabel && `sorted by ${sortLabel}`, filterLabel && `filtered by ${filterLabel}`]
        .filter(Boolean)
        .join(' · '),
      costCenterName,
      dateLabel: 'Report date',
      dateText: longDate(date),
      generatedAt: new Date(),
      preparedBy,
    },
  );
  sheet.addRows(rows.map(({ balances, ...row }) => ({ ...row, ...balances })));
  return workbook.xlsx.writeBuffer();
}

// Builds the Item List .xlsx: each item's ID, category, brand and description (no stock), in the
// order given, under the report's title block. sortLabel names that order (e.g. "Brand name (A–Z)").
export async function buildItemList(
  items: ReportItem[],
  { costCenterName, preparedBy, isFiltered = false, sortLabel = 'Item ID' }: ReportFor & { isFiltered?: boolean; sortLabel?: string } = {},
) {
  const asOf = new Date();
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Item List');
  addReportTable(
    sheet,
    [
      { header: 'ITEM ID', key: 'itemId', width: 12 },
      { header: 'CATEGORY', key: 'category', width: 22 },
      { header: 'BRAND NAME', key: 'brand', width: 22 },
      { header: 'ITEM DESCRIPTION', key: 'code', width: 48 },
    ],
    {
      title: 'Item List',
      subtitle: `${items.length.toLocaleString('en-US')} item${items.length === 1 ? '' : 's'}${isFiltered ? ' · filtered' : ''} · sorted by ${sortLabel}`,
      costCenterName,
      dateLabel: 'Report date',
      dateText: longDate(asOf),
      generatedAt: asOf,
      preparedBy,
    },
  );
  sheet.addRows(items);
  return workbook.xlsx.writeBuffer();
}

// A ledger entry's TYPE cell in the Reconcile and Stockcard sheets.
function entryTypeText(t: ReportEntry) {
  if (t.isBalanceForwarded) return `BALANCE FORWARDED (${t.type})`;
  if (t.type === 'ADJUST') return `PHYSICAL COUNT (${t.countedQuantity ?? 0})`;
  return t.type;
}

// The number under the entry's type column: its quantity, or for a physical count the signed
// change it made to the balance.
const entryAmount = (t: ReportEntry) => (t.type === 'ADJUST' ? (t.adjustment ?? 0) : t.quantity);

// Builds the Reconcile .xlsx: one item's transactions in ledger order (oldest first), each with its
// quantity under IN, OUT or RESERVE (a physical count's change under ADJ) and the running balance
// after it, plus a TOTAL row.
// from / to: the period the entries were limited to (either may be null: no limit on that side).
export async function buildReconcileReport(
  item: ReportItem,
  transactions: ReportEntry[],
  { from = null, to = null, costCenterName, preparedBy }: ReportFor & { from?: Date | null; to?: Date | null } = {},
) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Reconcile');
  let period = 'All transactions';
  if (from && to) period = periodText(from, to);
  else if (from) period = `From ${longDate(from)}`;
  else if (to) period = `Up to ${longDate(to)}`;
  const description = [item.itemId, item.code, item.brand, item.typeDesign].filter(Boolean).join(' · ');

  addReportTable(
    sheet,
    [
      { header: 'DATE', key: 'date', width: 14, style: { numFmt: 'mm/dd/yyyy' } },
      { header: 'TYPE', key: 'type', width: 24 },
      { header: 'IN', key: 'in', width: 10 },
      { header: 'OUT', key: 'out', width: 10 },
      { header: 'RESERVE', key: 'reserve', width: 10 },
      { header: 'ADJ', key: 'adjust', width: 10 },
      { header: 'CUSTOMER', key: 'customerName', width: 28 },
      { header: 'NOTES', key: 'notes', width: 36 },
      { header: 'RECORDED BY', key: 'recordedBy', width: 22 },
      { header: 'RUNNING BALANCE', key: 'endingBalance', width: 18 },
    ],
    {
      title: 'Reconcile Report',
      subtitle: `${description} · ${period}`,
      costCenterName,
      dateLabel: 'Period',
      dateText: period,
      generatedAt: new Date(),
      preparedBy,
    },
  );

  const totals: Record<string, number> = { in: 0, out: 0, reserve: 0, adjust: 0 };
  for (const t of transactions) {
    const key = t.type.toLowerCase();
    const amount = entryAmount(t);
    totals[key] += amount;
    sheet.addRow({
      // ExcelJS writes Dates in UTC, which is how calendar days are stored.
      date: t.date,
      type: entryTypeText(t),
      [key]: amount,
      customerName: t.customerName || '',
      notes: t.notes || '',
      recordedBy: t.createdBy?.name ?? '',
      endingBalance: t.endingBalance,
    });
  }
  const total = sheet.addRow({ type: 'TOTAL', ...totals });
  total.font = { bold: true };
  total.eachCell((cell) => {
    cell.border = { top: { style: 'thin' } };
  });
  return workbook.xlsx.writeBuffer();
}

// Builds the Stockcard .xlsx: each item in `items` (in that order) as its own block —
//   <item ID · description · brand · type / design · category>
//   BEGINNING BALANCE                       <balance when `from` starts>
//   <each entry in the period, ledger order: quantity under IN, OUT or RESERVE, running balance>
//   ENDING BALANCE       <IN> <OUT> <RES>   <balance at the end of `to`>
// A physical count has no quantity column: its row shows the count and the balance after it.
// transactionsByItem: item _id (string) → its entries in the period, oldest first.
// beginningByItem: item _id (string) → balance at the end of the day before `from` (missing: 0).
export async function buildStockcard(
  items: ReportItem[],
  transactionsByItem: Map<string, ReportEntry[]>,
  beginningByItem: Map<string, number>,
  from: Date,
  to: Date,
  { costCenterName, preparedBy }: ReportFor = {},
) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Stockcard');
  const isSingleDay = from.getTime() === to.getTime();
  const columns = [
    { header: 'DATE', key: 'date', width: 14, style: { numFmt: 'mm/dd/yyyy' } },
    { header: 'TYPE', key: 'type', width: 26 },
    { header: 'IN', key: 'in', width: 10 },
    { header: 'OUT', key: 'out', width: 10 },
    { header: 'RESERVE', key: 'reserve', width: 10 },
    { header: 'CUSTOMER', key: 'customerName', width: 28 },
    { header: 'BALANCE', key: 'balance', width: 14 },
  ];
  const entryCount = [...transactionsByItem.values()].reduce((sum, list) => sum + list.length, 0);
  addReportTable(sheet, columns, {
    title: 'Stockcard',
    subtitle: `For ${periodText(from, to)} · ${items.length.toLocaleString('en-US')} item${items.length === 1 ? '' : 's'} · ${entryCount.toLocaleString('en-US')} transaction${entryCount === 1 ? '' : 's'}`,
    costCenterName,
    dateLabel: isSingleDay ? 'Report date' : 'Period',
    dateText: periodText(from, to),
    generatedAt: new Date(),
    preparedBy,
  });
  const lastCol = columns.length;
  const ITEM_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };

  for (const item of items) {
    const key = String(item._id);
    const entries = transactionsByItem.get(key) ?? [];
    const beginning = beginningByItem.get(key) ?? 0;

    const itemRow = sheet.addRow([
      [item.itemId, item.code, item.brand, item.typeDesign, item.category].filter(Boolean).join(' · '),
    ]);
    sheet.mergeCells(itemRow.number, 1, itemRow.number, lastCol);
    itemRow.font = { bold: true };
    itemRow.getCell(1).fill = ITEM_FILL;

    const beginningRow = sheet.addRow({ date: from, type: 'BEGINNING BALANCE', balance: beginning });
    beginningRow.font = { italic: true, color: MUTED };

    const totals: Record<string, number> = { in: 0, out: 0, reserve: 0 };
    let balance = beginning;
    for (const t of entries) {
      const typeKey = t.type.toLowerCase();
      const hasColumn = t.type !== 'ADJUST';
      if (hasColumn) totals[typeKey] += t.quantity;
      balance = t.endingBalance;
      sheet.addRow({
        // ExcelJS writes Dates in UTC, which is how calendar days are stored.
        date: t.date,
        type: entryTypeText(t),
        ...(hasColumn && { [typeKey]: t.quantity }),
        customerName: t.customerName || '',
        balance: t.endingBalance,
      });
    }

    const endingRow = sheet.addRow({ date: to, type: 'ENDING BALANCE', ...totals, balance });
    endingRow.font = { bold: true };
    endingRow.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = { top: { style: 'thin' } };
    });
    sheet.addRow([]);
  }
  return workbook.xlsx.writeBuffer();
}


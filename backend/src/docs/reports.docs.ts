import { COST_CENTER_VALUES } from '../config/costCenters';
import { day, dayQuery, endpoint, excel, id, int, json, list, obj, oneOf, orNull, path, query, ref, repeatable, str, time, type Paths } from './helpers';
import { costCenter } from './schemas';
import { ADMIN_ID, DAY, EARLIER_DAY, ITEM_ID, NOW, USER_ID, entry, itemRef, openingEntry } from './samples';

const DAILY = '`viewDailyReport`';
const TRANSACTIONS = '`viewTransactionReport`';
const RECONCILE = '`reconcile`';
const LOGGED = 'Adds an entry to the Activity log.';

const period = [dayQuery('from', 'First day. Alone, it means that one day.'), dayQuery('to', 'Last day, included. Alone, it means that one day.')];
const periodErrors = {
  'Bad date': 'Start date is not a valid date',
  'Start is after end': 'Start date must be on or before end date',
};
const reportFields = { generatedAt: time(), preparedBy: str("The signed-in user's name.") };
const itemColumns = { _id: id(), itemId: str(), category: str(), code: str(), brand: str(), typeDesign: str() };

const reportFilters = (searchIn: string, stockOf: string) => [
  query('search', `Words to find in the ${searchIn}. Every word must match.`),
  repeatable('category', 'Exact category.'),
  repeatable('brand', 'Exact brand. `__NONE__` means items with no brand.'),
  query('stock', `Checked against ${stockOf}, not today's balance. \`out\` is exactly 0.`, oneOf(['in', 'out', 'negative'])),
];
const badStock = { 'Bad stock value': 'Stock status must be in, out or negative' };

const dailyParams = [
  dayQuery('date', 'One day. The same as sending it as both `from` and `to`.'),
  ...period,
  query('sort', 'Left out: by category.', oneOf(['item-id', 'description', 'brand'])),
  ...reportFilters('item ID, description, brand or type / design', "the report's ending balance"),
];
const dailyErrors = { ...periodErrors, 'Bad sort': 'Sort must be item-id, description or brand', ...badStock };

const warehouseColumns = ['category', 'brand', ...COST_CENTER_VALUES, 'total'];
const hide = (columns: string[], more = '') =>
  query('hide', `Columns to leave out, separated by commas: ${columns.map((c) => `\`${c}\``).join(', ')}. Others are ignored.${more}`, undefined, { example: columns[0] });
const warehouseParams = [
  dayQuery('date', 'Balances at the end of this day. Left out: today.'),
  query('sort', 'Left out: by category.', oneOf(['description', 'brand'])),
  ...reportFilters('description or brand (**not** the item ID, which differs in each warehouse)', "the row's total"),
  hide(warehouseColumns, ' A hidden warehouse is also left out of `balances` and `total`. Hiding all of them hides none.'),
];
const warehouseErrors = { 'Bad date': 'Report date is not a valid date', 'Bad sort': 'Sort must be description or brand', ...badStock };

const reconcileParams = [
  path('itemId', "The item's `_id` (not `ITM-00012`).", ITEM_ID),
  dayQuery('from', 'First day. Left out: from the start.'),
  dayQuery('to', 'Last day, included. Left out: to the latest.'),
];
const reconcileErrors = {
  400: {
    'Not a valid ID': 'Item is not valid',
    'Bad date': 'From date is not a valid date',
    'From is after To': 'The From date must be on or before the To date',
  },
  404: { 'No such item in this cost center': 'Item not found' },
};

export const reportsPaths: Paths = {
  '/api/reports/daily': {
    get: endpoint({
      tag: 'Reports',
      id: 'dailyReport',
      summary: 'Get the Daily Report',
      who: DAILY,
      costCenter: true,
      about: `
Every active item with its balance at the end of a day, or of a period. With no dates, it's today.

- For a **period** (\`from\` before \`to\`), each row also has \`beginningBalance\`: the stock when \`from\` started.
- All rows come at once, about 1,800 without a filter, so the page can print them. There are no pages.
- Past balances use the entries as they are **now**, so later corrections are included.`,
      params: dailyParams,
      responses: {
        200: json(
          'The report.',
          obj({
            from: day(),
            to: day(),
            asOf: day('The same as `to`.'),
            ...reportFields,
            rows: list(
              obj(
                {
                  ...itemColumns,
                  beginningBalance: int('Periods only.'),
                  endingBalance: int(),
                  lastTransactionDate: orNull(day(), 'Latest entry up to `to`, or null.'),
                },
                ['beginningBalance'],
              ),
            ),
            negativeCount: int('Rows with a balance below 0.'),
          }),
          {
            from: EARLIER_DAY,
            to: DAY,
            asOf: DAY,
            generatedAt: NOW,
            preparedBy: 'Sample Clerk',
            rows: [{ ...itemRef, beginningBalance: 50, endingBalance: 40, lastTransactionDate: DAY }],
            negativeCount: 0,
          },
        ),
      },
      errors: { 400: dailyErrors },
    }),
  },
  '/api/reports/daily/export': {
    get: endpoint({
      tag: 'Reports',
      id: 'exportDailyReport',
      summary: 'Export the Daily Report to Excel',
      who: DAILY,
      costCenter: true,
      about: `The same report as \`GET /api/reports/daily\`, with the same filters. The description and ending balance columns are always there. ${LOGGED}`,
      params: [...dailyParams, hide(['itemId', 'brand', 'category', 'beginningBalance', 'netChange', 'lastTransactionDate'])],
      responses: { 200: excel('EBR_Daily_Report_Servitek_2-7_2026-12-23.xlsx') },
      errors: { 400: dailyErrors },
    }),
  },
  '/api/reports/warehouses': {
    get: endpoint({
      tag: 'Reports',
      id: 'warehouseReport',
      summary: 'Get All Warehouses Balance',
      who: DAILY,
      costCenter: true,
      about: `
Each product's balance in every warehouse the user may open, side by side.

- \`X-Cost-Center\` is checked, but **doesn't limit this report**.
- Products are matched by description, brand and category, because each warehouse has its own item ID for them.
- In \`balances\`, a **missing** warehouse doesn't carry the product. \`0\` means it does, but has none left.
- \`warehouses\` lists hidden ones too, for the Columns menu.`,
      params: warehouseParams,
      responses: {
        200: json(
          'The report.',
          obj({
            from: day(),
            to: day('The same day as `from`.'),
            ...reportFields,
            warehouses: list(obj({ value: costCenter, label: str() })),
            rows: list(
              obj({
                code: str(),
                category: str(),
                brand: str(),
                balances: { type: 'object', additionalProperties: { type: 'integer' }, description: 'Cost center → balance.' },
                total: int(),
              }),
            ),
          }),
          {
            from: DAY,
            to: DAY,
            generatedAt: NOW,
            preparedBy: 'Sample Clerk',
            warehouses: [
              { value: 'servitek', label: 'Servitek (#2 - #7)' },
              { value: 'carlota', label: 'Carlota' },
            ],
            rows: [
              { code: '2.25-17 TUBE', category: 'TUBES', brand: 'SAMPLE BRAND', balances: { servitek: 40, carlota: 0 }, total: 40 },
              { code: '3.00-17 TUBE', category: 'TUBES', brand: 'SAMPLE BRAND', balances: { servitek: 12 }, total: 12 },
            ],
          },
        ),
      },
      errors: { 400: warehouseErrors },
    }),
  },
  '/api/reports/warehouses/export': {
    get: endpoint({
      tag: 'Reports',
      id: 'exportWarehouseReport',
      summary: 'Export All Warehouses Balance to Excel',
      who: DAILY,
      costCenter: true,
      about: `The same report as \`GET /api/reports/warehouses\`, with the same filters. Hidden columns are left out of the file. ${LOGGED}`,
      params: warehouseParams,
      responses: { 200: excel('EBR_All_Warehouses_Balance_2026-12-23.xlsx') },
      errors: { 400: warehouseErrors },
    }),
  },
  '/api/reports/transactions': {
    get: endpoint({
      tag: 'Reports',
      id: 'transactionReport',
      summary: 'Get the Transaction Report',
      who: TRANSACTIONS,
      costCenter: true,
      about: `
What moved in a period: each active item's total in and out, by item ID. With no dates, it's today. All rows come at once.

Only items with an \`IN\`, \`OUT\` or physical count in the period are listed. Pending reservations and opening balances aren't movements, so they don't count here, but they are part of \`endingBalance\`.`,
      params: period,
      responses: {
        200: json(
          'The report.',
          obj({
            from: day(),
            to: day(),
            ...reportFields,
            rows: list(obj({ ...itemColumns, in: int(), out: int(), adjust: int('Net change made by physical counts.'), endingBalance: int('At the end of `to`.') })),
            totals: obj({ in: int(), out: int(), adjust: int() }),
          }),
          {
            from: DAY,
            to: DAY,
            generatedAt: NOW,
            preparedBy: 'Sample Clerk',
            rows: [{ ...itemRef, in: 0, out: 10, adjust: 0, endingBalance: 40 }],
            totals: { in: 0, out: 10, adjust: 0 },
          },
        ),
      },
      errors: { 400: periodErrors },
    }),
  },
  '/api/reports/transactions/export': {
    get: endpoint({
      tag: 'Reports',
      id: 'exportTransactionReport',
      summary: 'Export the Transaction Report to Excel',
      who: TRANSACTIONS,
      costCenter: true,
      about: `The same report as \`GET /api/reports/transactions\`. The count adjustment column is there only when an item has one. ${LOGGED}`,
      params: [...period, hide(['itemId', 'brand', 'category', 'in', 'out', 'adjust'])],
      responses: { 200: excel('EBR_Transaction_Report_Servitek_2-7_2026-12-01_to_2026-12-23.xlsx') },
      errors: { 400: periodErrors },
    }),
  },
  '/api/reports/stockcard/export': {
    get: endpoint({
      tag: 'Reports',
      id: 'exportStockcard',
      summary: 'Export the stockcard to Excel',
      who: TRANSACTIONS,
      costCenter: true,
      about: `Every entry of every active item in a period, with each item's beginning balance. Items with no entries are left out. With no dates, it's today. This report is Excel only: there is no JSON version. ${LOGGED}`,
      params: period,
      responses: { 200: excel('EBR_Stockcard_Servitek_2-7_2026-12-01_to_2026-12-23.xlsx') },
      errors: { 400: periodErrors },
    }),
  },
  '/api/reports/reconcile/{itemId}': {
    get: endpoint({
      tag: 'Reports',
      id: 'reconcileReport',
      summary: "Get an item's ledger to reconcile",
      who: RECONCILE,
      costCenter: true,
      about: 'One item\'s entries, **oldest first**, with who recorded each one. Archived items work too, so old stock can still be checked. `item.balance` is the balance now, whatever the dates.',
      params: reconcileParams,
      responses: {
        200: json(
          'The item and its entries.',
          obj({
            item: obj({ ...itemColumns, balance: int(), archivedAt: orNull(time()) }, ['archivedAt']),
            transactions: list(ref('ReconcileEntry')),
            from: orNull(day(), 'As sent, or null.'),
            to: orNull(day(), 'As sent, or null.'),
            ...reportFields,
          }),
          {
            item: { ...itemRef, balance: 40, archivedAt: null },
            transactions: [
              { ...openingEntry, isBalanceForwarded: true, createdBy: { _id: ADMIN_ID, userId: 'sample.admin', name: 'Sample Admin' }, createdAt: '2026-12-01T01:00:00.000Z' },
              { ...entry, isBalanceForwarded: false, createdBy: { _id: USER_ID, userId: 'sample.clerk', name: 'Sample Clerk' }, createdAt: NOW },
            ],
            from: null,
            to: null,
            generatedAt: NOW,
            preparedBy: 'Sample Accountant',
          },
        ),
      },
      errors: reconcileErrors,
    }),
  },
  '/api/reports/reconcile/{itemId}/export': {
    get: endpoint({
      tag: 'Reports',
      id: 'exportReconcileReport',
      summary: "Export an item's ledger to Excel",
      who: RECONCILE,
      costCenter: true,
      about: `The same entries as \`GET /api/reports/reconcile/{itemId}\`. ${LOGGED}`,
      params: reconcileParams,
      responses: { 200: excel('EBR_Reconcile_Servitek_2-7_ITM-00012_all.xlsx') },
      errors: reconcileErrors,
    }),
  },
};

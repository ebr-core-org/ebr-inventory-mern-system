import { bool, day, dayQuery, endpoint, excel, header, id, input, int, json, jsonBody, jsonExamples, list, obj, oneOf, orNull, pageQueries, path, query, ref, repeatable, str, time, EXCEL, type Paths, type Schema } from './helpers';
import { EARLIER_DAY, IMPORT_ID, ITEM_ID, NOW, OTHER_ITEM_ID, USER_ID, balanceCheck, entry, item, itemRef, openingEntry, savedItem } from './samples';

const itemParam = path('id', "The item's `_id` (not `ITM-00012`).", ITEM_ID);
const badItemId = { 'Not a valid ID': 'Item is not valid' };
const noItem = { 'No such item in this cost center': 'Item not found' };
const oneItem = (description: string, example: unknown = item) => json(description, obj({ item: ref('Item') }), { item: example });
const SORTS = ['description', 'description-desc', 'brand', 'added-desc', 'added'];

// The filters the Items and Transactions pages share (utils/filters.ts itemConditions).
export const itemFilters: Schema[] = [
  query('stock', '`in`: above 0. `out`: exactly 0. `negative`: below 0.', oneOf(['in', 'out', 'negative'])),
  query('added', 'Only items added today.', oneOf(['today'])),
  repeatable('addedBy', 'Only items these users added, by `_id`.'),
  repeatable('category', 'Exact category.'),
  repeatable('typeDesign', 'Exact type / design.'),
  repeatable('brand', 'Exact brand. `__NONE__` means items with no brand.'),
];
export const itemSort = (defaultOrder: string) => query('sort', `Left out: ${defaultOrder}. \`added\` is the date added; \`-desc\` reverses the order.`, oneOf(SORTS));
export const filterErrors = {
  'Bad stock value': 'Stock status must be in, out or negative',
  'Bad added value': 'Date added must be today',
  'addedBy is not an ID': 'Added by user is not valid',
  'Bad sort': 'Sort must be description, description-desc, brand, added-desc or added',
};
const pageFilters = [
  query('search', 'Words to find in the item ID, description, brand or type / design. Every word must match, in any order.'),
  ...itemFilters,
  query('checked', 'Balance marked correct, or not.', oneOf(['yes', 'no'])),
  query('transacted', 'Has any ledger entry (balance forwarded counts), or none.', oneOf(['yes', 'no'])),
  itemSort('by item ID'),
];
const pageFilterErrors = {
  ...filterErrors,
  'Bad checked value': 'Balance must be yes or no',
  'Bad transacted value': 'Last transaction must be yes or no',
};

const itemBody = (more: Record<string, Schema> = {}) =>
  input(
    {
      category: str('Any text. A new category is offered for later items.', { maxLength: 60 }),
      code: str('The item description.', { maxLength: 80 }),
      brand: str('`GOOD YEAR` and `GOOD-YEAR` are saved as `GOODYEAR`.', { maxLength: 60 }),
      typeDesign: str(undefined, { maxLength: 60 }),
      balanceForwarded: int('The opening stock. Can be negative. Left out: 0.'),
      lowStockThreshold: orNull(int(undefined, { minimum: 0 }), 'Alert when the balance is this or less. Left out, blank or null: no alert.'),
      ...more,
    },
    ['category', 'code'],
  );
const itemErrors = {
  'No category': 'Select or type a category',
  'Category too long': 'Category must be 60 characters or fewer',
  'No description': 'Enter an item description',
  'Balance not a whole number': 'Balance forwarded must be a whole number',
  'Bad low stock threshold': 'Low stock threshold must be a whole number of 0 or more',
};
const duplicateErrors = {
  'Same item exists': '2.25-17 TUBE · SAMPLE BRAND · TUBE already exists',
  'Same item is archived': '2.25-17 TUBE · SAMPLE BRAND · TUBE matches archived item ITM-00012. Restore it on the Items page instead.',
};

const facet = obj({ value: str(), count: int() });
const yesNo = obj({ yes: int(), no: int() });
const fileRow = { row: int('Row number in the Excel sheet.'), code: str(), brand: str(), typeDesign: str() };
const sampleRow = { code: '2.25-17 TUBE', brand: 'SAMPLE BRAND', typeDesign: 'TUBE' };

export const itemsPaths: Paths = {
  '/api/items': {
    get: endpoint({
      tag: 'Items',
      id: 'listItems',
      summary: 'List items',
      who: '`viewItems`. Archived items: admins only.',
      costCenter: true,
      about: `
One page of the cost center's items. All filters work together.

**What comes back depends on the user:**
- With \`viewItemStock\`: every field.
- Without it: no \`transactionCount\`, \`lastTransactionDate\`, \`lastTransactionAt\`, \`lastTransactionType\` or \`archivedAt\`, and the \`stock\` and \`transacted\` filters are ignored.
- \`balanceForwarded\` also comes with \`editItems\`, because Edit Item has to send it back.`,
      params: [...pageFilters, query('archived', '`1` lists the archived items instead of the active ones.', oneOf(['1'])), ...pageQueries(25, 100)],
      responses: {
        200: jsonExamples(
          'One page of items.',
          obj(
            {
              items: list(ref('Item')),
              page: int(),
              limit: int(),
              total: int('Matching items on every page.'),
              totalPages: int('At least 1.'),
              addedByNames: { type: 'object', additionalProperties: { type: 'string' }, description: 'User `_id` → name. Only when `addedBy` is used.' },
            },
            ['addedByNames'],
          ),
          {
            'With viewItemStock': { items: [item], page: 1, limit: 25, total: 1, totalPages: 1 },
            'Without viewItemStock': {
              items: [{ ...itemRef, balance: 40, balanceCheck: null, lowStockThreshold: 10 }],
              page: 1,
              limit: 25,
              total: 1,
              totalPages: 1,
            },
            'Filtered by who added them': { items: [item], page: 1, limit: 25, total: 1, totalPages: 1, addedByNames: { [USER_ID]: 'Sample Clerk' } },
          },
        ),
      },
      errors: { 400: pageFilterErrors },
    }),
    post: endpoint({
      tag: 'Items',
      id: 'createItem',
      summary: 'Add an item',
      who: '`addItems`',
      costCenter: true,
      about: `
Adds an item and gives it the next item ID. Text is trimmed and saved in uppercase.

- An item is its **description + brand + type / design**. The same three can't be added twice in one cost center.
- A \`balanceForwarded\` other than 0 also saves the first ledger entry, marked BALANCE FORWARDED: \`IN\`, or \`OUT\` when negative.
- Check \`GET /api/items/similar\` first to catch near-duplicates.`,
      body: jsonBody(itemBody({ balanceForwardedDate: str('The day of the opening stock, `YYYY-MM-DD`. Left out: today.', { format: 'date' }) }), {
        'With opening stock': {
          category: 'TUBES',
          code: '2.25-17 TUBE',
          brand: 'SAMPLE BRAND',
          typeDesign: 'TUBE',
          balanceForwarded: 50,
          balanceForwardedDate: '2026-12-01',
          lowStockThreshold: 10,
        },
        'Only what is required': { category: 'TUBES', code: '2.25-17 TUBE' },
      }),
      responses: {
        201: json('The new item.', obj({ item: ref('SavedItem') }), {
          item: { ...savedItem, balance: 50, transactionCount: 1, lastTransactionDate: EARLIER_DAY, lastTransactionType: 'IN' },
        }),
      },
      errors: { 400: { ...itemErrors, 'Bad date': 'Balance forwarded date is not a valid date' }, 409: duplicateErrors },
    }),
  },
  '/api/items/types': {
    get: endpoint({
      tag: 'Items',
      id: 'listTypes',
      summary: 'List type / design choices',
      who: 'Any of `addItems`, `viewItems`, `addTransactions`',
      costCenter: true,
      about: 'The standard types plus every one already used in the cost center, A to Z. They are suggestions: any other text can be saved too.',
      responses: { 200: json('The choices.', obj({ types: list(str()) }), { types: ['BATTERY', 'OIL', 'TIRE', 'TUBE'] }) },
    }),
  },
  '/api/items/categories': {
    get: endpoint({
      tag: 'Items',
      id: 'listCategories',
      summary: 'List category choices',
      who: 'Any of `addItems`, `viewItems`, `addTransactions`',
      costCenter: true,
      about: 'The standard categories, then every other one used in **any** cost center, with OTHERS last. They are suggestions: any other text can be saved too.',
      responses: { 200: json('The choices.', obj({ categories: list(str()) }), { categories: ['TIRES', 'TUBES', 'BATTERIES', 'OTHERS'] }) },
    }),
  },
  '/api/items/brands': {
    get: endpoint({
      tag: 'Items',
      id: 'listBrands',
      summary: 'List brand choices',
      who: 'Any of `addItems`, `viewItems`, `addTransactions`',
      costCenter: true,
      about: 'The standard brands plus every one already used in the cost center, A to Z. They are suggestions: any other text can be saved too.',
      responses: { 200: json('The choices.', obj({ brands: list(str()) }), { brands: ['GOODYEAR', 'MOTUL', 'SAMPLE BRAND'] }) },
    }),
  },
  '/api/items/similar': {
    get: endpoint({
      tag: 'Items',
      id: 'similarItems',
      summary: 'Find items like the one being added',
      who: '`addItems`',
      costCenter: true,
      about: `
Add Item's "Do you mean this item?". Up to 3 items with a description close to \`code\`, best match first. Spaces, punctuation and small typos don't matter.

Archived items are included, because adding one again is refused. Fewer than 3 letters or digits gives an empty list.`,
      params: [query('code', 'The description typed so far.', undefined, { example: '2.25-17' })],
      responses: {
        200: json(
          'The closest items. The list can be empty.',
          obj({
            items: list(
              obj(
                {
                  _id: id(),
                  itemId: str(),
                  category: str(),
                  code: str(),
                  brand: str(),
                  typeDesign: str(),
                  archivedAt: orNull(time()),
                  isArchived: bool(),
                  score: { type: 'number', description: 'How close it is, from 0.55 to 1 (the same).' },
                },
                ['archivedAt'],
              ),
            ),
          }),
          { items: [{ ...itemRef, archivedAt: null, isArchived: false, score: 0.89 }] },
        ),
      },
    }),
  },
  '/api/items/search': {
    get: endpoint({
      tag: 'Items',
      id: 'searchItems',
      summary: 'Search items by description or ID',
      who: 'Any of `addTransactions`, `reconcile`',
      costCenter: true,
      about: 'The item box on Add Transaction and Reconcile. Up to 20 active items. Every word must be in the description or item ID, and descriptions that start with the text come first. An empty `q` gives an empty list.',
      params: [query('q', 'What was typed.', undefined, { example: '2.25' })],
      responses: { 200: json('The matches. The list can be empty.', obj({ items: list(ref('Item')) }), { items: [item] }) },
    }),
  },
  '/api/items/by-item-id/{itemId}': {
    get: endpoint({
      tag: 'Items',
      id: 'findByItemId',
      summary: 'Find one item by its item ID',
      who: '`addTransactions`',
      costCenter: true,
      about: 'For the Item ID box on Add Transaction. `ITM-00012`, `itm-12` and `12` all find the same item.',
      params: [path('itemId', 'The readable item ID, or just its number.', 'ITM-00012')],
      responses: { 200: oneItem('The item.') },
      errors: {
        400: { 'Not an item ID': 'Enter an item ID like ITM-00012' },
        404: { 'Not in this cost center': 'No item has the ID ITM-00012 in this warehouse' },
        409: { Archived: 'ITM-00012 is archived. Restore it on the Items page first.' },
      },
    }),
  },
  '/api/items/facets': {
    get: endpoint({
      tag: 'Items',
      id: 'listFacets',
      summary: 'Get the filter choices and their counts',
      who: 'Any of `viewItems`, `addTransactions`, `viewTransactions`, `viewDailyReport`, `viewPricelist`',
      costCenter: true,
      about: `
Everything the filter dropdown shows, each with how many **active** items it has. The counts ignore any other filter.

- With only \`viewPricelist\`: no \`addedToday\`, \`addedBy\` or \`checked\`.
- \`stock\` comes only with \`viewItemStock\` or \`addTransactions\`, and \`transacted\` only with \`viewItemStock\`.
- The first brand is always "No brand" (\`__NONE__\`).`,
      params: [query('warehouses', '`all` counts every cost center the user may open, instead of the one in `X-Cost-Center`.', oneOf(['all']))],
      responses: {
        200: json(
          'The choices.',
          obj(
            {
              categories: list(facet, 'Standard categories are listed even with 0 items.'),
              typeDesigns: list(facet),
              brands: list(obj({ value: str(), label: str(), count: int() }, ['label'])),
              addedToday: int(),
              addedBy: list(obj({ value: id('User `_id`.'), label: str(), count: int(), todayCount: int() })),
              checked: yesNo,
              stock: obj({ in: int(), out: int(), negative: int() }),
              transacted: yesNo,
            },
            ['addedToday', 'addedBy', 'checked', 'stock', 'transacted'],
          ),
          {
            categories: [
              { value: 'TIRES', count: 900 },
              { value: 'TUBES', count: 250 },
            ],
            typeDesigns: [{ value: 'TUBE', count: 250 }],
            brands: [
              { value: '__NONE__', label: 'No brand', count: 14 },
              { value: 'SAMPLE BRAND', count: 32 },
            ],
            addedToday: 2,
            addedBy: [{ value: USER_ID, label: 'Sample Clerk', count: 40, todayCount: 2 }],
            checked: { yes: 300, no: 850 },
            stock: { in: 1000, out: 140, negative: 10 },
            transacted: { yes: 1100, no: 50 },
          },
        ),
      },
    }),
  },
  '/api/items/export': {
    get: endpoint({
      tag: 'Items',
      id: 'exportItems',
      summary: 'Export every item to Excel',
      who: 'Admins only.',
      costCenter: true,
      about: 'Every active item with its balance, in the Summary Report layout. This file can be imported again with `POST /api/items/import`. It takes no filters. Adds an entry to the Activity log.',
      responses: { 200: excel('EBR_Items_Servitek_2-7_2026-12-23.xlsx') },
    }),
  },
  '/api/items/export/list': {
    get: endpoint({
      tag: 'Items',
      id: 'exportItemList',
      summary: 'Export the filtered item list to Excel',
      who: '`viewItems`',
      costCenter: true,
      about: `
The active items the Items page shows, on every page, with the same filters and order. It has the item ID, category, brand and description, but **no stock**.

This file can't be imported again. Without \`viewItemStock\`, the \`stock\` and \`transacted\` filters are ignored. Adds an entry to the Activity log.`,
      params: pageFilters,
      responses: { 200: excel('EBR_Item_List_Servitek_2-7_2026-12-23.xlsx') },
      errors: { 400: pageFilterErrors },
    }),
  },
  '/api/items/batch': {
    post: endpoint({
      tag: 'Items',
      id: 'batchItems',
      summary: 'Change many items at once',
      who: 'Admins only.',
      costCenter: true,
      about: `
| \`action\` | What it does |
|---|---|
| \`archive\` | Archives active items |
| \`restore\` | Brings archived items back |
| \`balance_check\` | Marks each balance as correct today |
| \`balance_uncheck\` | Removes that mark |

Pick the items in one of two ways:
- **\`ids\`**: up to 1,000 item \`_id\`s.
- **\`all: true\`**: every item matching \`query\`, on every page. **An empty or missing \`query\` means every item in the cost center.**

Items the action doesn't fit (such as restoring an active item) are skipped, so \`count\` can be less than you sent.`,
      body: jsonBody(
        input(
          {
            action: oneOf(['archive', 'restore', 'balance_check', 'balance_uncheck']),
            ids: list(id(), 'Required unless `all` is true.'),
            all: bool('True: use `query` instead of `ids`.'),
            query: { type: 'object', description: 'The same filters as `GET /api/items`: `search`, `stock`, `checked`, `transacted`, `added`, `addedBy`, `category`, `typeDesign`, `brand`.' },
          },
          ['action'],
        ),
        {
          'Picked items': { action: 'archive', ids: [ITEM_ID, OTHER_ITEM_ID] },
          'Every match': { action: 'balance_check', all: true, query: { category: ['TUBES'], stock: 'in' } },
        },
      ),
      responses: { 200: json('How many items changed. It can be 0.', obj({ action: str(), count: int() }), { action: 'archive', count: 2 }) },
      errors: {
        400: {
          'Unknown action': 'Unknown action',
          'No items': 'Select at least one item',
          'Too many IDs': 'Select at most 1000 items, or use "Select all"',
          'An ID is not valid': 'Item is not valid',
        },
      },
    }),
  },
  '/api/items/import': {
    post: endpoint({
      tag: 'Items',
      id: 'importItems',
      summary: 'Import items from Excel',
      who: 'Admins only.',
      costCenter: true,
      about: `
Adds the new items in a Summary Report file, each with its ending balance as opening stock. It **only adds**: items that already exist are never changed.

**Send the file itself as the body.** It isn't a form upload:

\`\`\`js
await fetch('/api/items/import', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) },
  body: file,
});
\`\`\`

**Columns**, found by their header in the "Summary Report" sheet (or the first sheet):

| Header | Needed? | Notes |
|---|---|---|
| \`ITEM DESCRIPTION\` or \`ITEM CODE\` | Yes | |
| \`BRAND NAME\` | Yes | Cells can be blank |
| \`ENDING BALANCE AS OF <date>\` | Yes | Whole number. Blank means 0. The date is used for the opening stock, or today if there is none |
| \`TYPE / DESIGN\` | Only for files this app exported | |
| \`CATEGORY\` | No | An unknown one is worked out from the type / design |
| \`DATE\` | No | That row's own date. It can't be in the future |

Rows that can't be added are skipped and listed in the answer. The newest import can be undone with \`POST /api/items/imports/{id}/undo\`.`,
      params: [header('X-File-Name', 'The file name, URL-encoded. Shown in the Activity log and Undo import.')],
      body: { required: true, content: { [EXCEL]: { schema: { type: 'string', format: 'binary' } } } },
      responses: {
        201: json(
          'Import finished. Also the answer when nothing was added, with `added: 0` and `importId: null`.',
          obj({
            importId: orNull(id(), 'For undoing it. null when nothing was added.'),
            added: int(),
            asOf: day('The date used for rows without their own.'),
            dated: orNull(obj({ from: day(), to: day() }), 'The first and last opening stock dates. null when no added item has stock.'),
            skippedExisting: list(obj(fileRow), 'Already in the cost center, archived ones too.'),
            skippedDuplicates: list(obj({ ...fileRow, sameAsRow: int('The earlier row it repeats.') })),
            invalid: list(obj({ ...fileRow, reason: str() })),
          }),
          {
            importId: IMPORT_ID,
            added: 25,
            asOf: EARLIER_DAY,
            dated: { from: EARLIER_DAY, to: EARLIER_DAY },
            skippedExisting: [{ row: 4, ...sampleRow }],
            skippedDuplicates: [{ row: 9, ...sampleRow, code: '3.00-17 TUBE', sameAsRow: 5 }],
            invalid: [{ row: 12, ...sampleRow, code: '', reason: 'No item description' }],
          },
        ),
      },
      errors: {
        400: {
          'No file': 'Choose an Excel file to import',
          'Not an Excel file': 'This file could not be read. Choose an Excel file (.xlsx or .xlsm).',
          'Missing column': 'The "Summary Report" sheet doesn\'t follow the Summary Report format. Missing column: BRAND NAME.',
          'A different export': "This exported report has no TYPE / DESIGN column, so its items can't be matched with the ones you already have. Use Export on the Items page instead.",
        },
      },
    }),
  },
  '/api/items/imports/latest': {
    get: endpoint({
      tag: 'Items',
      id: 'latestImport',
      summary: 'Get the import that can be undone',
      who: 'Admins only.',
      costCenter: true,
      about: "The cost center's newest import that hasn't been undone. Only this one can be undone.",
      responses: {
        200: jsonExamples(
          'The newest import, or null.',
          obj({
            import: orNull(obj({ _id: id(), fileName: str(), asOf: day(), added: int('Items it added.'), createdAt: time(), createdByName: str() })),
          }),
          {
            'There is one': { import: { _id: IMPORT_ID, fileName: 'items.xlsx', asOf: EARLIER_DAY, added: 25, createdAt: NOW, createdByName: 'Sample Admin' } },
            'Nothing to undo': { import: null },
          },
        ),
      },
    }),
  },
  '/api/items/imports/{id}/undo': {
    post: endpoint({
      tag: 'Items',
      id: 'undoImport',
      summary: 'Undo the newest import',
      who: 'Admins only.',
      costCenter: true,
      about: `
**Permanently deletes** the items the import added, with their opening stock. This isn't archiving: they can't be restored, and their item IDs aren't used again. No body is needed.

It is refused if any of those items has had another transaction or is on a slip.`,
      params: [path('id', "The import's `_id`, from `GET /api/items/imports/latest`.", IMPORT_ID)],
      responses: { 200: json('Undone.', obj({ removed: int('Items deleted.'), fileName: str() }), { removed: 25, fileName: 'items.xlsx' }) },
      errors: {
        400: { 'Not a valid ID': 'Import is not valid' },
        409: {
          'Not the newest': 'Only the newest import can be undone',
          'Undone by someone else just now': 'This import was already undone',
          'Items were used': "Can't undo this import: 1 of its items has transactions since (ITM-00012). Roll those back first, or archive the items instead.",
        },
      },
    }),
  },
  '/api/items/{id}/transactions': {
    get: endpoint({
      tag: 'Items',
      id: 'listItemTransactions',
      summary: "List an item's transactions",
      who: 'Any of `addTransactions`, `viewTransactions`',
      costCenter: true,
      about: "The item's whole ledger, newest first, with the balance forwarded last. All of it comes at once, with no pages.",
      params: [
        itemParam,
        query('type', 'Only this type.', oneOf(['IN', 'OUT', 'RESERVE', 'ADJUST'])),
        dayQuery('from', 'First day.'),
        dayQuery('to', 'Last day, included.'),
      ],
      responses: {
        200: json('The item and its entries.', obj({ item: ref('Item'), transactions: list(ref('Entry')) }), {
          item,
          transactions: [
            { ...entry, isBalanceForwarded: false },
            { ...openingEntry, isBalanceForwarded: true },
          ],
        }),
      },
      errors: {
        400: {
          ...badItemId,
          'Bad type': 'Transaction type must be IN, OUT, RESERVE or ADJUST',
          'Bad date': 'From date is not a valid date',
          'From is after To': 'The From date must be on or before the To date',
        },
        404: noItem,
      },
    }),
  },
  '/api/items/{id}': {
    patch: endpoint({
      tag: 'Items',
      id: 'updateItem',
      summary: 'Edit an item',
      who: '`editItems`',
      costCenter: true,
      about: `
**Send every field, not only the ones that change.** A field left out is cleared: the brand becomes blank, \`balanceForwarded\` becomes 0 and the low stock alert is removed.

Changing \`balanceForwarded\` rewrites the opening stock entry and works out every balance again. To change its **date**, use \`PATCH /api/transactions/{id}\` on that entry.`,
      params: [itemParam],
      body: jsonBody(itemBody(), {
        'All fields': { category: 'TUBES', code: '2.25-17 TUBE', brand: 'SAMPLE BRAND', typeDesign: 'TUBE', balanceForwarded: 50, lowStockThreshold: 15 },
      }),
      responses: { 200: oneItem('The item after the change.', { ...item, lowStockThreshold: 15 }) },
      errors: {
        400: { ...badItemId, ...itemErrors },
        404: noItem,
        409: { Archived: 'This item is archived. Restore it before editing.', ...duplicateErrors },
      },
    }),
    delete: endpoint({
      tag: 'Items',
      id: 'archiveItem',
      summary: 'Archive an item',
      who: 'Admins only.',
      costCenter: true,
      about: 'Nothing is really deleted. The item is hidden from lists and can\'t get new transactions, but it keeps its ledger and item ID. Undo it with `POST /api/items/{id}/restore`. Archiving an archived item changes nothing and still succeeds.',
      params: [itemParam],
      responses: { 200: oneItem('The archived item.', { ...item, archivedAt: NOW }) },
      errors: { 400: badItemId, 404: noItem },
    }),
  },
  '/api/items/{id}/restore': {
    post: endpoint({
      tag: 'Items',
      id: 'restoreItem',
      summary: 'Restore an archived item',
      who: 'Admins only.',
      costCenter: true,
      about: 'Brings an archived item back to the lists. No body is needed. Restoring an active item changes nothing and still succeeds.',
      params: [itemParam],
      responses: { 200: oneItem('The active item.') },
      errors: { 400: badItemId, 404: noItem },
    }),
  },
  '/api/items/{id}/balance-check': {
    post: endpoint({
      tag: 'Items',
      id: 'markBalanceCorrect',
      summary: 'Mark a balance as correct',
      who: 'Admins only.',
      costCenter: true,
      about: `
Records that the balance matched the real count today, and who checked it. No body is needed. It **doesn't change the balance**: to correct one, use \`POST /api/transactions/adjust\`.

The mark stays, whatever transactions come later, until an admin removes it. Marking again replaces it.`,
      params: [itemParam],
      responses: { 200: oneItem('The item with its mark.', { ...item, balanceCheck }) },
      errors: { 400: badItemId, 404: noItem, 409: { Archived: 'This item is archived. Restore it first.' } },
    }),
    delete: endpoint({
      tag: 'Items',
      id: 'unmarkBalanceCorrect',
      summary: 'Remove the "correct balance" mark',
      who: 'Admins only.',
      costCenter: true,
      about: 'The balance itself stays the same. Removing a mark that isn\'t there changes nothing and still succeeds.',
      params: [itemParam],
      responses: { 200: oneItem('The item without the mark.') },
      errors: { 400: badItemId, 404: noItem },
    }),
  },
};

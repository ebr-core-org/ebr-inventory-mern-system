import { bool, day, dayQuery, endpoint, id, input, int, json, jsonBody, jsonExamples, list, obj, oneOf, orNull, pageQueries, path, query, ref, str, type Paths, type Schema } from './helpers';
import { filterErrors, itemFilters, itemSort } from './items.docs';
import { UNITS, costCenter } from './schemas';
import {
  DAY,
  EARLIER_DAY,
  ITEM_ID,
  NOW,
  OTHER_ITEM_ID,
  TRANSACTION_ID,
  USER_ID,
  entry,

  itemName,
  itemRef,
  openingEntry,
  savedItem,
  transaction,
} from './samples';

const VIEW = 'Any of `addTransactions`, `viewTransactions`';
const ADD = '`addTransactions`';
const idParam = path('id', "The transaction's `_id`.", TRANSACTION_ID);
const badId = { 'Not a valid ID': 'Transaction is not valid' };
const noTransaction = { 'No such transaction in this cost center': 'Transaction not found' };
const noItem = { 'No such item in this cost center': 'Item not found' };
const archived = { 'Item is archived': 'This item is archived. Restore it on the Items page first.' };
const notAReservation = { 'Not a reservation': 'This entry is not a reservation (it may already be out).' };
const otherSideErrors = {
  'Transfer not found': "This entry's stock transfer could not be found.",
  "Transfer's other entry not found": 'The other side of this stock transfer could not be found.',
  "Transfer's other item is archived": 'The other side of this transfer (ITM-00034) is archived. Restore it on the Items page first.',
};
const dateString = (description: string) => str(description, { format: 'date' });

const saved = obj({ transaction: ref('SavedTransaction'), item: ref('SavedItem') });
const onlyItem = obj({ item: ref('SavedItem') });
const { typeDesign, ...rest } = itemRef;
const listedItem: Record<string, unknown> = { ...rest, typeDesign, balance: 40, transactionCount: 2, lastTransactionDate: DAY, lastTransactionType: 'OUT' };

const reservation = {
  _id: TRANSACTION_ID,
  item: { ...itemRef, balance: 40 },
  date: EARLIER_DAY,
  quantity: 10,
  customerName: 'SAMPLE CUSTOMER',
  neededBy: DAY,
  notes: 'Will pick up in the afternoon',
  createdBy: { _id: USER_ID, name: 'Sample Clerk' },
  createdAt: '2026-12-01T03:00:00.000Z',
};

// The BIS and BRR lookups answer alike.
const slipItems = (description: string, number: string): Record<number, Schema> => ({
  200: json(
    description,
    obj({ number: str('The number searched for, digits only.'), items: list(ref('ItemOnSlip')) }),
    {
      number,
      items: [
        {
          item: { ...itemName, balance: 40 },
          totals: { IN: 0, OUT: 10, RESERVE: 0 },
          entries: [{ _id: TRANSACTION_ID, date: DAY, type: 'OUT', quantity: 10, customerName: `BIS# ${number}` }],
        },
      ],
    },
  ),
});

export const transactionsPaths: Paths = {
  '/api/transactions': {
    get: endpoint({
      tag: 'Transactions',
      id: 'listTransactions',
      summary: 'List transactions, grouped by item',
      who: VIEW,
      costCenter: true,
      about: `
One group per active item, latest activity first. Pages count **items**, not transactions.

- \`entries\` has only the 2 newest matching entries. \`matchCount\` says how many there are. Get them all from \`GET /api/items/{id}/transactions\`.
- With \`type\`, \`from\` or \`to\`, only items with matching entries are listed, and only those entries are shown and counted.
- \`summary\` adds up the matching entries on **every** page. Opening balances count here.`,
      params: [
        query('search', 'Words to find in the item ID, description, brand or a customer name. Every word must match.'),
        query('type', 'Only this type of entry.', oneOf(['IN', 'OUT', 'RESERVE', 'ADJUST'])),
        dayQuery('from', 'First day.'),
        dayQuery('to', 'Last day, included.'),
        ...itemFilters,
        itemSort('latest activity first'),
        ...pageQueries(10, 50),
      ],
      responses: {
        200: json(
          'One page of items with their latest entries.',
          obj({
            groups: list(obj({ item: ref('Item'), entries: list(ref('Entry')), matchCount: int() })),
            summary: obj({ in: int(), out: int(), reserve: int(), adjust: int('Net change made by physical counts. Can be negative.') }),
            page: int(),
            limit: int(),
            total: int('Matching items on every page.'),
            totalPages: int(),
          }),
          {
            groups: [{ item: listedItem, entries: [entry, openingEntry], matchCount: 2 }],
            summary: { in: 50, out: 10, reserve: 0, adjust: 0 },
            page: 1,
            limit: 10,
            total: 1,
            totalPages: 1,
          },
        ),
      },
      errors: {
        400: {
          'Bad type': 'Transaction type must be IN, OUT, RESERVE or ADJUST',
          'Bad date': 'From date is not a valid date',
          'From is after To': 'The From date must be on or before the To date',
          ...filterErrors,
        },
      },
    }),
    post: endpoint({
      tag: 'Transactions',
      id: 'createTransaction',
      summary: 'Add a transaction',
      who: ADD,
      costCenter: true,
      about: `
Saves one entry and updates the item's balance.

| \`type\` | Effect |
|---|---|
| \`IN\` | Adds stock |
| \`OUT\` | Removes stock |
| \`RESERVE\` | Holds stock for a customer. It is deducted now, then confirmed out or cancelled later |

- A past date is fine: every later balance is worked out again.
- **An \`OUT\` larger than the balance is allowed**, and makes the balance negative. Warn the user yourself.
- \`neededBy\` and \`notes\` are kept only for \`RESERVE\`.
- \`customerName\` is saved in uppercase.

For several items at once, use the Slips endpoints.`,
      body: jsonBody(
        input(
          {
            itemId: id("The item's `_id`, **not** `ITM-00012`."),
            date: dateString('`YYYY-MM-DD`'),
            type: oneOf(['IN', 'OUT', 'RESERVE']),
            quantity: int(undefined, { minimum: 1 }),
            customerName: str(undefined, { maxLength: 120 }),
            neededBy: dateString('`RESERVE` only. `YYYY-MM-DD`'),
            notes: str('`RESERVE` only. Cut at 300 characters.'),
          },
          ['itemId', 'date', 'type', 'quantity'],
        ),
        {
          'Stock out': { itemId: ITEM_ID, date: '2026-12-23', type: 'OUT', quantity: 10, customerName: 'Sample Customer' },
          'Stock in': { itemId: ITEM_ID, date: '2026-12-23', type: 'IN', quantity: 20 },
          Reservation: {
            itemId: ITEM_ID,
            date: '2026-12-23',
            type: 'RESERVE',
            quantity: 5,
            customerName: 'Sample Customer',
            neededBy: '2026-12-28',
            notes: 'Will pick up in the afternoon',
          },
        },
      ),
      responses: { 201: json('The saved entry, and the item with its new balance.', saved, { transaction, item: savedItem }) },
      errors: {
        400: {
          'Item is not an ID': 'Item is not valid',
          'Bad date': 'Date is not a valid date',
          'Bad type': 'Choose IN, OUT or RESERVE',
          'Bad quantity': 'Quantity must be a whole number of at least 1',
        },
        404: noItem,
        409: archived,
      },
    }),
  },
  '/api/transactions/bis': {
    get: endpoint({
      tag: 'Transactions',
      id: 'listBis',
      summary: 'Find the items on a BIS',
      who: VIEW,
      costCenter: true,
      about: 'Every active item with an entry whose customer name mentions this BIS number, such as `BIS# 10001` or `BIS-10001`. An unknown number gives an empty list, not a 404.',
      params: [query('number', 'The BIS number. `10001` and `BIS-10001` both work.', undefined, { required: true, example: '10001' })],
      responses: slipItems('The items on the BIS, in the order they were first entered.', '10001'),
      errors: { 400: { 'Not a number': 'Enter the BIS number, digits only (e.g. 92479)' } },
    }),
  },
  '/api/transactions/brr': {
    get: endpoint({
      tag: 'Transactions',
      id: 'listBrr',
      summary: 'Find the items on a receiving report',
      who: VIEW,
      costCenter: true,
      about: 'Every active item on the saved receiving report(s) with this Ref. No. Batch Out slips aren\'t searched. If the number was saved more than once, every one is included. An unknown number gives an empty list, not a 404.',
      params: [query('number', 'The Ref. No. `20001` and `BRR 20001` both work.', undefined, { required: true, example: '20001' })],
      responses: {
        200: json(
          'The items on the receiving report.',
          obj({ number: str(), items: list(ref('ItemOnSlip')) }),
          {
            number: '20001',
            items: [
              {
                item: { ...itemName, balance: 40 },
                totals: { IN: 20, OUT: 0, RESERVE: 0 },
                entries: [{ _id: TRANSACTION_ID, date: DAY, type: 'IN', quantity: 20, customerName: 'SAMPLE SUPPLIER - No. 20001' }],
              },
            ],
          },
        ),
      },
      errors: { 400: { 'Not a number': 'Enter the BRR number, digits only (e.g. 46954)' } },
    }),
  },
  '/api/transactions/reservations': {
    get: endpoint({
      tag: 'Transactions',
      id: 'listReservations',
      summary: 'List pending reservations',
      who: ADD,
      costCenter: true,
      about: 'Soonest needed first, and those without a needed-by date last. At most 500, with no pages. `counts` follow `search` but not `due`, so they can label the due filter.',
      params: [
        query('search', 'Words to find in the item ID, description, brand or customer name. Every word must match.'),
        query('due', '`upcoming` includes those without a needed-by date.', oneOf(['overdue', 'today', 'upcoming'])),
      ],
      responses: {
        200: json(
          'The pending reservations.',
          obj({ reservations: list(ref('Reservation')), counts: obj({ all: int(), overdue: int(), today: int(), upcoming: int() }), today: day("The server's today.") }),
          { reservations: [reservation], counts: { all: 1, overdue: 0, today: 1, upcoming: 0 }, today: DAY },
        ),
      },
      errors: { 400: { 'Bad due value': 'Due must be overdue, today or upcoming' } },
    }),
  },
  '/api/transactions/reservations/count': {
    get: endpoint({
      tag: 'Transactions',
      id: 'reservationCounts',
      summary: 'Count pending reservations',
      who: ADD,
      costCenter: true,
      about: 'For the badge in the sidebar. `overdue` ones are also counted in `pending`.',
      responses: { 200: json('The counts.', obj({ pending: int(), overdue: int() }), { pending: 5, overdue: 1 }) },
    }),
  },
  '/api/transactions/adjust/preview': {
    get: endpoint({
      tag: 'Transactions',
      id: 'adjustPreview',
      summary: 'Preview a physical count',
      who: 'Admins only.',
      costCenter: true,
      about: `
What the system says was in stock at the end of a day, to compare with a real count. Saves nothing.

Reserved stock is still on the shelf, so the count to expect is \`systemBalance + reserved\`.`,
      params: [
        query('itemId', "The item's `_id`.", undefined, { required: true, example: ITEM_ID }),
        dayQuery('date', 'The day of the count. Left out: today. Not in the future.'),
      ],
      responses: {
        200: json('What the system has.', obj({ date: day(), systemBalance: int(), reserved: int('Quantity in pending reservations.') }), {
          date: DAY,
          systemBalance: 40,
          reserved: 5,
        }),
      },
      errors: {
        400: {
          'Item is not an ID': 'Item is not valid',
          'Bad date': 'Count date is not a valid date',
          'Date in the future': 'The count date can’t be in the future',
        },
        404: noItem,
        409: archived,
      },
    }),
  },
  '/api/transactions/adjust': {
    post: endpoint({
      tag: 'Transactions',
      id: 'adjustToCount',
      summary: 'Set a balance to a physical count',
      who: 'Admins only.',
      costCenter: true,
      about: `
Saves an \`ADJUST\` entry that corrects the balance to what was really counted that day.

**Count everything on the shelf, reserved stock too.** The new balance is \`countedQuantity\` less pending reservations. Example: the system says 40 with 5 reserved, so 45 should be on the shelf. You count 43: the adjustment is -2 and the balance becomes 38.

If the count matches, no entry is saved. It only goes in the Activity log as verified, and the answer is 200 instead of 201.

A count can't be edited later. Roll it back and enter it again.`,
      body: jsonBody(
        input(
          {
            itemId: id("The item's `_id`."),
            date: dateString('The day of the count, `YYYY-MM-DD`. Left out: today. Not in the future.'),
            countedQuantity: int(undefined, { minimum: 0 }),
            notes: str('Cut at 300 characters.'),
          },
          ['itemId', 'countedQuantity'],
        ),
        { 'A count': { itemId: ITEM_ID, date: '2026-12-23', countedQuantity: 43, notes: 'Year-end count' } },
      ),
      responses: {
        200: json(
          'The count matches. Nothing was saved.',
          obj({ verified: bool(), transaction: { type: 'null' }, item: ref('SavedItem') }),
          { verified: true, transaction: null, item: savedItem },
        ),
        201: json(
          'The balance was corrected.',
          obj({ verified: bool(), transaction: ref('SavedTransaction'), item: ref('SavedItem') }),
          {
            verified: false,
            transaction: { ...transaction, type: 'ADJUST', quantity: 2, countedQuantity: 43, adjustment: -2, customerName: '', notes: 'Year-end count', endingBalance: 38 },
            item: { ...savedItem, balance: 38, transactionCount: 4, lastTransactionType: 'ADJUST' },
          },
        ),
      },
      errors: {
        400: {
          'Item is not an ID': 'Item is not valid',
          'Bad count': 'Physical count must be a whole number (0 or more)',
          'Bad date': 'Count date is not a valid date',
          'Date in the future': 'The count date can’t be in the future',
        },
        404: noItem,
        409: archived,
      },
    }),
  },
  '/api/transactions/{id}': {
    get: endpoint({
      tag: 'Transactions',
      id: 'getTransaction',
      summary: "Get one transaction's details",
      who: VIEW,
      costCenter: true,
      about: `
The details panel: the entry, its item, and who recorded it.

- \`receiving\`: the slip it came from, or null.
- \`transfer\`: both sides of the stock transfer it belongs to, or null. \`partner\` is the item on the other side.`,
      params: [idParam],
      responses: {
        200: jsonExamples(
          'The transaction.',
          obj({
            transaction: ref('TransactionDetails'),
            receiving: orNull(
              obj(
                {
                  kind: oneOf(['IN', 'OUT']),
                  reportNo: str(),
                  receivedBy: str(),
                  releasedBy: str(),
                  unit: oneOf(UNITS),
                  lineCount: int('Lines on the slip.'),
                },
                ['receivedBy', 'releasedBy', 'unit'],
              ),
            ),
            transfer: orNull(
              obj({
                fromCostCenter: costCenter,
                toCostCenter: costCenter,
                reference: str(),
                notes: str(),
                side: oneOf(['OUT', 'IN'], 'Which side this entry is.'),
                outQuantity: int(),
                inQuantity: int(),
                partner: orNull(ref('ItemRef')),
              }),
            ),
          }),
          (() => {
            const details = {
              ...entry,
              isBalanceForwarded: false,
              item: { ...itemRef, costCenter: 'servitek' },
              createdBy: { _id: USER_ID, userId: 'sample.clerk', name: 'Sample Clerk', role: 'warehouse' },
              createdAt: NOW,
            };
            return {
              'On its own': { transaction: details, receiving: null, transfer: null },
              'From a batch out slip': {
                transaction: { ...details, customerName: 'SAMPLE CUSTOMER - No. 30001' },
                receiving: { kind: 'OUT', reportNo: '30001', receivedBy: '', releasedBy: 'SAMPLE STAFF', unit: 'pcs', lineCount: 3 },
                transfer: null,
              },
              'Part of a stock transfer': {
                transaction: { ...details, customerName: 'TRANSFER TO CARLOTA - No. 40001', transfer: '6720a1b2c3d4e5f601234540' },
                receiving: null,
                transfer: {
                  fromCostCenter: 'servitek',
                  toCostCenter: 'carlota',
                  reference: '40001',
                  notes: '',
                  side: 'OUT',
                  outQuantity: 10,
                  inQuantity: 10,
                  partner: { ...itemName, _id: OTHER_ITEM_ID, itemId: 'ITM-00034' },
                },
              },
            };
          })(),
        ),
      },
      errors: { 400: badId, 404: noTransaction },
    }),
    patch: endpoint({
      tag: 'Transactions',
      id: 'updateTransaction',
      summary: 'Correct a transaction',
      who: '`editTransactions`, plus `addTransactions` or `viewTransactions`',
      costCenter: true,
      about: `
Send only what changes. Later balances are worked out again. If nothing really changed, nothing is saved and \`item\` is null.

**What can change depends on the entry:**

| Entry | Can change | Can't change |
|---|---|---|
| \`IN\` or \`OUT\` | \`date\`, \`quantity\`, \`customerName\`, \`type\` (\`IN\` or \`OUT\`) | |
| \`RESERVE\` | \`date\`, \`quantity\`, \`customerName\`, \`neededBy\`, \`notes\` | \`type\`: release or cancel it instead |
| On a slip | \`quantity\` (the slip's line too), \`customerName\` | \`date\`: move the whole slip. \`type\` |
| Stock transfer | \`date\` (both sides), \`quantity\` (this side only), \`customerName\` | \`type\` |
| Balance forwarded | \`date\`, no later than the item's first other entry | The amount: use \`PATCH /api/items/{id}\` |
| \`ADJUST\` | Nothing | Roll it back and count again |`,
      params: [idParam],
      body: jsonBody(
        input({
          date: dateString('`YYYY-MM-DD`'),
          type: oneOf(['IN', 'OUT']),
          quantity: int(undefined, { minimum: 1 }),
          customerName: str('Cut at 120 characters.'),
          neededBy: orNull(dateString('`YYYY-MM-DD`'), 'Reservations only. null removes it.'),
          notes: str('Reservations only. Cut at 300 characters.'),
        }),
        { 'Fix the quantity': { quantity: 12 }, 'Fix the date and customer': { date: '2026-12-22', customerName: 'Sample Customer' }, 'Move a reservation': { neededBy: '2026-12-30' } },
      ),
      responses: {
        200: jsonExamples(
          'The entry after the change.',
          obj({ transaction: ref('SavedTransaction'), item: orNull(ref('SavedItem'), 'The item with its new balance. null when nothing changed.') }),
          {
            Changed: { transaction: { ...transaction, quantity: 12, endingBalance: 38 }, item: { ...savedItem, balance: 38 } },
            'Nothing changed': { transaction, item: null },
          },
        ),
      },
      errors: {
        400: {
          ...badId,
          'Bad date': 'Date is not a valid date',
          'Bad quantity': 'Quantity must be a whole number of at least 1',
          'Balance forwarded: not only the date':
            'Only the date of the balance forwarded can change here. Change its amount with Edit Item on the Items page.',
          'Balance forwarded: date too late': "The balance forwarded date can't be after the item's first transaction (12/05/2026).",
          'Type to or from RESERVE': 'The type can only change between IN and OUT. Use Confirm out or Cancel for reservations.',
          'Reservation fields on another type': 'Needed-by date and notes are only for pending reservations',
          'Date of a slip entry': 'This entry is on a receiving report, so its date follows the slip. Use Change slip date to move the whole slip.',
          'Type of a slip entry': 'This entry is on a receiving report, so its type follows the slip. Roll it back and add it again to change it.',
          'Type of a transfer entry': 'Stock transfer entries keep their OUT / IN type. Roll it back and transfer again instead.',
        },
        404: noTransaction,
        409: { 'A physical count': 'A physical count can’t be edited. Roll it back and enter the count again.', ...archived, ...otherSideErrors },
      },
    }),
    delete: endpoint({
      tag: 'Transactions',
      id: 'cancelReservation',
      summary: 'Cancel a reservation',
      who: ADD,
      costCenter: true,
      about: 'Deletes a **pending reservation** and puts the stock back. Any other entry is refused: use `POST /api/transactions/{id}/rollback` for those. Only the Activity log remembers it.',
      params: [idParam],
      responses: { 200: json('Cancelled. The item has its stock back.', onlyItem, { item: { ...savedItem, balance: 50 } }) },
      errors: { 400: badId, 404: noTransaction, 409: notAReservation },
    }),
  },
  '/api/transactions/{id}/release': {
    post: endpoint({
      tag: 'Transactions',
      id: 'releaseReservation',
      summary: 'Confirm a reservation is out',
      who: ADD,
      costCenter: true,
      about: `
The customer picked it up. The \`RESERVE\` entry becomes \`OUT\`, dated the day the stock left.

The balance today stays the same, because reserving already deducted it.`,
      params: [idParam],
      body: jsonBody(
        input({ date: dateString('The day it left, `YYYY-MM-DD`. Left out: today.') }),
        { 'Left on a certain day': { date: '2026-12-23' }, 'Left today': {} },
        false,
      ),
      responses: {
        200: json('The entry is now `OUT`.', saved, { transaction: { ...transaction, neededBy: DAY, releasedAt: NOW, releasedBy: USER_ID }, item: savedItem }),
      },
      errors: { 400: { ...badId, 'Bad date': 'Release date is not a valid date' }, 404: noTransaction, 409: notAReservation },
    }),
  },
  '/api/transactions/{id}/rollback': {
    post: endpoint({
      tag: 'Transactions',
      id: 'rollbackTransaction',
      summary: 'Roll back a transaction',
      who: '`rollbackTransactions`, plus `addTransactions` or `viewTransactions`',
      costCenter: true,
      about: `
**Permanently removes** the entry, as if it was never recorded, and works out every balance again. Only the Activity log remembers it. No body is needed.

- **On a slip:** its line comes off the slip. A slip with no lines left is deleted.
- **Stock transfer:** the other side goes too, so the other cost center's stock also changes.
- **Balance forwarded:** can't be rolled back. Change it with \`PATCH /api/items/{id}\`.`,
      params: [idParam],
      responses: { 200: json('Removed. The item has its new balance.', onlyItem, { item: { ...savedItem, balance: 50, transactionCount: 1 } }) },
      errors: {
        400: badId,
        404: noTransaction,
        409: {
          'The balance forwarded': 'The balance forwarded can only be changed with Edit Item on the Items page.',
          ...archived,
          ...otherSideErrors,
        },
      },
    }),
  },
};

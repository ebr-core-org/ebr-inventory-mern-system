import { bool, endpoint, id, input, int, json, jsonBody, jsonExamples, list, obj, oneOf, orNull, path, query, ref, str, time, type Paths, type Schema } from './helpers';
import { LINE_LIMIT, UNITS } from './schemas';
import { DAY, ITEM_ID, NOW, OTHER_ITEM_ID, OTHER_TRANSACTION_ID, SLIP_ID, TRANSACTION_ID, USER_ID } from './samples';

const who = '`addTransactions`';

const slip = {
  _id: SLIP_ID,
  costCenter: 'servitek',
  kind: 'IN',
  reportNo: '20001',
  date: DAY,
  customerName: 'SAMPLE SUPPLIER',
  receivedBy: 'SAMPLE STAFF',
  releasedBy: '',
  lines: [
    { item: ITEM_ID, quantity: 20, unit: 'pcs', transaction: TRANSACTION_ID },
    { item: OTHER_ITEM_ID, quantity: 5, unit: 'sets', transaction: OTHER_TRANSACTION_ID },
  ],
  createdBy: USER_ID,
  createdAt: NOW,
  updatedAt: NOW,
  __v: 0,
};

const slipBody = (person: 'receivedBy' | 'releasedBy', reportNo: string, customerName: string): Schema =>
  jsonBody(
    input(
      {
        date: str('`YYYY-MM-DD`', { format: 'date' }),
        reportNo: str('Ref. No.: the number printed on the slip, 1 to 12 digits. Can be left out.'),
        customerName: str('Saved in uppercase. Cut at 120 characters.'),
        [person]: str('Saved in uppercase. Cut at 80 characters.'),
        lines: {
          ...list(input({ itemId: id("The item's `_id`, **not** `ITM-00012`."), quantity: int(undefined, { minimum: 1 }), unit: oneOf(UNITS, 'Default: `pcs`.') }, ['itemId', 'quantity'])),
          minItems: 1,
          maxItems: LINE_LIMIT,
        },
        allowDuplicate: bool('True: save it even though this Ref. No. was saved before.'),
      },
      ['date', 'lines'],
    ),
    {
      'Two items': {
        date: '2026-12-23',
        reportNo,
        customerName,
        [person]: 'Sample Staff',
        lines: [
          { itemId: ITEM_ID, quantity: 20, unit: 'pcs' },
          { itemId: OTHER_ITEM_ID, quantity: 5, unit: 'sets' },
        ],
      },
    },
  );

const conflicts = (name: string, reportNo: string) =>
  jsonExamples(
    "Valid, but it clashes with what's already saved. Check `code` to tell them apart.",
    obj({ message: str(), code: oneOf(['DUPLICATE_REPORT']), savedAt: time('When the earlier slip was saved.') }, ['code', 'savedAt']),
    {
      'Ref. No. saved before': {
        code: 'DUPLICATE_REPORT',
        savedAt: '2026-12-20T03:00:00.000Z',
        message: `${name} No. ${reportNo} was already saved. Saving it again moves its items a second time.`,
      },
      'An item is archived': { message: 'Line 2: ITM-00034 is archived. Restore it on the Items page first.' },
    },
  );
const slipErrors = {
  400: {
    'Bad date': 'Date is not a valid date',
    'Ref. No. is not a number': 'Ref. No.: type only the number printed on the slip (e.g. 46954)',
    'No lines': 'Enter at least one quantity and item',
    'Too many lines': `A slip has at most ${LINE_LIMIT} lines`,
    'Bad unit': `Line 1: unit must be one of ${UNITS.join(', ')}`,
    'Item is not an ID': 'Line 1: item is not valid',
    'Bad quantity': 'Line 1: quantity must be a whole number of at least 1',
  },
  404: { 'Item not in this cost center': 'Line 2: item not found' },
};
const savedSlip = obj({
  report: ref('Slip'),
  customerName: str('The customer name put on every transaction: the name and the Ref. No.'),
  totalQuantity: int(),
});
const howItWorks = (type: string) => `
All lines are saved together or not at all, up to ${LINE_LIMIT}. Each one becomes its own \`${type}\` transaction and updates its item's balance.

**Same Ref. No. twice:** the first try answers 409 with \`code: "DUPLICATE_REPORT"\`. Ask the user, then send the same body again with \`allowDuplicate: true\`. Saving it again moves the stock a second time. Receiving reports and Batch Out slips are numbered separately.`;

export const receivingPaths: Paths = {
  '/api/receiving-reports/check': {
    get: endpoint({
      tag: 'Slips',
      id: 'checkReportNo',
      summary: 'Check if a Ref. No. was saved before',
      who,
      costCenter: true,
      about: 'Lets the form warn before saving. It looks only in this cost center and at one kind of slip. An empty `reportNo` gives null.',
      params: [
        query('reportNo', 'The Ref. No., digits only.', undefined, { example: '20001' }),
        query('kind', '`IN`: receiving reports. `OUT`: Batch Out slips.', oneOf(['IN', 'OUT'], undefined)),
      ],
      responses: {
        200: jsonExamples('When it was last saved, or null.', obj({ existing: orNull(obj({ savedAt: time() })) }), {
          'Saved before': { existing: { savedAt: '2026-12-20T03:00:00.000Z' } },
          'Not used yet': { existing: null },
        }),
      },
    }),
  },
  '/api/receiving-reports': {
    post: endpoint({
      tag: 'Slips',
      id: 'createReceivingReport',
      summary: 'Save a receiving report (stock in)',
      who,
      costCenter: true,
      about: `Saves a Bodega Receiving Report (BRR).\n${howItWorks('IN')}`,
      body: slipBody('receivedBy', '20001', 'Sample Supplier'),
      responses: {
        201: json('The saved slip.', savedSlip, { report: slip, customerName: 'SAMPLE SUPPLIER - No. 20001', totalQuantity: 25 }),
        409: conflicts('Receiving report', '20001'),
      },
      errors: slipErrors,
    }),
  },
  '/api/receiving-reports/out': {
    post: endpoint({
      tag: 'Slips',
      id: 'createBatchOut',
      summary: 'Save a Batch Out slip (stock out)',
      who,
      costCenter: true,
      about: `Saves a Batch Out slip. It works like a receiving report, but takes stock out and uses \`releasedBy\` instead of \`receivedBy\`. A balance can go below 0.\n${howItWorks('OUT')}`,
      body: slipBody('releasedBy', '30001', 'Sample Customer'),
      responses: {
        201: json('The saved slip.', savedSlip, {
          report: { ...slip, kind: 'OUT', reportNo: '30001', customerName: 'SAMPLE CUSTOMER', receivedBy: '', releasedBy: 'SAMPLE STAFF' },
          customerName: 'SAMPLE CUSTOMER - No. 30001',
          totalQuantity: 25,
        }),
        409: conflicts('Batch out', '30001'),
      },
      errors: slipErrors,
    }),
  },
  '/api/receiving-reports/by-transaction/{transactionId}/date': {
    patch: endpoint({
      tag: 'Slips',
      id: 'updateSlipDate',
      summary: 'Move a whole slip to another date',
      who: 'Admins only.',
      costCenter: true,
      about: `
Changes the date of a slip and of **every** transaction on it, then works out the balances again. Works for receiving reports and Batch Out slips.

Find the slip with any one of its transactions. A single slip entry's date can't be changed on its own.`,
      params: [path('transactionId', 'The `_id` of any transaction on the slip.', TRANSACTION_ID)],
      body: jsonBody(input({ date: str('The new day, `YYYY-MM-DD`.', { format: 'date' }) }, ['date']), { 'Move it': { date: '2026-12-23' } }),
      responses: {
        200: json('The slip. `changed` is false when it already had that date.', obj({ report: ref('Slip'), changed: bool() }), { report: slip, changed: true }),
      },
      errors: {
        400: { 'Not a valid ID': 'Transaction is not valid', 'Bad date': 'Date is not a valid date' },
        404: { 'Not on a slip, or in another cost center': 'This transaction is not on a slip' },
        409: { 'An item is archived': 'ITM-00012 is archived. Restore it on the Items page first.' },
      },
    }),
  },
};

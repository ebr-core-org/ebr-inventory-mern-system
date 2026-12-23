import { endpoint, id, input, int, json, jsonBody, list, obj, ref, str, type Paths } from './helpers';
import { LINE_LIMIT, costCenter } from './schemas';
import { DAY, ITEM_ID, NOW, OTHER_ITEM_ID, OTHER_TRANSACTION_ID, TRANSACTION_ID, TRANSFER_ID, USER_ID } from './samples';

export const transfersPaths: Paths = {
  '/api/transfers': {
    post: endpoint({
      tag: 'Transfers',
      id: 'createTransfer',
      summary: 'Move stock to another cost center',
      who: '`addTransactions`, for two cost centers they are assigned to (admins: any two)',
      about: `
Each line saves two linked transactions: an \`OUT\` in the From cost center and an \`IN\` in the To cost center. All lines are saved together or not at all, up to ${LINE_LIMIT}.

- **\`X-Cost-Center\` is ignored here.** The body names both cost centers.
- **Each side needs its own item.** The same product has a different \`_id\` in each cost center, and this never creates the missing one. Add it there first.
- The quantities can differ, such as 1 box out and 12 pcs in. When they're the same, send only \`quantity\`.
- To undo a line, roll back either of its transactions. The other one goes too.`,
      body: jsonBody(
        input(
          {
            fromCostCenter: costCenter,
            toCostCenter: costCenter,
            date: str('`YYYY-MM-DD`', { format: 'date' }),
            reference: str('Slip number, 1 to 12 digits. Can be left out.'),
            notes: str('Cut at 300 characters.'),
            lines: {
              ...list(
                input(
                  {
                    fromItemId: id('`_id` of the item in the From cost center.'),
                    toItemId: id('`_id` of the item in the To cost center.'),
                    outQuantity: int('Taken out. Left out: `quantity`.', { minimum: 1 }),
                    inQuantity: int('Added. Left out: `quantity`.', { minimum: 1 }),
                    quantity: int('The same amount on both sides.', { minimum: 1 }),
                  },
                  ['fromItemId', 'toItemId'],
                ),
              ),
              minItems: 1,
              maxItems: LINE_LIMIT,
            },
          },
          ['fromCostCenter', 'toCostCenter', 'date', 'lines'],
        ),
        {
          'Same quantity on both sides': {
            fromCostCenter: 'servitek',
            toCostCenter: 'carlota',
            date: '2026-12-23',
            reference: '40001',
            lines: [{ fromItemId: ITEM_ID, toItemId: OTHER_ITEM_ID, quantity: 10 }],
          },
          '1 box out, 12 pieces in': {
            fromCostCenter: 'servitek',
            toCostCenter: 'carlota',
            date: '2026-12-23',
            notes: 'Opened the box',
            lines: [{ fromItemId: ITEM_ID, toItemId: OTHER_ITEM_ID, outQuantity: 1, inQuantity: 12 }],
          },
        },
      ),
      responses: {
        201: json('The saved transfer, with the transactions it made.', obj({ transfer: ref('Transfer') }), {
          transfer: {
            _id: TRANSFER_ID,
            fromCostCenter: 'servitek',
            toCostCenter: 'carlota',
            date: DAY,
            reference: '40001',
            notes: '',
            lines: [
              { fromItem: ITEM_ID, toItem: OTHER_ITEM_ID, outQuantity: 10, inQuantity: 10, outTransaction: TRANSACTION_ID, inTransaction: OTHER_TRANSACTION_ID },
            ],
            createdBy: USER_ID,
            createdAt: NOW,
            updatedAt: NOW,
            __v: 0,
          },
        }),
      },
      errors: {
        400: {
          'Cost center missing or unknown': 'Choose the From and To cost centers',
          'Same cost center twice': 'From and To must be different cost centers',
          'Bad date': 'Date is not a valid date',
          'Reference is not a number': 'Reference no.: type only the number (e.g. 1234)',
          'No lines': 'Enter at least one item to transfer',
          'Too many lines': `A transfer has at most ${LINE_LIMIT} lines`,
          'Item is not an ID': 'Line 1: From item is not valid',
          'Bad quantity': 'Line 1: quantity out must be a whole number of at least 1',
        },
        403: { "A cost center that isn't theirs": "You can only transfer between cost centers you're assigned to" },
        404: { 'Item in another cost center': "Line 1: the To item isn't in Carlota" },
        409: { 'An item is archived': 'Line 1: ITM-00034 is archived. Restore it on the Items page first.' },
      },
    }),
  },
};

import { day, endpoint, id, int, jsonExamples, list, obj, oneOf, orNull, ref, str, time, type Paths } from './helpers';
import { DAY, NOW, TRANSACTION_ID, itemName } from './samples';

const schema = obj({
  date: day('Today.'),
  stock: orNull(
    obj({
      items: int('Active items.'),
      outOfStock: orNull(int(), 'Balance is exactly 0. null without a permission that shows stock.'),
      lowStock: orNull(int(), '`0 < balance <= lowStockThreshold`. null without a permission that shows stock.'),
    }),
  ),
  today: orNull(obj({ in: int(), out: int() }), "Today's quantities. Reservations and opening balances don't count."),
  reservations: orNull(obj({ pending: int(), overdue: int(), dueToday: int() })),
  recent: orNull(
    list(
      obj(
        { _id: id(), item: ref('ItemRef'), date: day(), type: oneOf(['IN', 'OUT', 'RESERVE', 'ADJUST']), quantity: int(), customerName: str(), createdAt: time() },
        ['customerName'],
      ),
    ),
    'The 6 entries saved last, newest first.',
  ),
});
const { typeDesign: _typeDesign, ...shortItem } = itemName;

export const dashboardPaths: Paths = {
  '/api/dashboard': {
    get: endpoint({
      tag: 'Dashboard',
      id: 'dashboard',
      summary: "Get the home page's numbers",
      who: 'Anyone signed in. Parts they may not see are `null`.',
      costCenter: true,
      about: `
Each part is included only for users who can see that data elsewhere. Check for \`null\` before reading one.

| Part | Needs any of |
|---|---|
| \`stock.items\` | \`viewItems\`, or any permission in the next row |
| \`stock.outOfStock\`, \`stock.lowStock\` | \`addTransactions\`, \`viewItemStock\`, \`viewDailyReport\`, \`viewTransactionReport\` |
| \`today\` | \`addTransactions\`, \`viewTransactionReport\` |
| \`reservations\`, \`recent\` | \`addTransactions\` |`,
      responses: {
        200: jsonExamples('The numbers for the cost center.', schema, {
          'Can add transactions': {
            date: DAY,
            stock: { items: 1800, outOfStock: 120, lowStock: 35 },
            today: { in: 60, out: 42 },
            reservations: { pending: 5, overdue: 1, dueToday: 2 },
            recent: [{ _id: TRANSACTION_ID, item: shortItem, date: DAY, type: 'OUT', quantity: 10, customerName: 'SAMPLE CUSTOMER', createdAt: NOW }],
          },
          'Can only view items': { date: DAY, stock: { items: 1800, outOfStock: null, lowStock: null }, today: null, reservations: null, recent: null },
        }),
      },
    }),
  },
};

import { dayQuery, endpoint, id, int, json, list, obj, oneOf, pageQueries, query, ref, repeatable, str, type Paths } from './helpers';
import { AUDIT_ID, ITEM_ID, NOW, TRANSACTION_ID, USER_ID } from './samples';

const TYPES = ['login', 'failed_login', 'item', 'transaction', 'report', 'user'];
const who = 'Admins only.';

export const auditPaths: Paths = {
  '/api/audit': {
    get: endpoint({
      tag: 'Activity log',
      id: 'listAuditLog',
      summary: 'List what users did',
      who,
      about: `
Newest first, for **every** cost center together. Entries can't be changed or deleted, and disappear by themselves after 30 days.

\`users\` lists every account, for the page's user filter. It isn't limited to the users in \`entries\`.`,
      params: [
        repeatable('type', 'Only these kinds of activity.', oneOf(TYPES)),
        repeatable('user', 'Only what these users did, by `_id`.'),
        dayQuery('from', 'First day.'),
        dayQuery('to', 'Last day, included.'),
        query('search', 'Words to find in what was changed (an item ID or code), the user\'s name or the username. Every word must match.'),
        ...pageQueries(50, 100),
      ],
      responses: {
        200: json(
          'One page of activity.',
          obj({
            entries: list(ref('AuditEntry')),
            users: list(obj({ _id: id(), userId: str(), name: str() })),
            page: int(),
            limit: int(),
            total: int('Matching entries on every page.'),
            totalPages: int(),
          }),
          {
            entries: [
              {
                _id: AUDIT_ID,
                at: NOW,
                action: 'transaction.create',
                actor: { user: USER_ID, userId: 'sample.clerk', name: 'Sample Clerk', role: 'warehouse' },
                target: { type: 'item', id: ITEM_ID, label: 'ITM-00012 · 2.25-17 TUBE · SAMPLE BRAND · TUBE' },
                costCenter: 'servitek',
                details: { transactionId: TRANSACTION_ID, date: '2026-12-23T00:00:00.000Z', type: 'OUT', quantity: 10, customerName: 'SAMPLE CUSTOMER' },
                ip: '127.0.0.1',
                userAgent: 'Mozilla/5.0',
              },
              {
                _id: '6720a1b2c3d4e5f601234561',
                at: '2026-12-23T02:00:00.000Z',
                action: 'auth.login_failed',
                details: { userId: 'sample.clerk', reason: 'wrong_password' },
                ip: '127.0.0.1',
                userAgent: 'Mozilla/5.0',
              },
            ],
            users: [{ _id: USER_ID, userId: 'sample.clerk', name: 'Sample Clerk' }],
            page: 1,
            limit: 50,
            total: 2,
            totalPages: 1,
          },
        ),
      },
      errors: {
        400: {
          'Unknown type': 'Unknown activity type: stock',
          'User is not an ID': 'User is not valid',
          'Bad date': 'From date is not a valid date',
        },
      },
    }),
  },
  '/api/audit/facets': {
    get: endpoint({
      tag: 'Activity log',
      id: 'listAuditFacets',
      summary: 'Get the Activity filter choices',
      who,
      about: 'The choices for the filter dropdown, each with how many entries it has. The counts cover the whole log and ignore other filters. `value` is what to send as `type` or `user` to `GET /api/audit`.',
      responses: {
        200: json(
          'The choices.',
          obj({
            types: list(obj({ value: oneOf(TYPES), label: str(), count: int() })),
            users: list(obj({ value: id(), label: str(), count: int() }), 'Users with at least one entry.'),
          }),
          {
            types: [
              { value: 'login', label: 'Logins and logouts', count: 48 },
              { value: 'failed_login', label: 'Failed logins', count: 3 },
              { value: 'item', label: 'Items', count: 21 },
              { value: 'transaction', label: 'Transactions', count: 160 },
              { value: 'report', label: 'Reports', count: 12 },
              { value: 'user', label: 'Users', count: 2 },
            ],
            users: [{ value: USER_ID, label: 'Sample Clerk (sample.clerk)', count: 246 }],
          },
        ),
      },
    }),
  },
};

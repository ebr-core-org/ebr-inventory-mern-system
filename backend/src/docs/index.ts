import { COST_CENTERS, COST_CENTER_VALUES } from '../config/costCenters';
import { PERMISSIONS, ROLE_DEFAULTS } from '../config/permissions';
import { jsonExamples, ref, type Paths } from './helpers';
import { schemas } from './schemas';
import { auditPaths } from './audit.docs';
import { authPaths } from './auth.docs';
import { dashboardPaths } from './dashboard.docs';
import { eventsPaths } from './events.docs';
import { healthPaths } from './health.docs';
import { itemsPaths } from './items.docs';
import { pricelistPaths } from './pricelist.docs';
import { receivingPaths } from './receiving.docs';
import { reportsPaths } from './reports.docs';
import { transactionsPaths } from './transactions.docs';
import { transfersPaths } from './transfers.docs';
import { usersPaths } from './users.docs';

// The API docs, as one OpenAPI document: shown at /api/docs in development (mount.ts). Each group of
// endpoints has its own file, named after its route file. Adding or changing an endpoint? Update its
// file too: test/unit/docs.test.ts fails when a route has no docs.

const rolesWith = (permission: string) =>
  Object.keys(ROLE_DEFAULTS).filter((role) => role === 'admin' || (ROLE_DEFAULTS[role] as string[]).includes(permission));

const description = `
API of the EBR Inventory system. These docs exist in **development only**.

## Getting started
1. Start the backend and the frontend, then sign in to the app at \`http://localhost:5173\`.
2. Come back here. This page uses the same sign-in cookie, so there's nothing to copy or paste.
3. Open an endpoint, press **Try it out**, then **Execute**.

**Only \`GET\` requests can be executed here.** The others change data, and development uses the shared staging database. Test those in the app.
\`GET\` requests never change stock, but the Excel exports add an entry to the Activity log.

## Good to know
Click one to open it.

<details><summary><b>Signing in</b></summary>

\`POST /api/auth/login\` sets an \`ebr_token\` cookie that scripts can't read. The browser sends it with every request, for 8 hours unless \`JWT_EXPIRES_IN\` says otherwise. From code, use \`credentials: 'include'\`.

</details>

<details><summary><b>Cost centers</b></summary>

Each cost center (warehouse or branch) has its own items and transactions. Pick one with the \`X-Cost-Center\` header:

| Value | Name |
|---|---|
${COST_CENTERS.map(({ value, label }) => `| \`${value}\` | ${label} |`).join('\n')}

Without the header, admins get \`servitek\` and everyone else gets the first cost center assigned to them.

</details>

<details><summary><b>Permissions</b></summary>

Admins can do everything. Other users have the permissions ticked on their account. Each role starts with these:

| Permission | What it allows | Roles that start with it |
|---|---|---|
${PERMISSIONS.map(({ value, label }) => `| \`${value}\` | ${label.replace(/^Allow user to /, '').replace(/^./, (c) => c.toUpperCase())} | ${rolesWith(value).join(', ')} |`).join('\n')}

</details>

<details><summary><b>Dates</b></summary>

Send calendar days as \`YYYY-MM-DD\`. They come back as midnight UTC (\`2026-12-23T00:00:00.000Z\`): read only the date part, or a time zone can move it a day. "Today" is the server's day (Manila time on the live site).

</details>

<details><summary><b>Errors</b></summary>

Every error is JSON with a \`message\` that can be shown to the user:

\`\`\`json
{ "message": "Item not found" }
\`\`\`

| Status | Meaning |
|---|---|
| 400 | Something in the request is missing or not valid (including a body that isn't valid JSON) |
| 401 | Not signed in, or the session ended |
| 403 | Signed in, but not allowed |
| 404 | It doesn't exist, or it's in another cost center |
| 409 | Valid, but it clashes with what's saved (a duplicate, an archived item) |
| 413 | The body is too big: over 100 KB of JSON, or over 25 MB for the Excel import |
| 429 | Too many wrong passwords |
| 500 | A bug or a database problem. In production the message is always "Internal server error" |

</details>

<details><summary><b>Balances</b></summary>

An item's balance is worked out from its ledger: balance forwarded first, then every entry by date. \`IN\` adds, \`OUT\` and \`RESERVE\` deduct, and \`ADJUST\` (a physical count) sets it. Adding, editing or removing an entry works out every later balance again. Balances can go below 0.

</details>
`.trim();

const paths: Paths = {
  ...healthPaths,
  ...authPaths,
  ...usersPaths,
  ...itemsPaths,
  ...transactionsPaths,
  ...receivingPaths,
  ...transfersPaths,
  ...reportsPaths,
  ...pricelistPaths,
  ...dashboardPaths,
  ...auditPaths,
  ...eventsPaths,
};

export const openApiDocument = {
  openapi: '3.1.0',
  info: { title: 'EBR Inventory API', version: '1.0.0', description },
  // Relative, so "Try it out" uses the port the page was opened from (5173 or 5000).
  servers: [{ url: '/', description: 'This server' }],
  security: [{ session: [] }],
  tags: [
    { name: 'Health', description: 'Is the API up?' },
    { name: 'Sign-in', description: 'Sign in, sign out and who is signed in.' },
    { name: 'Users', description: 'User management. Admins only.' },
    { name: 'Items', description: 'The Items page: list, add, edit, archive, import and export.' },
    { name: 'Pricelist', description: "Each cost center's prices for its items." },
    { name: 'Transactions', description: 'Stock in and out, reservations, corrections and physical counts.' },
    { name: 'Slips', description: 'Receiving reports (BRR) and Batch Out slips: several items saved at once.' },
    { name: 'Transfers', description: 'Move stock between two cost centers.' },
    { name: 'Reports', description: 'Daily, warehouse, transaction, stockcard and reconcile reports, on screen and as Excel.' },
    { name: 'Dashboard', description: "The home page's numbers." },
    { name: 'Activity log', description: 'Who did what, and when. Admins only. Kept for 30 days.' },
    { name: 'Live updates', description: 'Pushes changes to every open browser.' },
  ],
  paths,
  components: {
    securitySchemes: {
      session: { type: 'apiKey', in: 'cookie', name: 'ebr_token', description: 'Set by `POST /api/auth/login`.' },
    },
    parameters: {
      CostCenter: {
        name: 'X-Cost-Center',
        in: 'header',
        description: "The cost center to work on. Left out: `servitek` for admins, your first cost center for everyone else.",
        schema: { type: 'string', enum: COST_CENTER_VALUES },
      },
    },
    responses: {
      NotSignedIn: jsonExamples('Not signed in. Sign in again.', ref('Error'), {
        'No session, or the account is disabled': { message: 'Not signed in' },
        'Session expired': { message: 'Session expired, please sign in again' },
        'Signed out on another computer': { message: 'Session ended, please sign in again' },
      }),
    },
    schemas,
  },
};

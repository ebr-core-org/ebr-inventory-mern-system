<<<<<<< HEAD
# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

EBR Inventory: a multi-warehouse stock ledger that replaced an Excel workbook. Express 5 + Mongoose API in `backend/`, React 19 + Vite app in `frontend/`. They are two separate npm packages with no root `package.json`, so run every npm command inside one of them. Node 22.

`docs/TESTING.md` is the main developer guide (tests, TypeScript, security headers, API docs, releases). `docs/milestones/2026-12-16-milestone-1.md` maps every feature to its code and tests.

## Commands

| Task | Where | Command |
|---|---|---|
| Dev server | backend | `npm run dev` (port 5000) |
| Dev server | frontend | `npm run dev` (port 5173, proxies `/api` to 5000; override with `API_PROXY_TARGET`) |
| Type check | both | `npm run typecheck` (in backend: the app, then the tests) |
| Lint | frontend only | `npm run lint` |
| All tests | both | `npm test` |
| Unit / integration only | backend | `npm run test:unit` / `npm run test:integration` |
| One test file | both | `npx vitest run test/unit/services/ledger.test.ts` |
| Tests by name | both | `npx vitest run <file> -t "part of the name"` |
| Production build | both | `npm run build` |

Backend unit tests need no database. Integration tests start an in-memory MongoDB replica set and run one file at a time, because all files share it.

CI runs the type check, tests and build in both packages, plus frontend lint. `.githooks/pre-push` runs the fast subset once enabled with `git config core.hooksPath .githooks`.

## Real databases

- Local development (`backend/.env`) uses the **shared staging database**, not a private one. `npm run dev` connects to it, so writes made through the running app are visible to others.
- `backend/scripts/*.ts` change real data. Never run one unless asked. Most preview by default and need `--apply` or `--confirm` to write, but the `migrate-*` and `seed-admin` scripts write immediately. Read the header comment first.
- Tests never read `.env` (`test/setup/env.ts` overrides it). In integration tests, connect only through `test/helpers/db.ts`, which refuses non-local hosts.

## Architecture

### Cost center = warehouse

The code, API and database say **cost center** (`costCenter`, `X-Cost-Center`); the UI and user-facing messages say **warehouse**. What the UI calls a cost center is `WAREHOUSE_GROUPS` in `frontend/src/utils/costCenters.ts`, which only groups the sidebar and is unknown to the server. Keep new user-facing text on "warehouse".

Almost all data is scoped to one cost center:

- The frontend's `CostCenterProvider` sets the current one, and `api/client.ts` sends it as `X-Cost-Center` on every request. Switching remounts the page (`key={costCenter}` in `AppLayout`), which re-fetches everything.
- The backend's `resolveCostCenter` middleware checks access and sets `req.costCenter`. Item queries must filter by it. Transactions have no cost center of their own; they get it through their item. Something in another cost center is answered with 404.
- Stock transfers are the exception: the body names both sides, so the route doesn't use `resolveCostCenter`.

### The stock ledger

`Transaction` entries are the source of truth. `Item.balance`, `transactionCount`, `lastTransaction*` and each entry's `endingBalance` are derived: **never set them directly**. After any change to an item's entries, call `recalculateItem(itemId, session)` (`services/balance.service.ts`), which re-walks the whole ledger so back-dated entries stay correct.

- Order: balance forwarded first, then `date`, then `_id` (`Transaction.LEDGER_ORDER`).
- `IN` adds. `OUT` and `RESERVE` deduct. `ADJUST` (a physical count) sets the balance to the count less pending reservations. The rules live in the pure function `walkLedger`.
- Balances may go negative on purpose.
- A reservation becomes `OUT` when released, or is deleted when cancelled.
- Slips (`ReceivingReport`: BRR for `IN`, Batch Out for `OUT`) and `StockTransfer` documents point to the transactions they created. Editing or rolling back an entry must keep its slip or its other transfer leg in step.

### Shape of a write

Controllers hold the request logic; there is no separate repository layer. Every stock change follows the pattern in `createTransaction` (`controllers/transactions.controller.ts`):

1. Validate with the helpers in `utils/parse.ts` and throw `HttpError(status, message)`. Express 5 forwards async errors to `errorHandler`, and the message is shown to the user.
2. Inside `mongoose.connection.transaction`, change the entries, write the audit entry with `record(req, ..., session)`, then call `recalculateItem`. Pass `session` to every operation and await them one at a time: a MongoDB transaction can't run operations in parallel.
3. After the commit, broadcast the change (`announce` / `announceIn`) so other browsers re-fetch.

`AuditLog` is append-only (the model rejects updates and deletes) and expires after 30 days. A new action must be added to its `ACTIONS` list.

### Live updates

`services/events.service.ts` keeps Server-Sent Events connections in memory, so the app assumes a single API process. Events are filtered by permission and cost center. In the frontend, `useLiveUpdates` shares one connection per tab, and pages respond by re-fetching. `X-Client-Id` lets a tab ignore its own saves.

### Permissions

Users have a role plus individually ticked permissions; admins can do everything. Routes enforce them with `requirePermission(...)` (any of the listed ones) or `requireRole('admin')`. The frontend mirrors this with `PermissionRoute` and `can()`.

### Rules that exist in both apps

Permissions, role defaults, cost centers, item ID parsing, sorts, the "No brand" value, slip limits and units are duplicated in `backend/src` and `frontend/src/utils`. Change both sides together: `backend/test/unit/contract.test.ts` fails when they differ.

A new warehouse goes in backend `config/costCenters.ts`, and in the frontend's `COST_CENTERS`, `COST_CENTER_MARKS` and `WAREHOUSE_GROUPS` plus the `CostCenter` type in `api/types.ts`.

### Dates

Calendar days are stored as UTC midnight and sent as `YYYY-MM-DD`. Use `parseDay()` and `today()` from `utils/parse.ts`; "today" is the server's local day (Asia/Manila in production and in tests). Timestamps such as `createdAt` are ordinary instants.

### Frontend

- No state or data-fetching library: React context for auth, cost center and theme, plus `useState` / `useEffect` with typed functions in `src/api/`.
- List pages keep search, filters, sort and page in the URL (`utils/params.ts`, `utils/filters.ts`, `utils/sorts.ts`). `rememberedViews.ts` restores them when the user comes back.
- Plain CSS files next to their components. Use only the variables in `styles/tokens.css`, which has the light and dark themes.

### Production

One container: Express serves the API and the built frontend on the same port. Render runs `main` and is deployed by hand.

## Changes that need a matching change

- **An endpoint:** update its docs in `backend/src/docs/<name>.docs.ts` and add a call in `test/integration/docs-responses.test.ts`. `docs.test.ts` fails for undocumented routes. Use made-up sample data only.
- **A response's fields:** update `frontend/src/api/types.ts` and `backend/src/docs/schemas.ts`.
- **A new outside service** (CDN, font, API): add its address to the CSP in `backend/src/config/security.ts`. The Vite dev server doesn't send these headers, so check on the built app at port 5000.

## TypeScript conventions

- Backend files are CommonJS. Models and other single-export modules use `export =`, so import them with a default import (`import Item from '../models/Item'`) and destructure extras afterwards (`const { ACTIVE } = Item`).
- Backend test files load the app with `createRequire`, never `import`, typed as `require('...') as typeof import('...')`. Otherwise mongoose and the models load twice.
- Some comments still name `.js` / `.jsx` files from before the TypeScript move; the files are now `.ts` / `.tsx`.

## Git workflow

- Feature branches start from `staging` and merge into `staging`. Only `staging` may merge into `main` (enforced by CI), using a merge commit, never a squash.
- Work test-first: write a failing test, make it pass, then tidy up.
- `/create-pr <base> <branch>` and `/pr-description` are project skills. PR descriptions use simple English and have no "Generated with" footer.
=======
# EBR Inventory System

Express + MongoDB API in `backend/`, React app in `frontend/`, both TypeScript. Read `docs/TESTING.md` before writing tests.

## Strict TDD: follow this for every change in behaviour

1. **Red.** Write the test first. Run it, and show the developer the test and its failure. It must fail because the behaviour is missing, not because of a typo or a broken setup.
2. **Stop.** End your turn and wait for the developer's OK on the test. Don't write app code before that, however small the change.
3. **Green.** Make the smallest change in app code that passes. Don't touch the approved test.
4. **Refactor** while everything stays green, then run all tests in each package you changed.

A bug fix starts with a test that reproduces the bug. Refactors, comments, styles and docs need no failing test: say so, and keep the existing tests unchanged.

## Never fake a pass

- Never edit, delete, skip or loosen an existing test to make it pass. If a test looks wrong or the rules changed, stop, explain why, and ask.
- Never write code that only fits the tested values, or that detects it is being tested.
- Don't mock the code being tested. In the backend, use the in-memory database; in the frontend, fake only the API (MSW).
- Never use `git push --no-verify`, turn off a check, or change `tdd/`, CI, lint rules, hooks or test setup without asking first.
- Never add the labels `test-change-approved` or `tdd-exempt`. Tell the developer what needs approval and why.
- Report results as they are, with the output. If you didn't run something or it fails, say so.

## Commands

- `npm test`, `npm run lint` and `npm run typecheck`, in `backend/` and `frontend/`
- One file: `npx vitest run path/to/file.test.ts`
- `node tdd/check.mjs` from the repo root, after committing: the check that pull requests into `staging` must pass

## Branches

Feature branches start from `staging`, and pull requests go into `staging`. Only `staging` merges into `main`, with a merge commit.
>>>>>>> origin/staging

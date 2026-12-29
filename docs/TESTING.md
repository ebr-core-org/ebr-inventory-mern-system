# Testing

We work test-first: write a test that fails, make it pass with the smallest change, then tidy up. Tests never touch the real databases.

## Quick start

```sh
git config core.hooksPath .githooks   # once per clone: run the fast tests before every push

cd backend  && npm install && npm test   # all backend tests (~30 s)
cd frontend && npm install && npm test   # all frontend tests (~5 s)
```

| Command | Where | What it runs |
|---|---|---|
| `npm test` | backend | unit + integration |
| `npm run test:unit` | backend | unit tests only (about 1 s, no database). Includes the contract test |
| `npm run test:integration` | backend | the HTTP API against an in-memory MongoDB |
| `npm run test:watch` | both | re-runs tests as you save |
| `npm run test:cov` | backend | all tests + coverage (open `backend/coverage/index.html`) |
| `npm test` | frontend | utils, modules and components in a simulated browser |

Run a single file with `npx vitest run path/to/file.test.ts`, or only the tests whose name matches with `-t "part of the name"`.

## The databases are safe

- **Production** (`ebr_inventory`, Render) and **staging** (`ebr_inventory_staging`, your `backend/.env`) are never used by tests.
- `backend/test/setup/env.ts` replaces `MONGO_URI` and the other settings before the app loads, so the values in `.env` are never read.
- The integration tests start a **throwaway in-memory MongoDB** (`mongodb-memory-server`). It needs no setup and is deleted when the run ends.
- `backend/test/helpers/db.ts` **refuses to connect to anything but localhost**. Always connect through it (`db.connect(inject('mongoUri'))`), never with `mongoose.connect` directly.
- Frontend tests fake the API with MSW. A request that a test doesn't answer **fails the test**, so nothing can reach a server.

## Where tests go

| Kind | Location | Use it for |
|---|---|---|
| Backend unit | `backend/test/unit/**` (mirrors `src/`) | Pure logic: parsers, the ledger walk (`walkLedger`), permissions, Excel helpers |
| Backend integration | `backend/test/integration/*.test.ts` | A feature over HTTP: request → database → response, with real transactions |
| Contract | `backend/test/unit/contract.test.ts` | Rules that exist in both apps (permissions, cost centers, sorts, item IDs, limits) |
| Frontend | next to the file: `src/**/X.test.ts(x)` | Utils and modules (`*.test.ts`), screens (`*.test.tsx`) |

### Backend integration test pattern

```js
import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const db = require('../helpers/db');
const { createUser } = require('../helpers/factories');
const { as } = require('../helpers/api');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(() => db.clearDb());

it('saves an IN', async () => {
  const clerk = await createUser({ permissions: ['addTransactions'] }); // servitek by default
  const res = await as(clerk).post('/api/transactions', { /* ... */ });
  expect(res.status).toBe(201);
});
```

- `as(user, costCenter)` signs requests in as `user`. The optional cost center is sent as `X-Cost-Center`.
- `createUser({ role: 'admin', costCenters: undefined })` makes an admin.
- To fix "today", use `vi.useFakeTimers({ toFake: ['Date'] })` and `vi.setSystemTime(...)`. Tests run in Manila time.

### Frontend component test pattern

```jsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/server'

server.use(http.get('/api/items/search', () => HttpResponse.json({ items: [] })))
render(<MyComponent />)
await userEvent.setup().click(screen.getByRole('button', { name: 'Save' }))
```

Find elements the way a user would: by role, label or text, not by CSS class.

## The red-green loop

1. **Red.** Write a test for the behaviour you want, or for the bug you're fixing. Run it and watch it fail for the right reason.
2. **Green.** Make the smallest change that passes it.
3. **Refactor.** Clean up while all tests stay green.

When changing code that has no tests yet, first write tests that pin down what it does **today** (characterization tests). Then change it.

**Check that a new test bites:** break the code on purpose (flip a condition, drop a line), confirm the test goes red, and undo the break. Several tests in this repo were strengthened this way.

For a known bug that isn't fixed yet, `it.fails(...)` documents it and keeps the run green. When the bug is fixed, the test starts "unexpectedly passing": remove `.fails` then.

## Strict TDD

AI tools (and people in a hurry) sometimes make tests pass by weakening the tests. These checks make that hard to do unseen.

| Check | Where | What it refuses |
|---|---|---|
| Lint | `npm run lint` in both packages | `.only`, `.skip`, `.todo`, tests without `expect`, `expect(true)`, commented-out tests, `it.fails` without a comment saying why |
| Red | "TDD check" on PRs into `staging` | Code changes where no new test fails on the old code |
| Green | same | A changed test file that fails, doesn't run or skips a test |
| Old tests | same | An existing test, hook, helper or list that was edited or removed, a new mock in an existing test file, or an old test that fails on the new code |
| Guards | same | Changes to the test setup and helpers, CI, lint rules, hooks or `tdd/` itself |

Adding tests to an existing file is always fine. Changes to comments, types, styles and docs need no failing test.

**When the check is right but so are you**, one of us adds a label to the PR on GitHub (your own PR is fine). Read what the check lists first:

- `test-change-approved`: the listed test or guard changes are on purpose, for example because the feature's rules changed.
- `tdd-exempt`: the code changed but there is nothing new to test, for example a refactor.

**Only a person adds these labels, never an AI.** A new push removes both, so an approval only covers what you looked at.

Run it yourself with `node tdd/check.mjs` from the repo root, after committing. It compares your branch with `origin/staging`, in throwaway copies. The check's own tests: `node --test tdd/*.test.mjs .claude/hooks/*.test.mjs`.

**While Claude Code works**, two more things apply to everyone who opens this repo with it:

- `CLAUDE.md` tells it to write the test, show it failing, and wait for your OK before it writes the code.
- A hook (`.claude/hooks/tdd-guard.mjs`) asks you before it changes an existing test or a guard, and refuses `--no-verify` and the approval labels. Adding tests needs no question. When it asks, read what it wants to change before you say yes.

It can't catch everything: a weak new test, or code written to fit only the tested values, still needs a person to read it.

## Mutation testing

Coverage says which lines ran, not whether a test would notice a mistake in them. `npm run test:mutation` (in `backend/`, 1-2 minutes) makes small breaks in the stock balance, permission and parsing rules, one at a time, and runs the tests on each. A break that no test notices has "survived": read it, and add a test if it could be a real mistake. Some can't be: changing a label's text, for example.

- Open `backend/reports/mutation/mutation.html` to see each survivor in the code.
- On GitHub, "Mutation report" runs on PRs that touch those rules or the backend tests. It is a report and doesn't block merging.
- The first score (December 2026) was 85%: 215 of 254 breaks were noticed.
- The contract test can't run here (Stryker's copy of `backend/` has no frontend next to it), so survivors in the permission labels and role lists may still be caught by `npm test`.
- To cover another file, add it to `backend/stryker.config.mjs` and its tests to `backend/vitest.mutation.config.mjs`.

## Before you push

- The **pre-push hook** runs the type check (`npm run typecheck`) in both packages, the backend unit tests and the frontend tests, which takes a few seconds. If they fail, the push stops. `git push --no-verify` skips the hook in an emergency; CI still runs everything.
- **CI** (GitHub Actions, `.github/workflows/test.yml`) runs on every PR and push to `staging` or `main`:
  - backend: lint (tests only), type check, all tests with coverage
  - frontend: lint, type check, tests, build

## Security headers

- `backend/src/config/security.ts` (Helmet) sets the security headers on every response, including a Content-Security-Policy (CSP): the list of places the page may load scripts, styles, fonts and images from, and send data to. `backend/test/integration/security-headers.test.ts` checks them.
- **Adding an outside service** (a CDN, analytics, another font or API)? Add its address to the CSP in the same PR, or browsers will refuse it.
- **Check CSP changes on the built app**, not `npm run dev` in `frontend/`: the Vite dev server doesn't send these headers. Run `npm run build` in `frontend/`, start the backend, open its port (http://localhost:5000) with DevTools open, and look for CSP messages in the Console.
- The CSP is **report-only** for now (`CSP_REPORT_ONLY` in `security.ts`): browsers report what it would block to Sentry but block nothing. After 2 weeks without unexpected reports, it's switched to blocking (see the milestone checklist).
- HSTS (always use HTTPS) and `upgrade-insecure-requests` are only sent when `NODE_ENV=production`, because Safari applies them to `http://localhost`.

## API docs

The API docs (Swagger) list every endpoint: who can call it, what to send, and sample JSON for each answer. They exist in **development only**; the live site answers 404.

- **Open them:** run the backend and the frontend, sign in, then go to http://localhost:5173/api/docs.
- **"Try it out" works for `GET` only**, because development uses the shared staging database. The setting is `supportedSubmitMethods` in `backend/src/docs/mount.ts`.
- **Added or changed an endpoint? Update its docs in the same PR.** Each route file has its own docs file, e.g. `routes/items.routes.ts` → `docs/items.docs.ts`. Response fields used in several places are in `docs/schemas.ts`, and the made-up sample data is in `docs/samples.ts`. Never put real customers, users or stock there.
- `backend/test/unit/docs.test.ts` fails when a route has no docs, or when a sample doesn't match its documented fields.
- `backend/test/integration/docs-responses.test.ts` calls the real API and fails when a response has a field the docs don't mention, or lacks one they promise. Add a call there for each new endpoint. Nothing checks descriptions, request bodies or error messages, so read those over yourself.

## TypeScript

The code is TypeScript: the app, its tests and `backend/scripts/`. The only JavaScript left is the tool configs (`frontend/vite.config.js`, `vitest.config.js`, `eslint.config.js` and `backend/vitest.config.mjs`). Neither package allows `.js` files any more (no `allowJs`), so new code is `.ts`/`.tsx`.

- Every `.ts`/`.tsx` file is type-checked, in strict mode.
- `npm run typecheck` (in `backend/` or `frontend/`) runs `tsc`, which only checks and never writes files. Vite still builds the frontend.
- A conversion PR renames files and adds types, with **no logic changes**. Refactors go in their own PR.
- If a type is unclear, use `any` with a `// TODO(ts)` comment rather than changing runtime code to please the compiler.
- `frontend/src/api/types.ts` describes what the API sends back (from the backend's models and controllers). When a backend response changes, update it in the same PR.
- Backend: production runs compiled JavaScript. `npm run build` (`tsconfig.build.json`) compiles `server.ts` and `src/` into `backend/dist/`, the Dockerfile runs `node backend/dist/server.js`, and a type error stops the build. Locally, `npm run dev` and the scripts in `backend/scripts/` run the sources with `tsx`, so `.ts` files work without building. Tests run the sources too: they load the app with Node's own `require` (`createRequire`), and `test/setup/typescript.ts` registers tsx's require hook so that can read `.ts` files. A `.ts` test types what it requires with `typeof import`, e.g. `const Item = require('../../src/models/Item') as typeof import('../../src/models/Item')`. Keep loading the app through `require`, never `import`: the helpers load it the same way, and both must share one copy of mongoose and the models. Tests are checked by `test/tsconfig.json` (`module: Preserve`, because vitest runs them as ES modules), which `npm run typecheck` runs after the app's own check.
- Backend `.ts` files stay CommonJS, because the tests load them with `require`: export with `export =`, and keep a model's extras on the model, e.g. `export = Object.assign(mongoose.model('Item', itemSchema), { ACTIVE, DEFAULT_CATEGORIES })`. That compiles to the same `module.exports` as before. From another `.ts` file, use a default import (`import Item from '../models/Item'`); named imports from an `export =` module don't compile.

## Branches and releases

- The flow is **feature → `staging` → `main`**. PRs into `main` must come from `staging` (`enforce-staging.yml`).
- Feature PRs into `staging` may be **squash** merged. **`staging` ↔ `main` PRs use "Create a merge commit"**, never squash: squashing loses the shared history and causes conflicts on the next sync.
- Never delete `staging` or `main`. Delete feature branches once their PR is merged.
- Production on Render runs `main` and is deployed by hand. **Take a `mongodump` before deploying** any release that changes `backend/src`.
- Scripts in `backend/scripts/` change real data. Run them only on purpose, against the database you mean (staging first), through their `npm run` name or `npx tsx scripts/<name>.ts`. Test them the same way as the rest: `backend/test/integration/convert-brr-to-batch-out.test.ts` is an example.

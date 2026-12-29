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

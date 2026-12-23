# Swagger API docs: design

**Status:** approved and built on 2026-12-23

## Intent

Interactive API docs with detailed instructions and sample JSON responses for every endpoint.
The readers are the project's two developers.

## Decided

- The docs are **development only**. They are never served on the live site.
- **"Try it out" works for `GET` only.** Development uses the remote staging database, so executing a
  `POST`, `PATCH` or `DELETE` would change its data. Every endpoint is still fully documented.
  Changing this later is one setting (`supportedSubmitMethods`).
- **Docs live in their own files** (approach A below).

## Goals

- All 60 endpoints in the 11 route files are documented. Each has:
  - what it does, and when to use it
  - who may call it (role or permission) and whether it uses the `X-Cost-Center` header
  - its parameters and body: required or optional, allowed values, limits
  - the rules that aren't obvious from the fields, and its side effects
  - a sample JSON success response, and samples of the errors it can return
- Excel exports, the Excel import and the live-updates stream are documented as what they really
  send or receive, not as JSON responses.
- Samples use made-up data, never real customers, users or stock.

## Non-goals

- No change to how any existing endpoint behaves.
- No docs on the live site, and no public or client-facing docs.
- No generated client code, and no rewrite of input validation.

## Approaches

- **A. Separate TypeScript docs files, one per route group (recommended).** Route files stay short and
  the samples are easy to edit. Changing an endpoint means editing a second file.
- **B. YAML comments above each route (`swagger-jsdoc`).** Docs sit beside the route, but would bury the
  route files, and YAML indentation mistakes are hard to spot.
- **C. Generate from validation schemas.** Ruled out: the controllers check inputs by hand, so this
  would mean rewriting working code.

## Design

- **Files:** `backend/src/docs/`, with one file per route group, a shared file (errors, sign-in cookie,
  cost center header, common schemas) and an index that joins them into one OpenAPI 3 document.
- **Page:** `http://localhost:5173/api/docs`, with the raw document at `/api/docs.json`. Port 5173 is the Vite
  dev server, which already passes `/api` requests to the backend on port 5000, so both must be running.
  The document uses relative addresses, so "Try it out" stays on whichever port the page was opened from.
- **Development only:** both routes are added only when `NODE_ENV` is exactly `development`. In
  production they return the normal 404. `swagger-ui-express` is a dev dependency, loaded only inside that check, because the
  Docker image removes dev dependencies.
- **Signing in:** sign in through the app first. The docs page then uses the same `ebr_token` cookie.
- **Security headers:** the docs page gets its own CSP that allows Swagger's inline styles and doesn't
  report to Sentry. The CSP for the rest of the app stays the same, so the report-only check isn't affected.
- **Accuracy:** content is written from the controllers, models and existing tests.

## Tests

- Every route in the app is documented, and every documented endpoint exists.
- Every operation has a description and a success response, and every JSON response has a sample.
- The document is valid OpenAPI.
- The docs are served in development and return 404 in production.

- Real API responses have the documented fields, with none missing or extra (added while building).

The tests don't check descriptions, request bodies or the wording of errors, so update the docs file
when changing an endpoint.

## Also included

- A short "API docs" section in `docs/TESTING.md`: how to open the docs and add an endpoint.
- Tick "Swagger API documentation" in the milestone 1 checklist when the work is done.

## Known limit

`vite.config.js` allows ngrok and Cloudflare tunnels to a development machine. While one is open, anyone
with its link can read the docs. API data still needs a sign-in.

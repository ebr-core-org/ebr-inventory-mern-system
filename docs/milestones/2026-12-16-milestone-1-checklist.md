# Milestone 1: Feature checklist

Checked items are built. Unchecked items are still to be implemented.
For details on each feature, see [2026-12-16-milestone-1.md](2026-12-16-milestone-1.md).

## 1. Login and sessions

- [x] FR-1.1 Sign in with user ID and password
- [x] FR-1.2 Session cookie and sign out
- [x] FR-1.3 Login blocked after repeated failures
- [x] FR-1.4 Same response whether or not the user exists
- [x] FR-1.5 Disabled accounts lose access

## 2. Users, roles and permissions

- [x] FR-2.1 User roles (Admin, Warehouse, Encoder, Accounting, Sales)
- [x] FR-2.2 List, create, enable and disable users
- [x] FR-2.3 Per-user permissions
- [x] FR-2.4 Warehouses assigned per user

## 3. Warehouses

- [x] FR-3.1 Five warehouses with separate data
- [x] FR-3.2 Switch between warehouses

## 4. Item management

- [x] FR-4.1 Add an item with opening balance and low-stock threshold
- [x] FR-4.2 Permanent item ID (ITM-00001)
- [x] FR-4.3 No duplicate items
- [x] FR-4.4 Similar item suggestions
- [x] FR-4.5 Preset lists for category, type and brand
- [x] FR-4.6 Edit, archive and restore items
- [x] FR-4.7 Mark and unmark a balance as correct
- [x] FR-4.8 Bulk archive, restore, mark and unmark
- [x] FR-4.9 Items page search, filters, sorting and pages
- [x] FR-4.10 Excel import and undo
- [x] FR-4.11 Excel export

## 5. Transactions

- [x] FR-5.1 IN, OUT, RESERVE and ADJUST types
- [x] FR-5.2 Add a transaction by code or item ID
- [x] FR-5.3 Automatic running balance
- [x] FR-5.4 Transactions page
- [x] FR-5.5 Edit or roll back an entry
- [x] FR-5.6 Adjust to Count (physical count)

## 6. Reservations

- [x] FR-6.1 Reserve stock for a customer
- [x] FR-6.2 Reservations page and sidebar badge
- [x] FR-6.3 Confirm out or cancel a reservation

## 7. Batch slips

- [x] FR-7.1 Bodega Receiving Report (BRR)
- [x] FR-7.2 Batch Out slip
- [x] FR-7.3 Warning for a slip number saved before
- [x] FR-7.4 Move a whole slip to another date

## 8. Stock transfers

- [x] FR-8.1 Move stock between warehouses
- [x] FR-8.2 Both sides of a transfer stay in step

## 9. BIS and BRR lookup

- [x] FR-9.1 Look up by BIS number
- [x] FR-9.2 Look up a BRR slip by Ref. No.

## 10. Reports

- [x] FR-10.1 Daily Report
- [x] FR-10.2 Transaction Report
- [x] FR-10.3 Stockcard export
- [x] FR-10.4 Reconcile
- [x] FR-10.5 Daily Report sorting

## 11. Dashboard

- [x] FR-11.1 Dashboard

## 12. Audit trail

- [x] FR-12.1 Detailed action logging
- [x] FR-12.2 Unchangeable log kept for 30 days
- [x] FR-12.3 Activity page filters

## 13. Real-time updates

- [x] FR-13.1 Live updates on other PCs
- [x] FR-13.2 Updates only to the right people

## Non-functional requirements

- [x] NFR-1 Data integrity (MongoDB transactions)
- [x] NFR-2 Clock check
- [x] NFR-3 Structured request logs
- [x] NFR-4 Health check and status page
- [x] NFR-5 One server with a Dockerfile
- [x] NFR-6 Data migration scripts
- [x] NFR-7 Usability (remembered views, copy buttons, confirm dialogs, print layouts)

## Built beyond the requirements

- [x] Sales role
- [x] Dark mode
- [x] Error monitoring with Sentry
- [x] Phone and tablet layout
- [x] TypeScript migration
- [x] Automated tests and CI
- [x] Pre-push test check
- [x] Staging-to-main branch rule
- [x] Maintenance scripts (delete archived items, BRR to Batch Out, re-date opening balances)
- [x] "No brand" filter and new brands
- [x] Admin unlock for accounts locked out by wrong passwords (PR #95)

## To be implemented

- [x] User login block attempt issue
- [x] End sessions on the server at sign-out (signing out ends the user's sessions on every computer)
- [x] Security headers (Helmet; the CSP is report-only for now)
- [x] Swagger API documentation (development only, at `/api/docs`; see "API docs" in `docs/TESTING.md`)
- [x] Add time to last transaction date
- [ ] Group warehouses by its cost center
- [ ] Turn on CSP blocking: 2 weeks after the security-headers release, if Sentry shows no unexpected CSP reports (set `CSP_REPORT_ONLY` to `false` in `backend/src/config/security.ts`)
- [x] Trust proxy setting for per-IP login limits (PR #94; after release, check the live Activity log shows real IPs)
- [ ] Fixed JWT signing algorithm and secret strength check
- [ ] Tests for preset lists, reservations page, audit log rules and Activity filters
- [ ] Tests for bulk restore/mark/unmark, export contents, BIS/BRR lookups and dashboard per permission
- [ ] Update the outline: add the Sales role (FR-2.1) and mark FR-10.5 done

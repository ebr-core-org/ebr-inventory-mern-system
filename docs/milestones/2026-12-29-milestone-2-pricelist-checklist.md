# Milestone 2: Pricelist checklist

Checked items are built. Unchecked items are still to be implemented.
For details on each phase, see [2026-12-29-milestone-2-pricelist.md](2026-12-29-milestone-2-pricelist.md).
The FR and NFR numbers here are the Pricelist outline's, not milestone 1's.

## Phase 0: Preparation

- [x] Current Excel pricelist received (never commit it: this repository is public)

## Phase 1: Purchaser role and permissions

- [x] Purchaser role
- [x] `viewPricelist`, `editPrices` and `viewPriceHistory` permissions
- [x] Permissions can be ticked per account on User management

## Phase 2: Price records and reading them

- [ ] Price fields on the `Item` model, and the `PriceHistory` model
- [ ] `GET /api/pricelist` with search, filters and pages
- [ ] `GET /api/pricelist/:id` with stock and prices in every warehouse

## Phase 3: Pricelist page and Price details panel

- [ ] Pricelist page and sidebar link
- [ ] Price details panel
- [ ] Peso format
- [ ] Compared with the wireframe

## Phase 4: Edit price

- [ ] `PATCH /api/pricelist/:id`
- [ ] Edit price panel
- [ ] Other warehouses can be ticked, and get only the changed fields
- [ ] Price history record and Activity entry for each warehouse that changed
- [ ] Live updates in every warehouse that carries the product
- [ ] Message when someone else changed the price first, with nothing saved in any warehouse
- [ ] Renamed items keep their price

## Phase 5: Price history

- [ ] `GET /api/pricelist/:id/history`
- [ ] Price history page
- [ ] Compared with the wireframe

## Phase 6: Price on the Items page

- [ ] Price column with the SRP / Wholesale (DLP) switch

## Phase 7: First prices and release

- [ ] Price import script, with a preview
- [ ] Backup made by `delete-archived-items.ts` includes prices
- [ ] Script that gives existing accounts `viewPricelist`
- [ ] Speed checked with about 14,000 items
- [ ] Checked in Chrome and Edge, light and dark
- [ ] Released to `main`, prices imported, permission script run

## Functional requirements

Tick a requirement when its last phase is done.

- [ ] FR-1.1 Fleet price, wholesale price and SRP for each item (Phases 2, 3)
- [ ] FR-1.2 Specific users can edit prices (Phases 1, 4)
- [ ] FR-1.3 Specific users can view price history (Phases 1, 5)
- [ ] FR-1.4 Clicking a row opens Price details (Phase 3)
- [ ] FR-1.5 Price details shows the item and stock from all warehouses (Phases 2, 3)
- [ ] FR-1.6 Part of the inventory system, opened from the sidebar, same item records (Phases 2, 3)
- [ ] FR-1.7 Pricelist columns (Phases 2, 3)
- [ ] FR-1.8 Price on the Items page, SRP or Wholesale (DLP) (Phase 6)
- [ ] FR-1.9 A price update shows on that warehouse's Pricelist and Items pages (Phases 4, 6)
- [ ] FR-1.10 Search and filter (Phases 2, 3)
- [ ] FR-1.11 Pages, item count, Previous and Next (Phases 2, 3)
- [ ] FR-1.12 Purchasers edit, other users only view (Phases 1, 4)
- [ ] FR-1.13 Edit price panel (Phase 4)
- [ ] FR-1.14 Update price saves, Cancel discards (Phase 4)
- [ ] FR-1.15 Price details shows all prices, promo, fitment, and every warehouse's stock and prices, with a stock total (Phase 3)
- [ ] FR-1.16 Price history page (Phase 5)
- [ ] FR-1.17 Each price update adds a history record (Phase 4)

## Non-functional requirements

- [ ] NFR-1.1 The server checks who may change a price (Phases 1, 4)
- [ ] NFR-1.2 Price history only for allowed users (Phases 1, 5)
- [ ] NFR-1.3 List, search and filters load within 3 seconds (Phases 2, 7)
- [ ] NFR-1.4 A saved price shows everywhere within 5 seconds (Phases 4, 6)
- [ ] NFR-1.5 Valid amounts only, saved completely or not at all (Phase 4)
- [ ] NFR-1.6 Every price change logged for good, and can't be edited (Phases 4, 5)
- [ ] NFR-1.7 Peso format, dash when empty (Phase 3)
- [ ] NFR-1.8 Same design as the rest of the system (Phase 3)
- [ ] NFR-1.9 Works in Chrome and Edge, wide tables scroll sideways (Phases 3, 7)

## Follow-ups outside the code

- [ ] Update the outline: FR-1.8, FR-1.9, FR-1.13, FR-1.15 and FR-1.16
- [ ] Update the wireframe: Stockcard, Edit price, Price details and Price history screens

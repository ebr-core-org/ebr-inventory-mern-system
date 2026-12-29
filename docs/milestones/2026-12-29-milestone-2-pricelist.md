# Milestone 2: Pricelist

**Planned:** December 29, 2026
**Status:** Not started
**Starting point:** `staging` at `ba055df`

This milestone adds a pricelist to the EBR Inventory System: fleet price, wholesale price and SRP
for each item, edited by purchasers, with a permanent price history. It lists the development
phases, what each one builds, and which requirement it covers.

The requirements come from the EBR Pricelist System Acceptance Outline (17 functional and 9
non-functional) and the EBR Pricelist wireframe. Progress is tracked in the
[checklist](2026-12-29-milestone-2-pricelist-checklist.md).

**About the numbers:** the outline starts again at FR-1.1, which is already "Sign in" in
milestone 1. In commits, pull requests and tests, write "Pricelist FR-1.1".

## At a glance

| Phase | What it delivers | Requirements |
|---|---|---|
| 0 | Preparation: the Excel pricelist and a check of the item data | None |
| 1 | Purchaser role and permissions | FR-1.2, 1.3, 1.12 · NFR-1.1, 1.2 |
| 2 | Price records, and the API that reads them | FR-1.1, 1.5, 1.6, 1.7, 1.10, 1.11 · NFR-1.3 |
| 3 | Pricelist page and Price details panel | FR-1.1, 1.4, 1.5, 1.6, 1.7, 1.10, 1.11, 1.15 · NFR-1.7, 1.8, 1.9 |
| 4 | Edit price | FR-1.2, 1.9, 1.12, 1.13, 1.14, 1.17 · NFR-1.1, 1.4, 1.5, 1.6 |
| 5 | Price history | FR-1.3, 1.16 · NFR-1.2, 1.6 |
| 6 | Price on the Items page | FR-1.8, 1.9 · NFR-1.4 |
| 7 | First prices and release | NFR-1.3, 1.9 |

Each phase from 1 to 7 is one pull request into `staging`, in this order.

## The main design problem

The app has no single "product" record. Each warehouse keeps its own copy of an item, with its own
item ID, so one tire can be up to seven records. The outline expects one price that updates
everywhere (FR-1.9).

So the price is not stored on the item. It has its own record, shared by every copy with the same
**description + brand + category**. The All Warehouses Balance report already matches products this
way (`warehouseRows` in `backend/src/controllers/reports.controller.ts`). An item added to another
warehouse later gets the price at once, with nothing to copy.

## Decisions

| Topic | Decision |
|---|---|
| Price scope | One company-wide price per product |
| Items listed | The items of the warehouse picked in the sidebar, including those with zero stock |
| Stock in the details panel | Every warehouse, the current one first and marked, with one overall total. Everyone who can open the pricelist sees all of it |
| "Inventory stockcard" (FR-1.8) | A price column on the Items page. There is no separate Stockcard page |
| Access | A new Purchaser role and three permissions (Phase 1) |
| Promo, OE / vehicle fitment, Additional details | Free text, edited in the Edit price panel and shared by every warehouse |
| Renamed item | Keeps its price, unless a product with the new name already has one |
| Price history | Kept forever, read-only, and shows who made each change |
| First prices | A one-time Excel import script, plus typing by hand in the Edit price panel |

Smaller rules:

- A blank price means "not set" and shows a dash. Zero is a real price and shows ₱0.00.
- Fleet price, wholesale price and SRP are not compared with each other.
- Saving with nothing changed saves nothing.
- Changing only the fitment or additional details is recorded in the Activity log, not in the price history.
- If two people edit the same product, the second one is told that it changed and must reload.
- A price edit applies to every warehouse, including ones the purchaser isn't assigned to. Assign
  purchasers every warehouse, so they can reach every product.

---

## Phase 0: Preparation

No app code.

- **Get the current Excel pricelist.** Only Phase 7 waits for it. This repository is public, so
  **never commit the file**, or real prices in tests, sample data or screenshots.
- **Check the item data.** A read-only script lists products whose description and brand match
  across warehouses but whose category differs. They would get separate prices, so correct them on
  the Items page first. The script reads the shared staging database: agree on it before running it.

## Phase 1: Purchaser role and permissions

*FR-1.2, 1.3, 1.12 · NFR-1.1, 1.2*

| Permission | Allows | On by default for |
|---|---|---|
| `viewPricelist` | Opening the pricelist, and seeing prices on the Items page | Every role |
| `editPrices` | Changing prices, promo, fitment and additional details | Purchaser |
| `viewPriceHistory` | Opening an item's price history | Purchaser |

Admins can do everything, and can tick these for any account. The Purchaser role also gets `viewItems`.

- **Code:** `config/permissions.ts` and `models/User.ts` in the backend; `utils/permissions.ts`,
  `utils/roles.ts` and `api/types.ts` in the frontend.
- **Tests:** `contract.test.ts` already fails when the two sides differ.
- **Needs approval:** `permissions.test.ts` in both apps states the exact defaults of the Sales and
  Encoder roles, which change here. A person must add the `test-change-approved` label.

## Phase 2: Price records and reading them

*FR-1.1, 1.5, 1.6, 1.7, 1.10, 1.11 · NFR-1.3*

- **`ProductPrice` model:** description, brand and category (unique together); fleet price,
  wholesale price and SRP (pesos, or empty); promo, fitment and additional details; a revision
  number, to notice two people editing at once.
- **`PriceHistory` model:** the old and new values, who, when, and where it came from (edit, import
  or rename). Append-only like `AuditLog`, but it never expires.
- **`services/price.service.ts`:** finds the prices for a page of items, and adds up a product's
  stock in each warehouse.
- **`GET /api/pricelist`:** one page of the warehouse's items with their prices, with search and filters.
- **`GET /api/pricelist/:id`:** one item's prices and its stock in every warehouse.
- Both use `resolveCostCenter`, so an item in another warehouse is answered with 404.
- **Reuse:** `itemConditions`, `allWordsFilter`, `parsePage` and `Item.normalize`.

## Phase 3: Pricelist page and Price details panel

*FR-1.1, 1.4, 1.5, 1.6, 1.7, 1.10, 1.11, 1.15 · NFR-1.7, 1.8, 1.9*

- **Pricelist page:** item ID, category, item description, brand name, fleet price, wholesale, SRP,
  promo and OE / vehicle fitment, with search, filter, item count, page number, Previous and Next.
  It has its own sidebar link after Items.
- **Price details panel:** opens when a row is clicked. Shows the item, all prices, promo, fitment,
  stock in every warehouse with a total, and additional details.
- A warehouse that doesn't carry the product shows a dash, not 0.
- **`formatPeso`** in `utils/format.ts`: ₱ sign, thousands separators, two decimals, and a dash when empty.
- **Code:** a new `frontend/src/features/pricelist/`, the route in `App.tsx`, the link in
  `Sidebar.tsx`, and the path in `utils/rememberedViews.ts`.
- **Reuse:** `FilterDropdown`, `ActiveFilters`, `SidePanel` and the Items table styles, including
  sideways scrolling.

## Phase 4: Edit price

*FR-1.2, 1.9, 1.12, 1.13, 1.14, 1.17 · NFR-1.1, 1.4, 1.5, 1.6*

- **`PATCH /api/pricelist/:id`** needs both `viewPricelist` and `editPrices`. The price, its history
  record and its Activity entry are saved in one MongoDB transaction: all of them or none.
- **`parsePrice`** in `utils/parse.ts` accepts zero or higher with up to two decimals, or blank.
- **Edit price panel:** fleet price, wholesale price, SRP, promo, fitment and additional details.
  "Update price" and "Cancel" both go back to the details panel.
- **Live updates:** after a save, every warehouse that carries the product gets an `item-changed`
  event, so open pages reload by themselves. The event holds no amounts.
- **Renamed items:** `updateItem` carries the price over in the same transaction. When no other copy
  uses the old name, the price record moves with its whole history. Otherwise the price is copied,
  and the new history starts with a "rename" record.
- **Activity log:** add `price.update` to `ACTIONS`, to the Activity filter and to `ACTION_LABELS`.

## Phase 5: Price history

*FR-1.3, 1.16 · NFR-1.2, 1.6*

- **`GET /api/pricelist/:id/history`**, newest first and paged, needs both `viewPricelist` and
  `viewPriceHistory`.
- **Price history page** at `/pricelist/:id/history`: date updated, fleet price, wholesale price,
  SRP, promo and updated by. "Back to pricelist" keeps the last search and filters.
- The "View price history" button is hidden without the permission.

## Phase 6: Price on the Items page

*FR-1.8, 1.9 · NFR-1.4*

- `GET /api/items` also returns SRP and wholesale, only to users with `viewPricelist`.
- A Price column after Balance. Its header switches between SRP (the default) and Wholesale (DLP),
  and the choice is kept in the URL.

## Phase 7: First prices and release

*NFR-1.3, 1.9*

- **`scripts/import-prices.ts`** matches rows on description and brand, and on category when the file
  has it. It previews by default and writes only with `--apply`. It lists rows with no match or
  several matches, and skips products that already have a price, so typed prices are safe. Imported
  prices appear in the price history.
- **`scripts/grant-view-pricelist.ts`** ticks `viewPricelist` on existing accounts, whose permissions
  are already stored. **This is the launch switch:** until it runs, only admins and accounts created
  or changed after Phase 1 can see the pricelist.
- **Speed:** time the list, search and filters with about 14,000 items. Each must take under 3 seconds.
- **Browsers:** check current Chrome and Edge, in the light and dark themes.
- **Release order:** merge `staging` into `main`, deploy, import the prices, check a few of them,
  then run the permission script.

---

## Done in every phase

- Write the test first and show it failing before any app code (`docs/TESTING.md`, "Strict TDD").
- Update `backend/src/docs/`, and add a call to `docs-responses.test.ts`, for each new or changed endpoint.
- Update `frontend/src/api/types.ts` for each changed response.
- `npm test`, `npm run lint` and `npm run typecheck` pass in both packages, and so does `node tdd/check.mjs`.
- Tick the finished items in the checklist.

## Checks that matter most

- A user without `editPrices` gets a 403 when calling the API directly, not only a hidden button.
- A save that fails partway leaves no price, history record or Activity entry behind.
- `-1`, `1.234` and `abc` are refused. `0` and blank are accepted.
- A price edited in Servitek shows in Carlota.
- Price history records can't be changed or deleted.
- Renaming an item keeps its price.
- With two browsers open in different warehouses, an edit in one shows on the other's Pricelist and
  Items pages within 5 seconds. Try this on a local database, because `backend/.env` points at the
  shared staging one.

## Outline and wireframe updates needed

- **FR-1.8:** say "Items page" instead of "inventory stockcard". Remove the Stockcard screen and its
  sidebar link from the wireframe.
- **FR-1.13 and the Edit price screen:** add promo, OE / vehicle fitment and additional details.
- **FR-1.15 and the Price details screen:** list all seven warehouses and one overall total, instead
  of the other six and their total.
- **FR-1.16 and the Price history screen:** add "Updated by".

## Not included

- Promo start and end dates
- A list of vehicles to pick from, or searching by vehicle
- A filter for items with no price yet
- Importing prices from inside the app
- Exporting the pricelist to Excel
- Different prices per warehouse

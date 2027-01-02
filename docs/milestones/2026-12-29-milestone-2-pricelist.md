# Milestone 2: Pricelist

**Planned:** December 29, 2026
**Status:** In progress. Phase 1 is done (PR #135)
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
| 0 | Preparation: the Excel pricelist | None |
| 1 | Purchaser role and permissions | FR-1.2, 1.3, 1.12 · NFR-1.1, 1.2 |
| 2 | Price records, and the API that reads them | FR-1.1, 1.5, 1.6, 1.7, 1.10, 1.11 · NFR-1.3 |
| 3 | Pricelist page and Price details panel | FR-1.1, 1.4, 1.5, 1.6, 1.7, 1.10, 1.11, 1.15 · NFR-1.7, 1.8, 1.9 |
| 4 | Edit price | FR-1.2, 1.9, 1.12, 1.13, 1.14, 1.17 · NFR-1.1, 1.4, 1.5, 1.6 |
| 5 | Price history | FR-1.3, 1.16 · NFR-1.2, 1.6 |
| 6 | Price on the Items page | FR-1.8, 1.9 · NFR-1.4 |
| 7 | First prices and release | NFR-1.3, 1.9 |

Each phase from 1 to 7 is one pull request into `staging`, in this order.

## The main design choice

The app has no single "product" record. Each warehouse keeps its own copy of an item, with its own
item ID, so one tire can be up to seven records.

**Each copy has its own price, stored on the item.** Editing the price in one warehouse doesn't
change the others, and the prices may differ for good. To change several at once, the purchaser ticks
the other warehouses in the Edit price panel.

The other copies are found by **description + brand + category**, as the All Warehouses Balance
report already does (`warehouseRows` in `backend/src/controllers/reports.controller.ts`). The match is
used only to show the other warehouses in the Price details panel, and to offer the tick boxes.

## Decisions

| Topic | Decision |
|---|---|
| Price scope | Each warehouse's item has its own prices, which may differ for good |
| Updating other warehouses | Optional tick boxes in the Edit price panel, none ticked by default. A ticked warehouse gets only the fields changed in that edit |
| Same product in another warehouse | Same description, brand and category. Two matches in one warehouse are both listed, with their item IDs |
| Items listed | The items of the warehouse picked in the sidebar, including those with zero stock |
| Stock and prices in the details panel | Every warehouse, the current one first and marked, with one overall stock total. View only. Everyone who can open the pricelist sees all of it |
| "Inventory stockcard" (FR-1.8) | A price column on the Items page. There is no separate Stockcard page |
| Access | A new Purchaser role and three permissions (Phase 1). Prices can be changed only in the warehouses the user is assigned to |
| Promo, OE / vehicle fitment, Additional details | Free text, edited in the Edit price panel and separate for each warehouse, like the prices |
| New or imported item | Starts with no price, even when another warehouse has one |
| Renamed item | Keeps its price |
| Permanently deleted item | Undo import and `scripts/delete-archived-items.ts` still work. The price goes with the item, and its price history is kept |
| Price history | Kept forever, read-only, and shows who made each change |
| First prices | A one-time Excel import script that gives every warehouse carrying the product the same starting price, plus typing by hand in the Edit price panel |

Smaller rules:

- A blank price means "not set" and shows a dash. Zero is a real price and shows ₱0.00.
- Fleet price, wholesale price and SRP are not compared with each other.
- Saving with nothing changed saves nothing, even with other warehouses ticked.
- A ticked warehouse that already has the new values gets no history record.
- Changing only the fitment or additional details is recorded in the Activity log, not in the price history.
- If two people edit the same item, the second one is told that it changed and must reload. When this
  happens in a ticked warehouse, nothing is saved in any warehouse, and the message names it.
- Tick boxes appear only for warehouses that carry the product and that the purchaser is assigned to.

---

## Phase 0: Preparation

No app code.

- **Get the current Excel pricelist.** Only Phase 7 waits for it. This repository is public, so
  **never commit the file**, or real prices in tests, sample data or screenshots.

## Phase 1: Purchaser role and permissions

*FR-1.2, 1.3, 1.12 · NFR-1.1, 1.2*

| Permission | Allows | On by default for |
|---|---|---|
| `viewPricelist` | Opening the pricelist, and seeing prices on the Items page | Every role |
| `editPrices` | Changing prices, promo, fitment and additional details | Purchaser |
| `viewPriceHistory` | Opening an item's price history | Purchaser |

Admins can do everything, and can tick these for any account. The Purchaser role also gets `viewItems`.

- **Automatic ticking:** on Create user and Edit user, ticking `editPrices` or `viewPriceHistory` also
  ticks `viewPricelist`, which both need. Unticking `viewPricelist` unticks both. This is only on the
  screen: the API saves the permissions it is sent.
- **Existing accounts:** they keep their saved permissions, so they get `viewPricelist` in Phase 7. A
  role can't be changed later: to make an existing user a purchaser, tick the permissions.
- **Code:** `config/permissions.ts` and `models/User.ts` in the backend; `utils/permissions.ts`
  (`togglePermission`), `utils/roles.ts`, `api/types.ts` and `features/users/` in the frontend.
- **Tests:** `contract.test.ts` already fails when the two sides differ.
- **Needed approval:** `permissions.test.ts` in both apps and `authz.test.ts` state the exact defaults of
  the Sales and Encoder roles, which changed here (`test-change-approved` label).

## Phase 2: Price records and reading them

*FR-1.1, 1.5, 1.6, 1.7, 1.10, 1.11 · NFR-1.3*

- **Price fields on the `Item` model:** fleet price, wholesale price and SRP (pesos, or empty);
  promo, fitment and additional details; a revision number, to notice two people editing at once.
  Hidden with `select: false`, like `passwordHash` in `models/User.ts`, so only code that checks the
  permission returns them. `select: false` doesn't cover aggregations: list their fields.
- **`PriceHistory` model:** one item's old and new values, who, when, and where it came from (edit,
  edit in another warehouse, or import). It also stores the item ID, name and warehouse, so it can be
  read after the item is deleted. Append-only like `AuditLog`, but it never expires.
- **`services/price.service.ts`:** finds the same product in every warehouse, with its stock and prices.
- **`GET /api/pricelist`:** one page of the warehouse's items with their prices, with search and filters.
- **`GET /api/pricelist/:id`:** one item's prices, and the product's stock and prices in every warehouse.
- Both use `resolveCostCenter`, so an item in another warehouse is answered with 404.
- **Reuse:** `itemConditions`, `allWordsFilter`, `parsePage` and `Item.normalize`.

## Phase 3: Pricelist page and Price details panel

*FR-1.1, 1.4, 1.5, 1.6, 1.7, 1.10, 1.11, 1.15 · NFR-1.7, 1.8, 1.9*

- **Pricelist page:** item ID, category, item description, brand name, fleet price, wholesale, SRP,
  promo and OE / vehicle fitment, with search, filter, item count, page number, Previous and Next.
  It has its own sidebar link after Items.
- **Price details panel:** opens when a row is clicked. Shows the item, all prices, promo, fitment,
  additional details, and every warehouse's stock and prices, with a stock total.
- A warehouse that doesn't carry the product shows a dash, not 0.
- **`formatPeso`** in `utils/format.ts`: ₱ sign, thousands separators, two decimals, and a dash when empty.
- **Code:** a new `frontend/src/features/pricelist/`, the route in `App.tsx`, the link in
  `Sidebar.tsx`, and the path in `utils/rememberedViews.ts`.
- **Reuse:** `FilterDropdown`, `ActiveFilters`, `SidePanel` and the Items table styles, including
  sideways scrolling.

## Phase 4: Edit price

*FR-1.2, 1.9, 1.12, 1.13, 1.14, 1.17 · NFR-1.1, 1.4, 1.5, 1.6*

- **`PATCH /api/pricelist/:id`** needs both `viewPricelist` and `editPrices`. It takes the new values,
  the item's revision number, and the ticked items with theirs. It refuses a ticked item that is a
  different product, or in a warehouse the user isn't assigned to.
- **All or nothing:** every changed warehouse gets its own history record and Activity entry, saved
  with the prices in one MongoDB transaction.
- A price save must not change the item's `updatedAt`: the Transactions page sorts by it.
- **`parsePrice`** in `utils/parse.ts` accepts zero or higher with up to two decimals, or blank.
- **Edit price panel:** fleet price, wholesale price, SRP, promo, fitment and additional details, and
  a tick box for each other warehouse, with its current prices. "Update price" and "Cancel" both go
  back to the details panel.
- **Live updates:** after a save, every warehouse that carries the product gets an `item-changed`
  event, even if its own price didn't change, because its details panel shows the others' prices. Open
  pages reload by themselves. The event holds no amounts.
- **Renamed items:** no code needed, because the price is on the item. Add a test that a rename leaves
  the price and its history alone.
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
  has it, and gives every warehouse that carries the product the same starting price. It previews by
  default and writes only with `--apply`. It lists rows with no match. A row that matches two items in
  one warehouse is listed too, and skipped there. Items that already have a price are skipped, so typed
  prices are safe. Imported prices appear in the price history.
- **`scripts/delete-archived-items.ts`** must select the hidden price fields. Otherwise its backup file
  and confirmation code would leave prices out.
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
- A price edited in Servitek stays the same in Carlota, unless Carlota is ticked.
- A ticked warehouse gets only the changed fields. Its other prices stay as they were.
- Ticking a warehouse the purchaser isn't assigned to is refused, also when calling the API directly.
- When someone else changed the price in one ticked warehouse, nothing is saved in any of them.
- Price history records can't be changed or deleted.
- Renaming an item keeps its price.
- With two browsers open, an edit in one shows in the other within 5 seconds: on the Pricelist and
  Items pages of each changed warehouse, and in the Price details panel of every warehouse. Try this on
  a local database, because `backend/.env` points at the shared staging one.

## Outline and wireframe updates needed

- **FR-1.8:** say "Items page" instead of "inventory stockcard". Remove the Stockcard screen and its
  sidebar link from the wireframe.
- **FR-1.9:** say that a price update shows on that warehouse's Pricelist and Items pages, instead of
  everywhere.
- **FR-1.13 and the Edit price screen:** add promo, OE / vehicle fitment and additional details, and
  the tick boxes for other warehouses.
- **FR-1.15 and the Price details screen:** list all seven warehouses with their prices and one overall
  stock total, instead of the other six and their total.
- **FR-1.16 and the Price history screen:** add "Updated by".

## Not included

- Promo start and end dates
- A list of vehicles to pick from, or searching by vehicle
- A filter for items with no price yet
- Importing prices from inside the app
- Exporting the pricelist to Excel
- A "Copy from" button that fills a new item's prices from another warehouse
- Finding and correcting products whose category isn't the same in every warehouse. Until someone
  corrects it on the Items page, such an item is missing from the other warehouses' details panel and
  tick boxes, and may get no starting price from the import

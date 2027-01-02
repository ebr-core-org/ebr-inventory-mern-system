// What the API sends back, as the frontend sees it after JSON: ids are strings and dates are
// ISO strings ("2026-12-09T00:00:00.000Z"). Calendar days (date, neededBy, ...) are UTC midnight.
// Written from the backend's models (backend/src/models) and controllers (backend/src/controllers);
// keep in step with them.

export type Id = string
export type IsoDate = string

// backend/src/config/costCenters.js (and frontend utils/costCenters.js).
export type CostCenter = 'warehouse-1' | 'servitek' | 'repair-shop' | 'accessory-shop' | 'carlota' | 'ryan-peddling' | 'tyrepro'

// backend/src/models/User.js ROLES.
export type Role = 'admin' | 'warehouse' | 'encoder' | 'accounting' | 'sales' | 'purchaser'

// backend/src/config/permissions.js (and frontend utils/permissions.js).
export type Permission =
  | 'addTransactions'
  | 'viewTransactions'
  | 'viewDailyReport'
  | 'viewTransactionReport'
  | 'viewItems'
  | 'viewItemStock'
  | 'addItems'
  | 'editItems'
  | 'editTransactions'
  | 'rollbackTransactions'
  | 'reconcile'
  | 'viewPricelist'
  | 'editPrices'
  | 'viewPriceHistory'

// backend/src/models/Transaction.js TYPES. ADJUST is a physical count (Adjust to Count).
export type TransactionType = 'IN' | 'OUT' | 'RESERVE' | 'ADJUST'
// What Add Transaction can enter.
export type EntryType = 'IN' | 'OUT' | 'RESERVE'
// A slip's kind: Bodega Receiving Report (IN) or Batch Out (OUT).
export type SlipKind = 'IN' | 'OUT'
export type Unit = 'pcs' | 'sets' | 'pairs' | 'boxes' | 'rolls'

// The paging fields every paged list has.
export interface Page {
  page: number
  limit: number
  total: number
  totalPages: number
}

// A filter dropdown choice and how many records have it.
export interface FacetChoice {
  value: string
  label?: string
  count: number
}

export interface YesNoCounts {
  yes: number
  no: number
}

// Request options most GET calls take.
export interface RequestOptions {
  signal?: AbortSignal
}

// ---- Users ----

export interface User {
  _id: Id
  userId: string
  name: string
  role: Role
  // Missing on accounts saved before permissions (they get the role's defaults); empty for admins.
  permissions?: Permission[]
  // Missing for admins (they switch between every cost center).
  costCenters?: CostCenter[]
  // Accounts saved before costCenters: the single cost center.
  costCenter?: CostCenter | null
  isActive: boolean
  lastLoginAt?: IsoDate
  // User management only: when an account locked out by wrong passwords may try again, or null.
  lockedUntil?: IsoDate | null
  createdAt: IsoDate
  updatedAt?: IsoDate
}

// A user as shown next to an entry (populated createdBy / releasedBy).
export interface UserRef {
  _id: Id
  userId?: string
  name: string
  role?: Role
}

// ---- Items ----

// Set when an admin marks the balance as correct.
export interface BalanceCheck {
  on: IsoDate
  balance: number
  by?: Id
  byName?: string
  at: IsoDate
}

// The item fields the Items page, search and most item responses send (ITEM_FIELDS in
// items.controller.js). Users without viewItemStock get only BasicItem's fields.
export interface BasicItem {
  _id: Id
  itemId: string
  // '' for items added before categories existed.
  category: string
  code: string
  brand: string
  typeDesign: string
  balance: number
  balanceCheck: BalanceCheck | null
  lowStockThreshold: number | null
}

export interface Item extends BasicItem {
  balanceForwarded: number
  transactionCount: number
  lastTransactionDate?: IsoDate | null
  // When that entry was saved. Missing until the item's next transaction or the backfill script.
  lastTransactionAt?: IsoDate | null
  lastTransactionType?: TransactionType | null
  archivedAt: IsoDate | null
}

// The whole saved item, as returned after its balance is recalculated (transactions, slips).
export interface FullItem extends Item {
  costCenter: CostCenter
  createdBy?: Id
  archivedBy?: Id
  createdAt: IsoDate
  updatedAt: IsoDate
}

// The few fields shown when an item is named next to an entry.
export interface ItemRef {
  _id: Id
  itemId: string
  code: string
  brand: string
  typeDesign?: string
  category?: string
}

export interface ItemList extends Page {
  items: Item[] | BasicItem[]
  // { userId: name } for the Added by filter's chips, when that filter is set.
  addedByNames?: Record<string, string>
}

// A pricelist row: the item's prices in the current warehouse, in pesos. null: not set.
export interface PriceRow {
  _id: Id
  itemId: string
  category: string
  code: string
  brand: string
  typeDesign: string
  fleetPrice: number | null
  wholesalePrice: number | null
  srp: number | null
  promo: string
  fitment: string
}

export interface Pricelist extends Page {
  items: PriceRow[]
}

// One warehouse's item of the product shown in Price details.
export type WarehousePriceItem = Pick<PriceRow, '_id' | 'itemId' | 'typeDesign' | 'fleetPrice' | 'wholesalePrice' | 'srp'> & {
  balance: number
  priceRevision: number
}

// An item's Price details. warehouses lists every warehouse; items is empty where it isn't carried.
export interface PriceDetails {
  item: PriceRow & { additionalDetails: string; priceRevision: number }
  warehouses: { costCenter: CostCenter; isCurrent: boolean; items: WarehousePriceItem[] }[]
  totalStock: number
}

export interface ItemFacets {
  categories: FacetChoice[]
  typeDesigns: FacetChoice[]
  brands: FacetChoice[]
  // Left out when viewPricelist is the user's only permission for these choices.
  addedToday?: number
  addedBy?: (FacetChoice & { label: string; todayCount: number })[]
  checked?: YesNoCounts
  // Only for users who can see stock or add transactions.
  stock?: { in: number; out: number; negative: number }
  // Only for users who can see stock details.
  transacted?: YesNoCounts
}

// Add Item's "Do you mean this item?" suggestions. score: how close the description is (0–1).
export type SimilarItem = Pick<Item, '_id' | 'itemId' | 'category' | 'code' | 'brand' | 'typeDesign' | 'archivedAt'> & {
  isArchived: boolean
  score: number
}

// The Items page search and filters, as sent to the server (see utils/filters.js).
export type ItemFilters = Record<string, string | string[] | undefined>

// A spreadsheet row the import skipped.
export interface ImportRow {
  row: number
  code: string
  brand: string
  typeDesign: string
}

export interface ImportResult {
  importId: Id | null
  added: number
  asOf: IsoDate
  // The opening entries' first and last dates, or null when none were added.
  dated: { from: IsoDate; to: IsoDate } | null
  skippedExisting: ImportRow[]
  skippedDuplicates: (ImportRow & { sameAsRow: number })[]
  invalid: (ImportRow & { reason: string })[]
}

export interface LatestImport {
  _id: Id
  fileName: string
  asOf?: IsoDate
  added: number
  createdAt: IsoDate
  createdByName: string
}

// Add Item and Edit Item. balanceForwardedDate: "YYYY-MM-DD".
export interface ItemInput {
  category?: string
  code?: string
  brand?: string
  typeDesign?: string
  balanceForwarded?: number
  balanceForwardedDate?: string
  lowStockThreshold?: number | null
}

export type BatchAction = 'archive' | 'restore' | 'balance_check' | 'balance_uncheck'

// ---- Transactions ----

export interface Transaction {
  _id: Id
  item: Id
  date: IsoDate
  type: TransactionType
  quantity: number
  // ADJUST only.
  countedQuantity?: number
  adjustment?: number
  customerName: string
  // Reservations only.
  neededBy?: IsoDate
  notes: string
  releasedAt?: IsoDate
  releasedBy?: Id
  transfer?: Id
  isBalanceForwarded: boolean
  endingBalance: number
  createdBy?: Id
  createdAt: IsoDate
  updatedAt: IsoDate
}

// One entry in a ledger or a Transactions page preview.
export type LedgerEntry = Pick<
  Transaction,
  '_id' | 'date' | 'type' | 'quantity' | 'customerName' | 'neededBy' | 'notes' | 'endingBalance' | 'countedQuantity' | 'adjustment'
> & { isBalanceForwarded?: boolean }

export interface ItemLedger {
  item: Item
  transactions: LedgerEntry[]
}

// Transactions page: one group per item, each with its latest matching entries.
export interface TransactionGroup {
  item: Pick<
    Item,
    '_id' | 'itemId' | 'category' | 'code' | 'brand' | 'typeDesign' | 'balance' | 'transactionCount' | 'lastTransactionDate' | 'lastTransactionType'
  >
  entries: LedgerEntry[]
  matchCount: number
}

export interface TransactionList extends Page {
  groups: TransactionGroup[]
  // Totals of the matching entries across all pages. adjust: the net change made by counts.
  summary: { in: number; out: number; reserve: number; adjust: number }
}

// The slip a transaction came from.
export interface SlipInfo {
  kind: SlipKind
  reportNo: string
  receivedBy: string
  releasedBy: string
  unit?: Unit
  lineCount: number
}

// The Stock Transfer line a transaction is one side of.
export interface TransferInfo {
  fromCostCenter: CostCenter
  toCostCenter: CostCenter
  reference: string
  notes: string
  side: 'OUT' | 'IN'
  outQuantity: number
  inQuantity: number
  partner: Pick<ItemRef, '_id' | 'itemId' | 'code' | 'brand' | 'typeDesign'> | null
}

export interface TransactionDetails {
  transaction: Omit<Transaction, 'item' | 'createdBy' | 'releasedBy' | 'updatedAt'> & {
    item: ItemRef & { costCenter: CostCenter }
    createdBy?: UserRef
    releasedBy?: UserRef
  }
  receiving: SlipInfo | null
  transfer: TransferInfo | null
}

// Add Transaction. date / neededBy: "YYYY-MM-DD".
export interface TransactionInput {
  itemId: Id
  date: string
  type: EntryType
  quantity: number
  customerName?: string
  neededBy?: string
  notes?: string
}

// Edit an entry (admin): only the fields given change.
export interface TransactionChanges {
  date?: string
  type?: EntryType
  // The Edit form sends the typed text; the API parses it as a whole number.
  quantity?: number | string
  customerName?: string
  neededBy?: string | null
  notes?: string
}

export interface SavedTransaction {
  transaction: Transaction
  item: FullItem
}

export interface ItemOnly {
  item: FullItem
}

// BIS and BRR lookups: the items with entries on that number, with those entries and totals.
export interface NumberLookup {
  number: string
  items: {
    item: Pick<Item, '_id' | 'itemId' | 'code' | 'brand' | 'typeDesign' | 'balance'>
    totals: { IN: number; OUT: number; RESERVE: number }
    entries: Pick<Transaction, '_id' | 'date' | 'type' | 'quantity' | 'customerName'>[]
  }[]
}

export type DueFilter = '' | 'overdue' | 'today' | 'upcoming'

export interface Reservation {
  _id: Id
  item: Pick<Item, '_id' | 'itemId' | 'category' | 'code' | 'brand' | 'typeDesign' | 'balance'>
  date: IsoDate
  quantity: number
  customerName: string
  neededBy?: IsoDate
  notes: string
  createdBy?: Pick<UserRef, '_id' | 'name'>
  createdAt: IsoDate
}

export interface ReservationList {
  reservations: Reservation[]
  // These ignore the due filter but follow the search.
  counts: { all: number; overdue: number; today: number; upcoming: number }
  today: IsoDate
}

export interface ReservationCounts {
  pending: number
  overdue: number
}

export interface AdjustPreview {
  date: IsoDate
  systemBalance: number
  reserved: number
}

// verified: the count matched the system balance, so no entry was saved (transaction is null).
export interface AdjustResult {
  verified: boolean
  transaction: Transaction | null
  item: FullItem
  adjustment: number
}

// ---- Receiving reports and Batch Out slips ----

export interface SlipLineInput {
  itemId: Id
  quantity: number
  unit?: Unit
}

// Bodega Receiving Report (every line saved as IN). date: "YYYY-MM-DD".
export interface ReceivingReportInput {
  date: string
  origin?: string
  customerName?: string
  receivedBy?: string
  reportNo?: string
  lines: SlipLineInput[]
  allowDuplicate?: boolean
}

// Batch Out slip (every line saved as OUT). date: "YYYY-MM-DD".
export interface BatchOutInput {
  date: string
  customerName?: string
  releasedBy?: string
  reportNo?: string
  lines: SlipLineInput[]
  allowDuplicate?: boolean
}

export interface Slip {
  _id: Id
  costCenter: CostCenter
  reportNo: string
  date: IsoDate
  customerName: string
  kind: SlipKind
  receivedBy: string
  releasedBy: string
  lines: { item: Id; quantity: number; unit: Unit; transaction?: Id }[]
  createdBy?: Id
  createdAt: IsoDate
  updatedAt: IsoDate
}

export interface SlipSaved {
  report: Slip
  customerName: string
  totalQuantity: number
}

export interface SlipRedated {
  report: Slip
  // false when the slip was already on that date.
  changed: boolean
}

// ---- Stock transfers ----

export interface TransferInput {
  fromCostCenter: CostCenter
  toCostCenter: CostCenter
  date: string
  reference?: string
  notes?: string
  lines: { fromItemId: Id; toItemId: Id; quantity?: number; outQuantity?: number; inQuantity?: number }[]
}

export interface StockTransfer {
  _id: Id
  fromCostCenter: CostCenter
  toCostCenter: CostCenter
  date: IsoDate
  reference: string
  notes: string
  lines: { fromItem: Id; toItem: Id; outQuantity?: number; inQuantity?: number; quantity?: number; outTransaction?: Id; inTransaction?: Id }[]
  createdBy?: Id
  createdAt: IsoDate
  updatedAt: IsoDate
}

// ---- Reports ----

export interface ReportMeta {
  from: IsoDate
  to: IsoDate
  generatedAt: IsoDate
  preparedBy: string
}

export interface DailyReportRow {
  _id: Id
  itemId: string
  category: string
  code: string
  brand: string
  typeDesign: string
  endingBalance: number
  lastTransactionDate: IsoDate | null
  // Only for a range (from < to): the stock on hand when `from` starts.
  beginningBalance?: number
}

export interface DailyReport extends ReportMeta {
  asOf: IsoDate
  rows: DailyReportRow[]
  negativeCount: number
}

// One product on the All Warehouses Balance report.
export interface WarehouseReportRow {
  code: string
  category: string
  brand: string
  // Only the warehouses that carry the product (0 means no stock) and aren't hidden.
  balances: Partial<Record<CostCenter, number>>
  total: number
}

export interface WarehouseReport extends ReportMeta {
  // Every warehouse the user may open, hidden ones too (for the Columns menu).
  warehouses: { value: CostCenter; label: string }[]
  rows: WarehouseReportRow[]
}

export interface TransactionReportRow extends Omit<DailyReportRow, 'lastTransactionDate' | 'beginningBalance'> {
  in: number
  out: number
  adjust: number
}

export interface TransactionReport extends ReportMeta {
  rows: TransactionReportRow[]
  totals: { in: number; out: number; adjust: number }
}

export interface ReconcileReport {
  item: Pick<Item, '_id' | 'itemId' | 'category' | 'code' | 'brand' | 'typeDesign' | 'balance' | 'archivedAt'>
  transactions: (Omit<LedgerEntry, 'isBalanceForwarded'> & {
    isBalanceForwarded: boolean
    createdBy?: Pick<UserRef, '_id' | 'userId' | 'name'>
    createdAt: IsoDate
  })[]
  // The period asked for, or null when left open.
  from: IsoDate | null
  to: IsoDate | null
  generatedAt: IsoDate
  preparedBy: string
}

// Report periods, "YYYY-MM-DD".
export interface Period {
  from: string
  to: string
}

// ---- Dashboard ----

// Sections the user can't see elsewhere in the app are null.
export interface Dashboard {
  date: IsoDate
  stock: { items: number; outOfStock: number | null; lowStock: number | null } | null
  today: { in: number; out: number } | null
  reservations: { pending: number; overdue: number; dueToday: number } | null
  recent:
    | (Pick<Transaction, '_id' | 'date' | 'type' | 'quantity' | 'customerName' | 'createdAt'> & {
        item: Pick<ItemRef, '_id' | 'itemId' | 'code' | 'brand'>
      })[]
    | null
}

// ---- Activity (audit log) ----

export interface AuditEntry {
  _id: Id
  at: IsoDate
  action: string
  // Empty for failed logins.
  actor?: { user?: Id; userId?: string; name?: string; role?: Role }
  target?: { type?: 'item' | 'user' | 'transaction' | 'receiving' | 'transfer'; id?: Id; label?: string }
  costCenter?: CostCenter
  // Edits: { field: { from, to } } for the fields that changed.
  changes?: Record<string, { from: unknown; to: unknown }>
  // Differs by action (see backend services/audit.service.js).
  details?: Record<string, unknown>
  ip?: string
  userAgent?: string
}

export interface AuditLog extends Page {
  entries: AuditEntry[]
  // Names for the user filter chips.
  users: Pick<UserRef, '_id' | 'userId' | 'name'>[]
}

export interface AuditFacets {
  types: (FacetChoice & { label: string })[]
  users: (FacetChoice & { label: string })[]
}

// ---- Health ----

export interface Health {
  status: 'ok' | 'degraded'
  api: 'up'
  db: string
  uptime: number
  timestamp: IsoDate
  // How far the server's clock is from the database's.
  clock: { ok: boolean | null; driftMs: number | null; checkedAt: IsoDate | null; timeZone: string }
}

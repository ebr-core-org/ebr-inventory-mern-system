import api, { cleanParams } from './client'
import { saveDownload } from './download'
import type {
  BatchAction,
  CostCenter,
  FullItem,
  Id,
  ImportResult,
  Item,
  ItemFacets,
  ItemFilters,
  ItemInput,
  ItemLedger,
  ItemList,
  LatestImport,
  RequestOptions,
  SimilarItem,
} from './types'

export interface ItemQuery {
  search?: string
  page?: number
  limit?: number
  filters?: ItemFilters
  archived?: boolean
  sort?: string
}

// Picked items ({ ids }), or every item matching the Items page's search and filters ({ all, query }).
export interface BatchTarget {
  ids?: Id[]
  all?: boolean
  query?: Record<string, unknown>
}

// filters: see utils/filters.js (the item filters: stock, category, brand).
// archived: true lists the archived items instead. sort: see utils/sorts.js.
export async function getItems(
  { search, page, limit, filters, archived, sort }: ItemQuery = {},
  { signal }: RequestOptions = {},
): Promise<ItemList> {
  const params = cleanParams({ search, page, limit, sort, archived: archived ? '1' : '', ...filters })
  const { data } = await api.get<ItemList>('/items', { params, signal })
  return data
}

// Choices and counts for the filter dropdown. allWarehouses: of every warehouse the user has, not
// just the one on screen.
export async function getItemFacets({ allWarehouses = false } = {}): Promise<ItemFacets> {
  const { data } = await api.get<ItemFacets>('/items/facets', { params: allWarehouses ? { warehouses: 'all' } : {} })
  return data
}

// Sends the Excel file as the raw request body.
export async function importItems(file: File): Promise<ImportResult> {
  const { data } = await api.post<ImportResult>('/items/import', file, {
    // The name goes in a header because the body is the file itself (shown in the Activity log).
    headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) },
  })
  return data
}

// The import Undo import would undo (the newest one not undone), or null.
export async function getLatestImport(): Promise<LatestImport | null> {
  const { data } = await api.get<{ import: LatestImport | null }>('/items/imports/latest')
  return data.import
}

// Removes the items that import added. Returns { removed, fileName }.
export async function undoImport(id: Id): Promise<{ removed: number; fileName: string }> {
  const { data } = await api.post<{ removed: number; fileName: string }>(`/items/imports/${id}/undo`)
  return data
}

// Downloads every item as an Excel file.
export async function exportItems(): Promise<void> {
  const response = await api.get<Blob>('/items/export', { responseType: 'blob' })
  saveDownload(response, 'EBR_Items.xlsx')
}

// Downloads the Items page's item list (item ID, category, brand, description) as Excel,
// with the page's search, filters and sort.
export async function exportItemList({ search, filters, sort }: Pick<ItemQuery, 'search' | 'filters' | 'sort'> = {}): Promise<void> {
  const params = cleanParams({ search, sort, ...filters })
  const response = await api.get<Blob>('/items/export/list', { params, responseType: 'blob' })
  saveDownload(response, 'EBR_Item_List.xlsx')
}

// Add Transaction's Item ID field. Rejects (404 / 409) for unknown or archived IDs.
export async function getItemByItemId(itemId: string, { signal }: RequestOptions = {}): Promise<Item> {
  const { data } = await api.get<{ item: Item }>(`/items/by-item-id/${encodeURIComponent(itemId)}`, { signal })
  return data.item
}

// costCenter: search another cost center than the one on screen (Stock Transfer's To side).
export async function searchItems(
  q: string,
  { signal, costCenter }: RequestOptions & { costCenter?: CostCenter } = {},
): Promise<Item[]> {
  const headers = costCenter ? { 'X-Cost-Center': costCenter } : undefined
  const { data } = await api.get<{ items: Item[] }>('/items/search', { params: { q }, signal, headers })
  return data.items
}

export async function getItemCategories(): Promise<string[]> {
  const { data } = await api.get<{ categories: string[] }>('/items/categories')
  return data.categories
}

// Brand name choices for the current cost center; other brands can be typed in.
export async function getItemBrands(): Promise<string[]> {
  const { data } = await api.get<{ brands: string[] }>('/items/brands')
  return data.brands
}

// Add Item's "Do you mean this item?": up to 3 existing items close to `code`, best first.
export async function getSimilarItems(code: string, { signal }: RequestOptions = {}): Promise<SimilarItem[]> {
  const { data } = await api.get<{ items: SimilarItem[] }>('/items/similar', { params: { code }, signal })
  return data.items
}

export async function createItem(item: ItemInput): Promise<FullItem> {
  const { data } = await api.post<{ item: FullItem }>('/items', item)
  return data.item
}

// Edit Item (editItems): category, code, brand, typeDesign, balanceForwarded.
export async function updateItem(itemId: Id, fields: ItemInput): Promise<Item> {
  const { data } = await api.patch<{ item: Item }>(`/items/${itemId}`, fields)
  return data.item
}

// "Delete" archives the item: hidden everywhere, history kept, can be restored.
export async function archiveItem(itemId: Id): Promise<Item> {
  const { data } = await api.delete<{ item: Item }>(`/items/${itemId}`)
  return data.item
}

// Archive, restore, mark correct ('balance_check') or unmark ('balance_uncheck') many items: { ids } for picked items, or { all: true, query } for every
// item matching the Items page's search and filters. Returns how many changed.
export async function batchItems(action: BatchAction, { ids, all, query }: BatchTarget = {}): Promise<number> {
  const { data } = await api.post<{ action: BatchAction; count: number }>('/items/batch', all ? { action, all: true, query } : { action, ids })
  return data.count
}

// Marks the item's balance as correct (it matches the actual count) as of today (admin).
export async function markBalanceCorrect(itemId: Id): Promise<Item> {
  const { data } = await api.post<{ item: Item }>(`/items/${itemId}/balance-check`)
  return data.item
}

export async function unmarkBalanceCorrect(itemId: Id): Promise<Item> {
  const { data } = await api.delete<{ item: Item }>(`/items/${itemId}/balance-check`)
  return data.item
}

export async function restoreItem(itemId: Id): Promise<Item> {
  const { data } = await api.post<{ item: Item }>(`/items/${itemId}/restore`)
  return data.item
}

// entryFilters ({ type, from, to }) limit the ledger to matching entries.
export async function getItemTransactions(
  itemId: Id,
  entryFilters: { type?: string | string[]; from?: string; to?: string } = {},
): Promise<ItemLedger> {
  const { data } = await api.get<ItemLedger>(`/items/${itemId}/transactions`, { params: cleanParams(entryFilters) })
  return data
}

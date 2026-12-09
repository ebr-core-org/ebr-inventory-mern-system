import api, { cleanParams } from './client'
import type {
  AdjustPreview,
  AdjustResult,
  DueFilter,
  Id,
  ItemFilters,
  ItemOnly,
  NumberLookup,
  RequestOptions,
  ReservationCounts,
  ReservationList,
  SavedTransaction,
  TransactionChanges,
  TransactionDetails,
  TransactionInput,
  TransactionList,
} from './types'

export interface TransactionQuery {
  search?: string
  page?: number
  limit?: number
  filters?: ItemFilters
  sort?: string
}

// filters: see utils/filters.js; sort: see utils/sorts.js. Empty values are left out of the query string.
export async function getTransactions(
  { search, page, limit, filters, sort }: TransactionQuery = {},
  { signal }: RequestOptions = {},
): Promise<TransactionList> {
  const params = cleanParams({ search, page, limit, sort, ...filters })
  const { data } = await api.get<TransactionList>('/transactions', { params, signal })
  return data
}

// The items in the current cost center with entries on that BIS number: { number, items }.
export async function getBis(number: string, { signal }: RequestOptions = {}): Promise<NumberLookup> {
  const { data } = await api.get<NumberLookup>('/transactions/bis', { params: { number }, signal })
  return data
}

// The items on the receiving report (BRR) slip(s) with that Ref. No. in the current cost center: { number, items }.
export async function getBrr(number: string, { signal }: RequestOptions = {}): Promise<NumberLookup> {
  const { data } = await api.get<NumberLookup>('/transactions/brr', { params: { number }, signal })
  return data
}

export async function createTransaction(transaction: TransactionInput): Promise<SavedTransaction> {
  const { data } = await api.post<SavedTransaction>('/transactions', transaction)
  return data
}

// One entry for the details panel: { transaction, receiving }.
export async function getTransaction(id: Id, { signal }: RequestOptions = {}): Promise<TransactionDetails> {
  const { data } = await api.get<TransactionDetails>(`/transactions/${id}`, { signal })
  return data
}

// Confirms a reservation is out: it becomes OUT on `date` ("YYYY-MM-DD"). { transaction, item }.
export async function releaseReservation(id: Id, date: string): Promise<SavedTransaction> {
  const { data } = await api.post<SavedTransaction>(`/transactions/${id}/release`, { date })
  return data
}

// Cancels a reservation; its stock goes back. { item }.
export async function cancelReservation(id: Id): Promise<ItemOnly> {
  const { data } = await api.delete<ItemOnly>(`/transactions/${id}`)
  return data
}

// Admin: removes the entry as if it was never recorded; the item's balance is recalculated. { item }.
export async function rollbackTransaction(id: Id): Promise<ItemOnly> {
  const { data } = await api.post<ItemOnly>(`/transactions/${id}/rollback`)
  return data
}

// Admin: corrects an entry in place (date, type, quantity, customerName, neededBy, notes; only
// the fields given change; the balance forwarded takes only date). The item's balance is
// recalculated. { transaction, item }.
export async function updateTransaction(id: Id, changes: TransactionChanges): Promise<SavedTransaction> {
  const { data } = await api.patch<SavedTransaction>(`/transactions/${id}`, changes)
  return data
}

// Pending reservations for the Reservations page: { reservations, counts, today }.
// due: '' | 'overdue' | 'today' | 'upcoming'.
export async function getReservations(
  { search, due }: { search?: string; due?: DueFilter } = {},
  { signal }: RequestOptions = {},
): Promise<ReservationList> {
  const { data } = await api.get<ReservationList>('/transactions/reservations', { params: cleanParams({ search, due }), signal })
  return data
}

// { pending, overdue } for the sidebar badge.
export async function getReservationCounts({ signal }: RequestOptions = {}): Promise<ReservationCounts> {
  const { data } = await api.get<ReservationCounts>('/transactions/reservations/count', { signal })
  return data
}

// Admin, Adjust to Count: the item's system balance and pending reservations at the end of `date`
// ("YYYY-MM-DD"). { date, systemBalance, reserved }.
export async function getAdjustPreview(itemId: Id, date: string, { signal }: RequestOptions = {}): Promise<AdjustPreview> {
  const { data } = await api.get<AdjustPreview>('/transactions/adjust/preview', { params: { itemId, date }, signal })
  return data
}

// Admin: sets the item's balance on `date` to a physical count. { verified, transaction, item };
// verified (no entry saved) when the count matches the system balance.
export async function adjustToCount({
  itemId,
  date,
  countedQuantity,
  notes,
}: {
  itemId: Id
  date: string
  countedQuantity: number
  notes?: string
}): Promise<AdjustResult> {
  const { data } = await api.post<AdjustResult>('/transactions/adjust', { itemId, date, countedQuantity, notes })
  return data
}

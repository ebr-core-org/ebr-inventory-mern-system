import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Button from '../../components/ui/Button'
import ActiveFilters from '../../components/filters/ActiveFilters'
import FilterDropdown from '../../components/filters/FilterDropdown'
import SortSelect from '../../components/filters/SortSelect'
import { getErrorMessage } from '../../api/auth'
import { getItemTransactions } from '../../api/items'
import { getTransactions } from '../../api/transactions'
import { useLiveUpdates } from '../../hooks/useLiveUpdates'
import { useAuth } from '../auth/useAuth'
import AddItemPanel from '../items/AddItemPanel'
import AddTransactionPanel from '../add-transaction/AddTransactionPanel'
import StockTransferPanel from '../stock-transfer/StockTransferPanel'
import { useCostCenter } from '../costCenter/useCostCenter'
import TransactionDetailsPanel from './TransactionDetailsPanel'
import TransactionTable from './TransactionTable'
import { formatNumber, pluralize } from '../../utils/format'
import { EMPTY_FILTERS, countActiveFilters, filterChips, readFilters } from '../../utils/filters'
import { can } from '../../utils/permissions'
import { TRANSACTION_SORTS, readSort } from '../../utils/sorts'
import { applyParamChanges } from '../../utils/params'
import plusIcon from '../../assets/icons/plus.svg'
import searchIcon from '../../assets/icons/search.svg'
import Icon from '../../components/ui/Icon'
import type { Filters } from '../../utils/filters'
import type { FullItem, Id, LedgerEntry, TransactionList } from '../../api/types'
import './TransactionsPage.css'

const PAGE_SIZE = 10
const SEARCH_DELAY_MS = 300
// Saves from other PCs that land within this window cause a single re-fetch.
const LIVE_REFRESH_DELAY_MS = 300

// The last finished request; view is the URL it was for.
interface ListResponse {
  key: string | null
  view?: string
  data: TransactionList | null
  error: string
}

type Panel = 'item' | 'transaction' | 'transfer' | 'details'

// Live updates waiting for the next re-fetch.
interface PendingLive {
  itemIds: Set<string | undefined>
  everything: boolean
  timer: ReturnType<typeof setTimeout> | undefined
}

export default function TransactionsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const search = searchParams.get('search') ?? ''
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const filters = useMemo(() => readFilters(searchParams), [searchParams])
  const sort = readSort(searchParams, TRANSACTION_SORTS)
  const entryFilters = useMemo(() => ({ type: filters.type, from: filters.from, to: filters.to }), [filters])
  const activeFilterCount = countActiveFilters(filters)

  const [searchText, setSearchText] = useState(search)
  const [reloadKey, setReloadKey] = useState(0)
  // The last finished request. It's loading while that isn't the current request.
  const [response, setResponse] = useState<ListResponse>({ key: null, data: null, error: '' })
  const [error, setError] = useState('')

  const [collapsed, setCollapsed] = useState(() => new Set<Id>())
  const [expandedEntries, setExpandedEntries] = useState(() => new Map<Id, LedgerEntry[]>())
  const [loadingAll, setLoadingAll] = useState<Id | null>(null)

  const [panel, setPanel] = useState<Panel | null>(null)
  const [selectedEntryId, setSelectedEntryId] = useState<Id | null>(null) // the 'details' panel's entry
  const { user } = useAuth()
  const canAddItems = can(user, 'addItems')
  // Stock Transfer needs two cost centers to move stock between (admins have all of them).
  const { allowed } = useCostCenter()
  // viewTransactions alone is read-only: no Add Transaction or Stock Transfer.
  const canAddTransactions = can(user, 'addTransactions')
  const canTransfer = canAddTransactions && allowed.length > 1
  const [itemsAddedThisSession, setItemsAddedThisSession] = useState<FullItem[]>([])
  // Item description for the Add Item panel when it's opened from a search that found nothing.
  const [newItemCode, setNewItemCode] = useState('')

  const updateParams = useCallback(
    (changes: Record<string, string | string[] | null>) => {
      // A new page or search shows different items, so drop their "View all" lists.
      setExpandedEntries(new Map())
      setSearchParams(
        (prev) => applyParamChanges(prev, changes),
        { replace: true },
      )
    },
    [setSearchParams],
  )

  // Push the search box into the URL after the user stops typing.
  useEffect(() => {
    if (searchText.trim() === search) return
    const timer = setTimeout(() => updateParams({ search: searchText.trim(), page: null }), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [searchText, search, updateParams])

  // Search, page and filters: everything in the URL.
  const view = searchParams.toString()
  const requestKey = `${view}|${reloadKey}`
  useEffect(() => {
    const controller = new AbortController()
    getTransactions({ search, page, limit: PAGE_SIZE, filters, sort }, { signal: controller.signal })
      .then((data) => {
        setResponse({ key: requestKey, view, data, error: '' })
        setError('')
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(err, 'Could not load transactions.')
        setResponse((prev) => ({ key: requestKey, view, data: prev.data, error: message }))
      })
    return () => controller.abort()
  }, [search, page, filters, sort, view, requestKey])

  const { data } = response
  const isLoading = response.key !== requestKey
  // Only dim the table when moving to another page or search, not on background refreshes.
  const isChangingView = isLoading && response.view !== view
  const shownError = response.error || error

  const reload = useCallback(() => setReloadKey((k) => k + 1), [])

  // Live updates from other PCs: re-fetch the page once, and refresh any open
  // "View all" lists of the items that changed (all of them after a reconnect).
  const expandedIdsRef = useRef<Id[]>([])
  useEffect(() => {
    expandedIdsRef.current = [...expandedEntries.keys()]
  }, [expandedEntries])

  const pendingLive = useRef<PendingLive>({ itemIds: new Set(), everything: false, timer: undefined })
  useEffect(() => () => clearTimeout(pendingLive.current.timer), [])

  useLiveUpdates(({ itemId, reconnected }) => {
    const pending = pendingLive.current
    if (reconnected) pending.everything = true
    else pending.itemIds.add(itemId)

    clearTimeout(pending.timer)
    pending.timer = setTimeout(() => {
      const { itemIds, everything } = pending
      pendingLive.current = { itemIds: new Set(), everything: false, timer: undefined }

      reload()
      for (const id of expandedIdsRef.current) {
        if (!everything && !itemIds.has(id)) continue
        getItemTransactions(id, entryFilters)
          .then(({ transactions }) =>
            setExpandedEntries((prev) => (prev.has(id) ? new Map(prev).set(id, transactions) : prev)),
          )
          .catch(() => {}) // the list keeps its last entries; the next change retries
      }
    }, LIVE_REFRESH_DELAY_MS)
  })
  const closePanel = useCallback(() => setPanel(null), [])

  // A reservation was confirmed out or cancelled here: re-fetch the page and the item's
  // "View all" list, if it's open (this tab skips its own live update).
  function handleEntryChanged(itemId: Id) {
    reload()
    if (!expandedIdsRef.current.includes(itemId)) return
    getItemTransactions(itemId, entryFilters)
      .then(({ transactions }) =>
        setExpandedEntries((prev) => (prev.has(itemId) ? new Map(prev).set(itemId, transactions) : prev)),
      )
      .catch(() => {})
  }

  const handleItemAdded = useCallback(
    (item: FullItem) => {
      setItemsAddedThisSession((items) => [item, ...items])
      reload()
    },
    [reload],
  )

  function toggleGroup(id: Id) {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function viewAll(id: Id) {
    setLoadingAll(id)
    try {
      const { transactions } = await getItemTransactions(id, entryFilters)
      setExpandedEntries((prev) => new Map(prev).set(id, transactions))
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the transactions for this item.'))
    } finally {
      setLoadingAll(null)
    }
  }

  function showLess(id: Id) {
    setExpandedEntries((prev) => {
      const next = new Map(prev)
      next.delete(id)
      return next
    })
  }

  function applyFilters(next: Filters) {
    updateParams({ ...next, page: null })
  }

  function clearSearchAndFilters() {
    setSearchText('')
    updateParams({ ...EMPTY_FILTERS, search: null, page: null })
  }

  const total = data?.total ?? 0
  const totalPages = data?.totalPages ?? 1
  const first = total ? (page - 1) * PAGE_SIZE + 1 : 0
  const last = Math.min(page * PAGE_SIZE, total)

  return (
    <div className="workspace">
      <section className="workspace-content">
        <header className="page-header">
          <div className="page-actions">
            {canTransfer && (
              <Button variant="secondary" onClick={() => setPanel('transfer')} aria-pressed={panel === 'transfer'}>
                Stock Transfer
              </Button>
            )}
            {canAddTransactions && (
              <Button onClick={() => setPanel('transaction')} aria-pressed={panel === 'transaction'}>
                <Icon src={plusIcon} tone="current" />
                Add Transaction
              </Button>
            )}
          </div>
        </header>

        <div className="toolbar">
          <div className="toolbar-search">
            <label className="search-input">
              <Icon src={searchIcon} tone="faint" />
              <input
                type="search"
                placeholder="Search by item ID, description, brand or customer"
                aria-label="Search transactions"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
            </label>
            <FilterDropdown filters={filters} onApply={applyFilters} withEntryFilters />
          </div>
          <SortSelect options={TRANSACTION_SORTS} value={sort} onChange={(next) => updateParams({ sort: next, page: null })} />
        </div>

        <ActiveFilters
          chips={filterChips(filters)}
          onChange={applyFilters}
          onClearAll={() => applyFilters(EMPTY_FILTERS)}
          summary={
            data?.summary && (
              <>
                <strong>{pluralize(total, 'item')}</strong> · IN total <strong>{formatNumber(data.summary.in)}</strong> ·
                OUT total <strong>{formatNumber(data.summary.out)}</strong>
                {data.summary.reserve > 0 && (
                  <>
                    {' '}
                    · Reserved <strong>{formatNumber(data.summary.reserve)}</strong>
                  </>
                )}
                {data.summary.adjust !== 0 && data.summary.adjust != null && (
                  <>
                    {' '}
                    · Count adjustments{' '}
                    <strong>
                      {data.summary.adjust > 0 ? '+' : '−'}
                      {formatNumber(Math.abs(data.summary.adjust))}
                    </strong>
                  </>
                )}
              </>
            )
          }
        />

        {shownError && (
          <div className="page-error" role="alert">
            {shownError}
            <Button variant="secondary" size="sm" onClick={reload}>
              Try again
            </Button>
          </div>
        )}

        <div className={`table-card ${isChangingView ? 'is-loading' : ''}`} aria-busy={isLoading}>
          {data && data.groups.length > 0 && (
            <TransactionTable
              groups={data.groups}
              collapsed={collapsed}
              expandedEntries={expandedEntries}
              loadingAll={loadingAll}
              onToggle={toggleGroup}
              onViewAll={viewAll}
              onShowLess={showLess}
              selectedEntryId={panel === 'details' ? selectedEntryId : null}
              onSelectEntry={(id) => {
                setSelectedEntryId(id)
                setPanel('details')
              }}
            />
          )}

          {data && data.groups.length === 0 && (
            <div className="table-empty">
              {search || activeFilterCount ? (
                <>
                  <p>{search ? `No items match “${search}”` : 'No items match'}{activeFilterCount ? ' with these filters.' : '.'}</p>
                  {search && canAddItems && <p className="table-empty-question">Do you want to add this item?</p>}
                  <div className="table-empty-actions">
                    {search && canAddItems && (
                      <Button
                        size="sm"
                        onClick={() => {
                          // An item ID (ITM-01234) isn't a description, so don't fill it in.
                          setNewItemCode(/^ITM-\d+$/i.test(search) ? '' : search)
                          setPanel('item')
                        }}
                      >
                        <Icon src={plusIcon} tone="current" />
                        Add Item
                      </Button>
                    )}
                    <Button variant="secondary" size="sm" onClick={clearSearchAndFilters}>
                      {activeFilterCount ? 'Clear search and filters' : 'Clear search'}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p>
                    {canAddItems
                      ? 'No items yet. Add your first item to start recording transactions.'
                      : 'No items yet. Ask an admin to add items before recording transactions.'}
                  </p>
                  {canAddItems && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setNewItemCode('')
                        setPanel('item')
                      }}
                    >
                      <Icon src={plusIcon} tone="current" />
                      Add Item
                    </Button>
                  )}
                </>
              )}
            </div>
          )}

          {!data && isLoading && <div className="table-empty">Loading transactions…</div>}

          {data && total > 0 && (
            <footer className="table-footer">
              <span>
                Showing {formatNumber(first)}–{formatNumber(last)} of {formatNumber(total)} items ·{' '}
                {sort ? `by ${TRANSACTION_SORTS.find((o) => o.value === sort)!.label.toLowerCase()}` : 'most recent activity first'}
              </span>
              <div className="table-pager">
                <span className="table-page-count">
                  Page {formatNumber(page)} of {formatNumber(totalPages)}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => updateParams({ page: page - 1 > 1 ? String(page - 1) : null })}
                >
                  Previous
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => updateParams({ page: String(page + 1) })}
                >
                  Next
                </Button>
              </div>
            </footer>
          )}
        </div>
      </section>

      {panel === 'item' && canAddItems && (
        <AddItemPanel
          // A new search starts a fresh form.
          key={newItemCode}
          initialCode={newItemCode}
          onClose={closePanel}
          onAdded={handleItemAdded}
          addedThisSession={itemsAddedThisSession}
        />
      )}
      {panel === 'transaction' && canAddTransactions && <AddTransactionPanel onClose={closePanel} onSaved={reload} />}
      {panel === 'transfer' && canTransfer && <StockTransferPanel onClose={closePanel} onSaved={reload} />}
      {panel === 'details' && (
        <TransactionDetailsPanel
          key={selectedEntryId}
          transactionId={selectedEntryId!}
          onClose={closePanel}
          onChanged={handleEntryChanged}
        />
      )}
    </div>
  )
}

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import Button from '../../components/ui/Button'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import CopyText from '../../components/ui/CopyText'
import SegmentedControl from '../../components/ui/SegmentedControl'
import ActiveFilters from '../../components/filters/ActiveFilters'
import FilterDropdown from '../../components/filters/FilterDropdown'
import SortSelect from '../../components/filters/SortSelect'
import { getErrorMessage } from '../../api/auth'
import {
  archiveItem,
  batchItems,
  exportItemList,
  exportItems,
  getItems,
  getLatestImport,
  importItems,
  markBalanceCorrect,
  restoreItem,
  undoImport,
  unmarkBalanceCorrect,
} from '../../api/items'
import { useLiveUpdates } from '../../hooks/useLiveUpdates'
import { formatDate, formatDateWithTime, formatNumber, pluralize } from '../../utils/format'
import { EMPTY_FILTERS, countActiveFilters, filterChips, readFilters } from '../../utils/filters'
import searchIcon from '../../assets/icons/search.svg'
import plusIcon from '../../assets/icons/plus.svg'
import uploadIcon from '../../assets/icons/upload.svg'
import downloadIcon from '../../assets/icons/download.svg'
import checkIcon from '../../assets/icons/check-circle.svg'
import closeIcon from '../../assets/icons/close.svg'
import EditItemPanel from './EditItemPanel'
import AddItemPanel from './AddItemPanel'
import AdjustCountPanel from '../adjust-count/AdjustCountPanel'
import { useAuth } from '../auth/useAuth'
import { useCostCenter } from '../costCenter/useCostCenter'
import { costCenterLabel } from '../../utils/costCenters'
import { can } from '../../utils/permissions'
import { ITEM_SORTS, readSort } from '../../utils/sorts'
import { applyParamChanges } from '../../utils/params'
import Icon from '../../components/ui/Icon'
import '../transactions/TransactionsPage.css'
import type { SegmentedOption } from '../../components/ui/SegmentedControl'
import type { Filters } from '../../utils/filters'
import type {
  BalanceCheck,
  BasicItem,
  BatchAction,
  FullItem,
  Id,
  ImportResult as ImportSummary,
  Item,
  ItemList,
  LatestImport,
} from '../../api/types'
import './ItemsPage.css'

const PAGE_SIZE = 50
const VIEW_OPTIONS: SegmentedOption<'active' | 'archived'>[] = [
  { value: 'active', label: 'Active' },
  { value: 'archived', label: 'Archived' },
]
const SEARCH_DELAY_MS = 300
// all: every item matching the current search, filters and view, on every page.
interface Selection {
  // The search + filters + view it belongs to (see selectionScope).
  scope: string | null
  ids: Set<Id>
  all: boolean
}
const NO_SELECTION: Selection = { scope: null, ids: new Set(), all: false }

// An import's result, with the file it came from.
type ImportShown = ImportSummary & { fileName: string }

// The batch actions on ticked rows. Restore is for the Archived view, the others for Active.
const BATCH_ACTIONS: Record<BatchAction, { verb: string; tone: 'danger' | 'primary'; done: string }> = {
  archive: { verb: 'Archive', tone: 'danger', done: 'archived. Find them under Archived to restore them.' },
  restore: { verb: 'Restore', tone: 'primary', done: 'restored.' },
  balance_check: { verb: 'Mark correct balance for', tone: 'primary', done: 'marked as correct balance.' },
  balance_uncheck: { verb: 'Unmark correct balance for', tone: 'primary', done: 'unmarked.' },
}

// Every unique item with its item ID, for users with viewItems; Add Item with addItems.
// Everyone sees the current ending balance and can export the item list (with the page's search,
// filters and sort) as Excel. With viewItemStock: the stock filter and the last
// transaction date (the API leaves them out otherwise). Admins also get: Excel import and
// export, Edit / Archive per item, the Archived view (with Restore), and ticked rows
// (or "Select all N matching") archived or restored in one go, and the "Correct balance" mark
// (the balance matches the actual count as of a date), per item or for ticked rows.
export default function ItemsPage() {
  const { user } = useAuth()
  // Only logged-in users reach the Items page.
  const isAdmin = user!.role === 'admin'
  const { costCenter } = useCostCenter()
  const canAddItems = can(user, 'addItems')
  // Edit item details only; archive, restore and the balance check stay admin-only.
  const canEditItems = can(user, 'editItems')
  const hasRowActions = isAdmin || canEditItems
  const seesStock = can(user, 'viewItemStock')
  const [searchParams, setSearchParams] = useSearchParams()
  const search = searchParams.get('search') ?? ''
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const isArchivedView = isAdmin && searchParams.get('archived') === '1'
  // The Items page only uses the item filters (stock, balance, last transaction, date added, added by,
  // category, brand). Last transaction needs viewItemStock, like the column.
  const filters = useMemo(() => {
    const { stock, checked, transacted, added, addedBy, category, brand } = readFilters(searchParams)
    return { ...EMPTY_FILTERS, stock, checked, transacted: seesStock ? transacted : '', added, addedBy, category, brand }
  }, [searchParams, seesStock])
  const sort = readSort(searchParams, ITEM_SORTS)

  const [searchText, setSearchText] = useState(search)
  const [reloadKey, setReloadKey] = useState(0)
  // The last finished request. It's loading while that isn't the current request.
  const [response, setResponse] = useState<{ key: string | null; data: ItemList | null; error: string }>({
    key: null,
    data: null,
    error: '',
  })
  const [error, setError] = useState('')

  const fileInputRef = useRef<HTMLInputElement>(null)
  // The chosen Excel file, until the admin confirms the warehouse it goes into.
  const [confirmImport, setConfirmImport] = useState<{ file: File; isBusy: boolean; error: string } | null>(null)
  const [isExporting, setIsExporting] = useState(false)
  const [isExportingList, setIsExportingList] = useState(false)
  const [importResult, setImportResult] = useState<ImportShown | null>(null)
  const [latestImport, setLatestImport] = useState<LatestImport | null>(null) // what Undo import would undo
  const [confirmUndo, setConfirmUndo] = useState<{ isBusy: boolean; error: string } | null>(null)

  const [editing, setEditing] = useState<Item | null>(null)
  const [isAdjusting, setIsAdjusting] = useState(false) // Adjust to Count panel (admin)
  const [isAdding, setIsAdding] = useState(false)
  const [addedThisSession, setAddedThisSession] = useState<FullItem[]>([])
  const [confirmArchive, setConfirmArchive] = useState<{ item: Item; isBusy: boolean; error: string } | null>(null)
  const [restoringId, setRestoringId] = useState<Id | null>(null)
  const [checkingId, setCheckingId] = useState<Id | null>(null) // marking / unmarking "Correct balance"
  const [notice, setNotice] = useState('')

  // The selection belongs to one search + filters + view (page excluded, so it survives
  // paging). Changing any of them drops it.
  const selectionScope = useMemo(() => {
    const scope = new URLSearchParams(searchParams)
    scope.delete('page')
    return scope.toString()
  }, [searchParams])
  const [selectionState, setSelectionState] = useState(NO_SELECTION)
  const selection = selectionState.scope === selectionScope ? selectionState : NO_SELECTION
  const [confirmBatch, setConfirmBatch] = useState<{ action: BatchAction; isBusy: boolean; error: string } | null>(null)

  const updateParams = useCallback(
    (changes: Record<string, string | string[] | null>) => {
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

  const requestKey = `${searchParams.toString()}|${reloadKey}`
  useEffect(() => {
    const controller = new AbortController()
    getItems({ search, page, limit: PAGE_SIZE, filters, archived: isArchivedView, sort }, { signal: controller.signal })
      .then((data) => setResponse({ key: requestKey, data, error: '' }))
      .catch((err) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(err, 'Could not load items.')
        setResponse((prev) => ({
          key: requestKey,
          data: prev.data,
          error: message,
        }))
      })
    return () => controller.abort()
  }, [search, page, filters, isArchivedView, sort, requestKey])

  const { data } = response
  const isLoading = response.key !== requestKey
  const shownError = response.error || error

  const reload = useCallback(() => setReloadKey((k) => k + 1), [])
  useLiveUpdates(reload)

  // Admins can undo the newest import. Refreshed with the list, so it follows other tabs' imports.
  useEffect(() => {
    if (!isAdmin) return
    let isCurrent = true
    getLatestImport()
      .then((found) => isCurrent && setLatestImport(found))
      .catch(() => isCurrent && setLatestImport(null))
    return () => {
      isCurrent = false
    }
  }, [isAdmin, reloadKey])

  function handleFileChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // so choosing the same file again still triggers a change
    if (file) setConfirmImport({ file, isBusy: false, error: '' })
  }

  async function handleImport() {
    // The Import dialog only opens once a file is chosen.
    const { file } = confirmImport!
    setConfirmImport({ file, isBusy: true, error: '' })
    setImportResult(null)
    setError('')
    try {
      setImportResult({ fileName: file.name, ...(await importItems(file)) })
      setConfirmImport(null)
      reload()
    } catch (err) {
      setConfirmImport({ file, isBusy: false, error: getErrorMessage(err, 'Could not import the file.') })
    }
  }

  async function handleUndoImport() {
    // The Undo dialog only opens while there's an import to undo.
    const target = latestImport!
    setConfirmUndo({ isBusy: true, error: '' })
    try {
      const { removed } = await undoImport(target._id)
      setConfirmUndo(null)
      setImportResult((result) => (result?.importId === target._id ? null : result))
      setNotice(`Undid the import of ${target.fileName || 'the Excel file'}: ${pluralize(removed, 'item')} removed.`)
      reload()
    } catch (err) {
      setConfirmUndo({ isBusy: false, error: getErrorMessage(err, 'Could not undo the import.') })
    }
  }

  function handleSaved(item: Item) {
    setEditing(null)
    setNotice(`${item.itemId} · ${item.code} was saved.`)
    reload()
  }

  async function handleArchive() {
    const { item } = confirmArchive!
    setConfirmArchive({ item, isBusy: true, error: '' })
    try {
      await archiveItem(item._id)
      setConfirmArchive(null)
      if (editing?._id === item._id) setEditing(null)
      setNotice(`${item.itemId} · ${item.code} was archived. Find it under Archived to restore it.`)
      reload()
    } catch (err) {
      setConfirmArchive({
        item,
        isBusy: false,
        error: getErrorMessage(err, 'Could not archive the item.'),
      })
    }
  }

  async function handleRestore(item: Item) {
    setRestoringId(item._id)
    setError('')
    try {
      await restoreItem(item._id)
      setNotice(`${item.itemId} · ${item.code} was restored.`)
      reload()
    } catch (err) {
      setError(getErrorMessage(err, 'Could not restore the item.'))
    } finally {
      setRestoringId(null)
    }
  }

  async function handleToggleCheck(item: Item) {
    setCheckingId(item._id)
    setError('')
    let updated: Item | undefined
    try {
      if (item.balanceCheck) {
        updated = await unmarkBalanceCorrect(item._id)
        setNotice(`${item.itemId} · ${item.code}: "Correct balance" removed.`)
      } else {
        updated = await markBalanceCorrect(item._id)
        setNotice(`${item.itemId} · ${item.code} was marked as correct balance.`)
      }
      setEditing((current) => (current?._id === item._id ? { ...current, balanceCheck: updated?.balanceCheck ?? null } : current))
      reload()
    } catch (err) {
      setError(getErrorMessage(err, 'Could not update the item.'))
    } finally {
      setCheckingId(null)
    }
  }

  const setSelection = (ids: Set<Id>, all = false) => setSelectionState({ scope: selectionScope, ids, all })
  const clearSelection = () => setSelectionState(NO_SELECTION)

  function toggleRow(id: Id) {
    // In "all matching" mode, unticking a row falls back to this page's rows.
    const ids = new Set(selection.all ? items.map((item) => item._id) : selection.ids)
    if (ids.has(id)) ids.delete(id)
    else ids.add(id)
    setSelection(ids)
  }

  function togglePage() {
    const ids = new Set(selection.ids)
    if (isPageSelected) items.forEach((item) => ids.delete(item._id))
    else items.forEach((item) => ids.add(item._id))
    setSelection(ids)
  }

  async function handleBatch() {
    const { action } = confirmBatch!
    setConfirmBatch({ action, isBusy: true, error: '' })
    try {
      const { stock, checked, transacted, added, addedBy, category, brand } = filters
      const count = await batchItems(
        action,
        selection.all
          ? { all: true, query: { search, stock, checked, transacted, added, addedBy, category, brand } }
          : { ids: [...selection.ids] },
      )
      setConfirmBatch(null)
      clearSelection()
      setEditing(null)
      setNotice(`${pluralize(count, 'item')} ${BATCH_ACTIONS[action].done}`)
      reload()
    } catch (err) {
      setConfirmBatch({
        action,
        isBusy: false,
        error: getErrorMessage(err, 'Could not update the items.'),
      })
    }
  }

  async function handleExport() {
    setIsExporting(true)
    setError('')
    try {
      await exportItems()
    } catch (err) {
      setError(getErrorMessage(err, 'Could not export the items.'))
    } finally {
      setIsExporting(false)
    }
  }

  async function handleExportList() {
    setIsExportingList(true)
    setError('')
    try {
      await exportItemList({ search, filters, sort })
    } catch (err) {
      setError(getErrorMessage(err, 'Could not export the item list.'))
    } finally {
      setIsExportingList(false)
    }
  }

  // Without viewItemStock the API leaves out some fields (BasicItem); those are only read when seesStock.
  const items = (data?.items ?? []) as Item[]
  const total = data?.total ?? 0
  const totalPages = data?.totalPages ?? 1
  const first = total ? (page - 1) * PAGE_SIZE + 1 : 0
  const last = Math.min(page * PAGE_SIZE, total)
  const isFiltered = Boolean(search || countActiveFilters(filters))

  const isRowSelected = (id: Id) => selection.all || selection.ids.has(id)
  const selectedOnPage = items.filter((item) => isRowSelected(item._id)).length
  const isPageSelected = items.length > 0 && selectedOnPage === items.length
  const selectedCount = selection.all ? total : selection.ids.size
  const batchVerb = confirmBatch ? BATCH_ACTIONS[confirmBatch.action].verb : undefined
  const openBatch = (action: BatchAction) => setConfirmBatch({ action, isBusy: false, error: '' })

  function applyFilters(next: Filters) {
    updateParams({ ...next, page: null })
  }

  return (
    <div className="workspace">
      <section className="workspace-content">
        <header className="page-header">
          <h1>All Items</h1>
          {!isArchivedView && (
            <div className="page-actions">
              {canAddItems && (
                <Button
                  onClick={() => {
                    setEditing(null)
                    setIsAdjusting(false)
                    setIsAdding(true)
                  }}
                  aria-pressed={isAdding}
                >
                  <Icon src={plusIcon} tone="current" />
                  Add Item
                </Button>
              )}
              {isAdmin && (
                <>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setEditing(null)
                      setIsAdding(false)
                      setIsAdjusting(true)
                    }}
                    aria-pressed={isAdjusting}
                  >
                    Adjust to Count
                  </Button>
                  <input ref={fileInputRef} type="file" accept=".xlsx,.xlsm" hidden onChange={handleFileChosen} />
                  <Button variant="secondary" onClick={() => fileInputRef.current?.click()}>
                    <Icon src={uploadIcon} />
                    Import Excel
                  </Button>
                  {latestImport && (
                    <Button
                      variant="secondary"
                      onClick={() => setConfirmUndo({ isBusy: false, error: '' })}
                      title={`Undo the import of ${latestImport.fileName || 'the Excel file'}`}
                    >
                      Undo Import
                    </Button>
                  )}
                  <Button variant="secondary" onClick={handleExport} isLoading={isExporting}>
                    {!isExporting && <Icon src={downloadIcon} />}
                    Export Excel
                  </Button>
                </>
              )}
              <Button variant="secondary" onClick={handleExportList} isLoading={isExportingList}>
                {!isExportingList && <Icon src={downloadIcon} />}
                Export Item List
              </Button>
            </div>
          )}
        </header>

        {importResult && (
          <ImportResult
            result={importResult}
            onDismiss={() => setImportResult(null)}
            onUndo={
              importResult.importId && importResult.importId === latestImport?._id
                ? () => setConfirmUndo({ isBusy: false, error: '' })
                : null
            }
          />
        )}
        {notice && (
          <div className="panel-alert panel-alert-success items-notice" role="status">
            <Icon src={checkIcon} tone="success" size={20} />
            <p>{notice}</p>
            <button type="button" className="import-result-close" onClick={() => setNotice('')} aria-label="Dismiss">
              <Icon src={closeIcon} size={20} />
            </button>
          </div>
        )}

        <div className="toolbar">
          <div className="toolbar-search">
            <label className="search-input">
              <Icon src={searchIcon} tone="faint" />
              <input
                type="search"
                placeholder="Search by item ID, description, brand or type"
                aria-label="Search items"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
            </label>

            <FilterDropdown
              filters={filters}
              onApply={applyFilters}
              align="start"
              withStock={seesStock}
              withAdded
              withChecked
              withTransacted={seesStock}
            />
          </div>
          <SortSelect options={ITEM_SORTS} value={sort} onChange={(next) => updateParams({ sort: next, page: null })} />
          {isAdmin && (
            <SegmentedControl
              label="Show"
              hideLabel
              name="items-view"
              options={VIEW_OPTIONS}
              value={isArchivedView ? 'archived' : 'active'}
              onChange={(view) => {
                setNotice('')
                updateParams({
                  archived: view === 'archived' ? '1' : null,
                  page: null,
                })
              }}
            />
          )}
        </div>

        <ActiveFilters
          chips={filterChips(filters, { addedByNames: data?.addedByNames })}
          onChange={applyFilters}
          onClearAll={() => applyFilters(EMPTY_FILTERS)}
          summary={
            data && (
              <>
                <strong>{pluralize(total, 'item')}</strong> match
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

        <div className={`table-card ${isLoading && data ? 'is-loading' : ''}`} aria-busy={isLoading}>
          {selectedCount > 0 && (
            <div className="items-bulk-bar" role="region" aria-label="Selected items">
              <span className="items-bulk-count">
                {selection.all
                  ? `All ${pluralize(total, 'matching item')} selected`
                  : `${formatNumber(selectedCount)} selected`}
              </span>
              {!selection.all && isPageSelected && total > selectedCount && (
                <button type="button" className="filter-link" onClick={() => setSelection(new Set(), true)}>
                  Select all {pluralize(total, 'matching item')}
                </button>
              )}
              <button type="button" className="filter-link" onClick={clearSelection}>
                Clear selection
              </button>
              {isArchivedView ? (
                <Button size="sm" className="items-bulk-action" onClick={() => openBatch('restore')}>
                  Restore {selection.all ? 'all' : 'selected'}
                </Button>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="items-bulk-action"
                    onClick={() => openBatch('balance_check')}
                  >
                    Mark correct balance
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => openBatch('balance_uncheck')}>
                    Unmark
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => openBatch('archive')}>
                    Archive {selection.all ? 'all' : 'selected'}
                  </Button>
                </>
              )}
            </div>
          )}

          {items.length > 0 && (
            <div className="items-table-scroll">
              <table className="items-table">
                <thead>
                  <tr>
                    {isAdmin && (
                      <th className="items-select-col">
                        <input
                          type="checkbox"
                          aria-label="Select all items on this page"
                          checked={isPageSelected}
                          ref={(el) => {
                            if (el) el.indeterminate = selectedOnPage > 0 && !isPageSelected
                          }}
                          onChange={togglePage}
                        />
                      </th>
                    )}
                    <th>Item ID</th>
                    <th>Category</th>
                    <th>Item Description</th>
                    <th>Brand name</th>
                    <th className="is-number">Balance</th>
                    {seesStock && <th>Last transaction</th>}
                    {hasRowActions && <th className="items-actions-col" aria-label="Actions" />}
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item._id} className={isRowSelected(item._id) ? 'is-selected' : ''}>
                      {isAdmin && (
                        <td className="items-select-col">
                          <input
                            type="checkbox"
                            aria-label={`Select ${item.itemId}`}
                            checked={isRowSelected(item._id)}
                            onChange={() => toggleRow(item._id)}
                          />
                        </td>
                      )}
                      <td className="items-id">
                        <CopyText text={item.itemId} className="items-id" />
                      </td>
                      <td className="items-muted">{item.category || '—'}</td>
                      <td className="items-code">{item.code}</td>
                      <td>{item.brand || '—'}</td>
                      <td className={`is-number ${item.balance < 0 ? 'is-negative' : ''}`}>
                        <span className="items-balance">
                          {isLowStock(item) && <LowStockTag item={item} />}
                          {item.balanceCheck && <CorrectBalanceTag check={item.balanceCheck} />}
                          {formatNumber(item.balance)}
                        </span>
                      </td>
                      {seesStock && <td className="items-muted">{formatDateWithTime(item.lastTransactionDate, item.lastTransactionAt)}</td>}
                      {hasRowActions && (
                        <td className="items-actions">
                          {isArchivedView ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleRestore(item)}
                              isLoading={restoringId === item._id}
                              aria-label={`Restore ${item.itemId}`}
                            >
                              Restore
                            </Button>
                          ) : (
                            <>
                              {canEditItems && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setIsAdding(false)
                                    setIsAdjusting(false)
                                    setEditing(item)
                                  }}
                                  aria-pressed={editing?._id === item._id}
                                  aria-label={`Edit ${item.itemId}`}
                                >
                                  Edit
                                </Button>
                              )}
                              {isAdmin && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="items-archive-btn"
                                  onClick={() =>
                                    setConfirmArchive({
                                      item,
                                      isBusy: false,
                                      error: '',
                                    })
                                  }
                                  aria-label={`Archive ${item.itemId}`}
                                >
                                  Archive
                                </Button>
                              )}
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data && items.length === 0 && (
            <div className="table-empty">
              {isFiltered ? (
                <>
                  <p>No items match these filters.</p>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearchText('')
                      updateParams({
                        ...EMPTY_FILTERS,
                        search: null,
                        page: null,
                      })
                    }}
                  >
                    Clear filters
                  </Button>
                </>
              ) : isArchivedView ? (
                <p>No archived items.</p>
              ) : (
                <p>No items yet. Import a Summary Report Excel file or add items from the Transactions page.</p>
              )}
            </div>
          )}

          {!data && isLoading && <div className="table-empty">Loading items…</div>}

          {data && total > 0 && (
            <footer className="table-footer">
              <span>
                Showing {formatNumber(first)}–{formatNumber(last)} of {pluralize(total, 'item')}
              </span>
              <div className="table-pager">
                <span className="table-page-count">
                  Page {formatNumber(page)} of {formatNumber(totalPages)}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() =>
                    updateParams({
                      page: page - 1 > 1 ? String(page - 1) : null,
                    })
                  }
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

      {editing && (
        <EditItemPanel
          key={editing._id}
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={handleSaved}
          onToggleCheck={isAdmin ? () => handleToggleCheck(editing) : undefined}
          isChecking={checkingId === editing._id}
        />
      )}
      {isAdjusting && !editing && !isAdding && isAdmin && (
        <AdjustCountPanel onClose={() => setIsAdjusting(false)} onSaved={reload} />
      )}
      {isAdding && !editing && canAddItems && (
        <AddItemPanel
          onClose={() => setIsAdding(false)}
          onAdded={(item) => {
            setAddedThisSession((list) => [item, ...list])
            reload()
          }}
          addedThisSession={addedThisSession}
        />
      )}

      {confirmBatch && (
        <ConfirmDialog
          title={`${batchVerb} ${selection.all ? 'all ' : ''}${pluralize(selectedCount, 'item')}?`}
          message={
            confirmBatch.action === 'restore' ? (
              <p>They'll be back in transactions, search, filters and exports, and can get new transactions again.</p>
            ) : confirmBatch.action === 'balance_check' ? (
              <p>
                {selection.all && 'Every item matching the current search and filters, on every page. '}
                Everyone will see their current balance as correct (matching the actual count). The mark stays,
                even when transactions change the balance, until an admin unmarks it.
              </p>
            ) : confirmBatch.action === 'balance_uncheck' ? (
              <p>
                {selection.all && 'Every item matching the current search and filters, on every page. '}
                Their "Correct balance" mark will be removed.
              </p>
            ) : (
              <p>
                {selection.all && isFiltered && 'Every item matching the current search and filters, on every page. '}
                {selection.all && !isFiltered && <strong>This is every active item. </strong>}
                They'll be hidden from transactions, search, filters and exports, and can't get new transactions. Their
                history is kept, and you can restore them from the Archived view.
              </p>
            )
          }
          confirmLabel={`${batchVerb} ${pluralize(selectedCount, 'item')}`}
          tone={BATCH_ACTIONS[confirmBatch.action].tone}
          isBusy={confirmBatch.isBusy}
          error={confirmBatch.error}
          onConfirm={handleBatch}
          onCancel={() => setConfirmBatch(null)}
        />
      )}

      {confirmImport && (
        <ConfirmDialog
          title={`Import into ${costCenterLabel(costCenter)}?`}
          message={
            <>
              <p>
                New items in <strong>{confirmImport.file.name}</strong> will be added to{' '}
                <strong>{costCenterLabel(costCenter)}</strong> with their opening balances. Items it already has are skipped.
              </p>
              <p>Wrong warehouse? Cancel, then pick the right one in the sidebar.</p>
            </>
          }
          confirmLabel={`Import into ${costCenterLabel(costCenter)}`}
          tone="primary"
          isBusy={confirmImport.isBusy}
          error={confirmImport.error}
          onConfirm={handleImport}
          onCancel={() => setConfirmImport(null)}
        />
      )}

      {confirmUndo && latestImport && (
        <ConfirmDialog
          title={`Undo the import of ${latestImport.fileName || 'the Excel file'}?`}
          message={
            <>
              <p>
                The <strong>{pluralize(latestImport.added, 'item')}</strong> it added on {formatDate(latestImport.createdAt)}
                {latestImport.createdByName && ` (by ${latestImport.createdByName})`} will be permanently deleted, with
                their opening balances. Their item IDs won't be reused.
              </p>
              <p>If any of them has had transactions since, nothing is removed.</p>
            </>
          }
          confirmLabel="Undo import"
          isBusy={confirmUndo.isBusy}
          error={confirmUndo.error}
          onConfirm={handleUndoImport}
          onCancel={() => setConfirmUndo(null)}
        />
      )}

      {confirmArchive && (
        <ConfirmDialog
          title={`Archive ${confirmArchive.item.itemId}?`}
          message={
            <p>
              <strong>{confirmArchive.item.code}</strong> will be hidden from transactions, search, filters and exports,
              and can't get new transactions. Its history is kept, and you can restore it from the Archived view.
            </p>
          }
          confirmLabel="Archive item"
          isBusy={confirmArchive.isBusy}
          error={confirmArchive.error}
          onConfirm={handleArchive}
          onCancel={() => setConfirmArchive(null)}
        />
      )}
    </div>
  )
}

// Low = 0 < balance <= the item's threshold. 0 and below already show as out of stock.
const isLowStock = (item: BasicItem) => item.lowStockThreshold != null && item.balance > 0 && item.balance <= item.lowStockThreshold

function LowStockTag({ item }: { item: BasicItem }) {
  // Only shown when isLowStock, so the item has a threshold.
  const title = `Low stock: ${formatNumber(item.balance)} left (alert at ${formatNumber(item.lowStockThreshold!)}).`
  return (
    <span className="items-low-tag" title={title} aria-label={title}>
      Low
    </span>
  )
}

// The Balance cell's green check: an admin marked the balance as matching the actual count.
function CorrectBalanceTag({ check }: { check: BalanceCheck }) {
  const title = `Correct balance as of ${formatDate(check.on)}${check.byName ? `, checked by ${check.byName}` : ''}. Balance then: ${formatNumber(check.balance)}.`
  return (
    <span className="items-correct-tag" title={title} aria-label={title} role="img">
      <Icon src={checkIcon} tone="success" size={16} />
    </span>
  )
}

// What an import did: how many items were added and which rows were skipped and why.
interface ImportResultProps {
  result: ImportShown
  onDismiss: () => void
  onUndo: (() => void) | null
}

function ImportResult({ result, onDismiss, onUndo }: ImportResultProps) {
  const { fileName, added, asOf, dated, skippedExisting, skippedDuplicates, invalid } = result
  // Rows can carry their own DATE, so the opening balances may span several days.
  const datedText =
    dated && dated.from !== dated.to ? `${formatDate(dated.from)} – ${formatDate(dated.to)}` : formatDate(dated?.from ?? asOf)
  const problems = [
    ...invalid,
    ...skippedDuplicates.map((row) => ({
      ...row,
      reason: `Same item as row ${row.sameAsRow}`,
    })),
  ].sort((a, b) => a.row - b.row)

  return (
    <section className="import-result" role="status">
      <header className="import-result-header">
        <Icon src={checkIcon} tone="success" size={20} />
        <div>
          <p className="import-result-title">
            Imported {pluralize(added, 'new item')} from {fileName}
          </p>
          <p className="import-result-meta">
            Opening balances dated {datedText}
            {skippedExisting.length > 0 &&
              ` · ${pluralize(skippedExisting.length, 'item')} already existed and were left unchanged`}
          </p>
        </div>
        {onUndo && (
          <Button variant="ghost" size="sm" onClick={onUndo}>
            Undo import
          </Button>
        )}
        <button type="button" className="import-result-close" onClick={onDismiss} aria-label="Dismiss import result">
          <Icon src={closeIcon} size={20} />
        </button>
      </header>

      {problems.length > 0 && (
        <div className="import-result-problems">
          <p>
            {pluralize(problems.length, 'row')} skipped. Fix {problems.length === 1 ? 'it' : 'them'} in Excel and import
            the file again; items already added will be skipped.
          </p>
          <ul>
            {problems.map((row) => (
              <li key={row.row}>
                <span className="import-result-row">Row {row.row}</span>
                <span className="import-result-item">
                  {[row.code, row.brand, row.typeDesign].filter(Boolean).join(' · ') || '(empty)'}
                </span>
                <span className="import-result-reason">{row.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

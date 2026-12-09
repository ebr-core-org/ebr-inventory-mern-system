import Badge from '../../components/ui/Badge'
import CopyText from '../../components/ui/CopyText'
import chevronDown from '../../assets/icons/chevron-down-sm.svg'
import chevronRight from '../../assets/icons/chevron-right-sm.svg'
import { formatDate, formatNumber, pluralize } from '../../utils/format'
import Icon from '../../components/ui/Icon'
import type { Id, LedgerEntry, TransactionGroup } from '../../api/types'
import './TransactionTable.css'

// The Qty cell: the quantity, or for a physical count the signed change it made to the balance.
function entryQuantity(entry: LedgerEntry) {
  if (entry.type !== 'ADJUST') return formatNumber(entry.quantity)
  const change = entry.adjustment ?? 0
  return change > 0 ? `+${formatNumber(change)}` : change < 0 ? `−${formatNumber(-change)}` : '0'
}

interface TransactionTableProps {
  groups: TransactionGroup[]
  // Item _ids whose entries are hidden.
  collapsed: Set<Id>
  // Item _id → all its matching entries, after View all.
  expandedEntries: Map<Id, LedgerEntry[]>
  // The item whose View all is loading.
  loadingAll: Id | null
  selectedEntryId: Id | null
  onToggle: (itemId: Id) => void
  onViewAll: (itemId: Id) => void
  onShowLess: (itemId: Id) => void
  onSelectEntry: (entryId: Id) => void
}

// Clicking an entry (or Enter / Space on it) opens its details; selectedEntryId highlights it.
export default function TransactionTable({
  groups,
  collapsed,
  expandedEntries,
  loadingAll,
  selectedEntryId,
  onToggle,
  onViewAll,
  onShowLess,
  onSelectEntry,
}: TransactionTableProps) {
  return (
    <div className="txn-table" role="table" aria-label="Transactions grouped by item">
      <div className="txn-row txn-header" role="row">
        <span className="txn-col-main" role="columnheader">
          Item Description
        </span>
        <span className="txn-col-customer" role="columnheader">
          <span className="txn-label-long">Customer name / Details</span>
          <span className="txn-label-short" aria-hidden="true">
            Customer
          </span>
        </span>
        <span className="txn-col-type" role="columnheader">
          <span className="txn-label-long">Transaction type</span>
          <span className="txn-label-short" aria-hidden="true">
            Type
          </span>
        </span>
        <span className="txn-col-qty" role="columnheader">
          <span className="txn-label-long">Quantity</span>
          <span className="txn-label-short" aria-hidden="true">
            Qty
          </span>
        </span>
        <span className="txn-col-balance" role="columnheader">
          <span className="txn-label-long">Ending balance</span>
          <span className="txn-label-short" aria-hidden="true">
            Balance
          </span>
        </span>
      </div>

      {groups.map(({ item, entries, matchCount }) => {
        const id = item._id
        const isCollapsed = collapsed.has(id)
        const allEntries = expandedEntries.get(id)
        const shown = allEntries ?? entries
        // matchCount is less than transactionCount when a type or date filter is on.
        const canViewAll = !allEntries && matchCount > entries.length
        const details = [item.brand, item.category].filter(Boolean).join(' · ')

        return (
          <div key={id} className="txn-group" role="rowgroup">
            <div className="txn-row txn-group-row" role="row">
              <div className="txn-group-item" role="cell">
                <button
                  type="button"
                  className="txn-toggle"
                  onClick={() => onToggle(id)}
                  aria-expanded={!isCollapsed}
                  aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} ${item.code}`}
                >
                  <Icon src={isCollapsed ? chevronRight : chevronDown} size={16} />
                </button>
                {item.itemId && <CopyText text={item.itemId} className="txn-group-id" />}
                <span className="txn-group-code">{item.code}</span>
                {details && <span className="txn-group-details">{details}</span>}
              </div>
              <div className="txn-group-meta" role="cell">
                <span>
                  {matchCount < item.transactionCount && `${formatNumber(matchCount)} of `}
                  {pluralize(item.transactionCount, 'transaction')}
                  {isCollapsed && item.lastTransactionDate && ` · Last on ${formatDate(item.lastTransactionDate)}`}
                </span>
                {!isCollapsed && canViewAll && (
                  <button type="button" className="txn-link" onClick={() => onViewAll(id)} disabled={loadingAll === id}>
                    {loadingAll === id ? 'Loading…' : 'View all'}
                  </button>
                )}
                {!isCollapsed && allEntries && allEntries.length > entries.length && (
                  <button type="button" className="txn-link" onClick={() => onShowLess(id)}>
                    Show less
                  </button>
                )}
              </div>
              <span className="txn-col-balance txn-group-balance" role="cell">
                {formatNumber(item.balance)}
              </span>
            </div>

            {!isCollapsed &&
              shown.map((entry) => (
                <div
                  key={entry._id}
                  className={`txn-row txn-entry-row ${entry.type === 'RESERVE' ? 'is-reserved' : ''} ${entry._id === selectedEntryId ? 'is-selected' : ''}`}
                  role="row"
                  tabIndex={0}
                  aria-selected={entry._id === selectedEntryId}
                  aria-label={`${entry.type === 'ADJUST' ? 'Physical count' : entry.type} ${entryQuantity(entry)} on ${formatDate(entry.date)}, view details`}
                  onClick={() => onSelectEntry(entry._id)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return
                    e.preventDefault()
                    onSelectEntry(entry._id)
                  }}
                >
                  <div className="txn-col-main txn-entry-date" role="cell">
                    <span className="txn-guide" aria-hidden="true" />
                    {formatDate(entry.date)}
                  </div>
                  <span
                    className={`txn-col-customer txn-entry-customer ${entry.customerName ? '' : 'is-empty'}`}
                    role="cell"
                    title={entry.customerName}
                  >
                    {entry.customerName || '—'}
                  </span>
                  <span className="txn-col-type" role="cell">
                    <Badge kind={entry.type} />
                  </span>
                  <span className="txn-col-qty" role="cell">
                    {entryQuantity(entry)}
                  </span>
                  <span
                    className={`txn-col-balance ${entry.endingBalance < 0 ? 'is-negative' : ''}`}
                    role="cell"
                  >
                    {formatNumber(entry.endingBalance)}
                  </span>
                </div>
              ))}
          </div>
        )
      })}
    </div>
  )
}

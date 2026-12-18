import { useId, useRef, useState, type KeyboardEvent } from 'react'
import Button from '../ui/Button'
import Icon from '../ui/Icon'
import { useClickOutside } from '../../hooks/useClickOutside'
import { isHideable, type ReportColumn } from '../../utils/reportColumns'
import eyeIcon from '../../assets/icons/eye.svg'
import './FilterDropdown.css'

// The "Columns" button of a report page and its checklist: unticking a column hides it on the page,
// in print and in the Excel export. Changes apply at once. Columns that are always shown (isHideable)
// aren't listed.
//   columns: the report's columns that apply now; hidden: the hidden keys; onChange(hidden).
//   lockedKeys: listed columns that can't be unticked right now, e.g. the last warehouse shown.
//   note: the text under the list.
interface ColumnsMenuProps {
  columns: ReportColumn[]
  hidden: string[]
  onChange: (hidden: string[]) => void
  lockedKeys?: string[]
  note?: string
}

export default function ColumnsMenu({
  columns,
  hidden,
  onChange,
  lockedKeys = [],
  note = 'Item description and Ending balance are always shown. Excel exports the same columns.',
}: ColumnsMenuProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverId = useId()
  const [isOpen, setIsOpen] = useState(false)
  const hideable = columns.filter(isHideable)
  const hiddenCount = hideable.filter((column) => hidden.includes(column.key)).length

  useClickOutside(rootRef, isOpen, () => setIsOpen(false))

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Escape' || !isOpen) return
    // Stop here so an open side panel doesn't also close.
    event.stopPropagation()
    setIsOpen(false)
    triggerRef.current?.focus()
  }

  function toggle(key: string, isShown: boolean) {
    const next = new Set(hidden)
    if (isShown) next.delete(key)
    else next.add(key)
    // In the report's column order, after the hidden columns that don't apply right now (e.g. Beginning
    // balance on a single day), so those are still hidden when they apply again.
    const listed = columns.map((column) => column.key)
    onChange([...hidden.filter((k) => !listed.includes(k)), ...listed.filter((k) => next.has(k))])
  }

  return (
    <div className="filter-dropdown" ref={rootRef} onKeyDown={handleKeyDown}>
      <Button
        ref={triggerRef}
        variant="secondary"
        onClick={() => setIsOpen((open) => !open)}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={popoverId}
      >
        <Icon src={eyeIcon} tone="strong" />
        Columns
        {hiddenCount > 0 && (
          <span className="filter-count" aria-label={`${hiddenCount} hidden`}>
            {hiddenCount}
          </span>
        )}
      </Button>

      {isOpen && (
        <div id={popoverId} className="filter-popover filter-popover-end" role="dialog" aria-label="Columns">
          <div className="filter-body">
            <section className="filter-section">
              <div className="filter-title-row">
                <h2 className="filter-title">Show columns</h2>
                {hiddenCount > 0 && (
                  <button type="button" className="filter-link" onClick={() => onChange([])}>
                    Show all
                  </button>
                )}
              </div>
              <div className="filter-options">
                {hideable.map((column) => (
                  <label key={column.key} className="filter-option">
                    <input
                      type="checkbox"
                      checked={!hidden.includes(column.key)}
                      disabled={lockedKeys.includes(column.key)}
                      onChange={(event) => toggle(column.key, event.target.checked)}
                    />
                    <span className="filter-option-label">{column.label}</span>
                  </label>
                ))}
              </div>
              <p className="filter-note">{note}</p>
            </section>
          </div>
        </div>
      )}
    </div>
  )
}

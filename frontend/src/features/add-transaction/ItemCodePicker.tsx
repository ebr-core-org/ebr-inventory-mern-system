import { useEffect, useId, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { searchItems } from '../../api/items'
import { formatNumber } from '../../utils/format'
import type { CostCenter, Item } from '../../api/types'
import '../../components/ui/TextField.css'
import './ItemCodePicker.css'

const SEARCH_DELAY_MS = 200

// Type-ahead for item codes (or item IDs). One code can belong to several items (different
// brand or type), so each match shows its ID, brand and type, and the user picks the exact one.
// hideLabel keeps the label for screen readers only (BRR template lines); hint is optional.
// costCenter: search that cost center instead of the one on screen (Stock Transfer).
interface ItemCodePickerProps {
  // What's typed in the box.
  value: string
  onChange: (text: string) => void
  // The picked item, or null while none is picked.
  selected: Item | null | undefined
  onSelect: (item: Item) => void
  error?: ReactNode
  hint?: ReactNode
  inputRef?: Ref<HTMLInputElement>
  label?: string
  hideLabel?: boolean
  required?: boolean
  placeholder?: string
  costCenter?: CostCenter
}

export default function ItemCodePicker({
  value,
  onChange,
  selected,
  onSelect,
  error,
  hint,
  inputRef,
  label = 'Item description',
  hideLabel = false,
  required = true,
  placeholder = 'Start typing an item description',
  costCenter,
}: ItemCodePickerProps) {
  const id = useId()
  const listId = `${id}-list`
  // Matches for the last finished search; stale while the user keeps typing.
  const [found, setFound] = useState<{ query: string; items: Item[] }>({ query: '', items: [] })
  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)

  const query = value.trim()
  const isSearching = found.query !== query
  const results = query && !selected && !isSearching ? found.items : []

  useEffect(() => {
    if (!query || selected) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      searchItems(query, { signal: controller.signal, costCenter })
        .then((items) => {
          setFound({ query, items })
          setActiveIndex(0)
        })
        .catch(() => {
          if (!controller.signal.aborted) setFound({ query, items: [] })
        })
    }, SEARCH_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query, selected, costCenter])

  function choose(item: Item) {
    onSelect(item)
    setIsOpen(false)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!isOpen || !results.length) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((i) => (i + 1) % results.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((i) => (i - 1 + results.length) % results.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(results[activeIndex])
    } else if (event.key === 'Escape') {
      // Close the list, not the whole panel.
      event.stopPropagation()
      setIsOpen(false)
    }
  }

  const showList = isOpen && !selected && query !== ''
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined

  return (
    <div className={`field item-picker ${error ? 'has-error' : ''}`}>
      <label className={hideLabel ? 'visually-hidden' : 'field-label'} htmlFor={id}>
        {label}
        {required && !hideLabel && <span className="field-required"> *</span>}
      </label>
      <div className="field-control">
        <input
          ref={inputRef}
          id={id}
          className="field-input"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && results.length ? `${listId}-${activeIndex}` : undefined}
          aria-invalid={!!error}
          aria-describedby={describedBy}
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            onChange(e.target.value)
            setIsOpen(true)
          }}
          onFocus={() => setIsOpen(true)}
          onBlur={() => setIsOpen(false)}
          onKeyDown={handleKeyDown}
        />

        {showList && (
          <ul id={listId} className="item-picker-list" role="listbox">
            {results.map((item, index) => (
              <li
                key={item._id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                className={index === activeIndex ? 'is-active' : ''}
                // mousedown, so the pick happens before the input's blur closes the list
                onMouseDown={(e) => {
                  e.preventDefault()
                  choose(item)
                }}
                onMouseEnter={() => setActiveIndex(index)}
              >
                <span className="item-picker-code">{item.code}</span>
                <span className="item-picker-details">
                  {[item.itemId, item.brand, item.category].filter(Boolean).join(' · ') || 'No brand or category'}
                </span>
                <span className="item-picker-balance">Bal. {formatNumber(item.balance)}</span>
              </li>
            ))}
            {!results.length && (
              <li className="item-picker-empty" role="presentation">
                {isSearching ? 'Searching…' : 'No items found. Add it with Add Item first.'}
              </li>
            )}
          </ul>
        )}
      </div>
      {error ? (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="field-hint">
            {hint}
          </p>
        )
      )}
    </div>
  )
}

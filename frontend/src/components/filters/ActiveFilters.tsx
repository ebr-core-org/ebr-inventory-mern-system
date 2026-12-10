import closeIcon from '../../assets/icons/close.svg'
import Icon from '../ui/Icon'
import type { ReactNode } from 'react'
import './FilterDropdown.css'

// One removable chip per active filter, "Clear all", and an optional result summary.
// chips: [{ id, label, without }], where without is the filters left when it's removed
// (see filterChips() in utils/filters.js).
interface ActiveFiltersProps<F> {
  chips: { id: string; label: string; without: F }[]
  onChange: (filters: F) => void
  onClearAll: () => void
  summary?: ReactNode
}

export default function ActiveFilters<F>({ chips, onChange, onClearAll, summary }: ActiveFiltersProps<F>) {
  if (!chips.length) return null

  return (
    <div className="active-filters" aria-label="Active filters">
      {chips.map((chip) => (
        <span key={chip.id} className="active-filter">
          {chip.label}
          <button type="button" onClick={() => onChange(chip.without)} aria-label={`Remove filter ${chip.label}`}>
            <Icon src={closeIcon} size={14} />
          </button>
        </span>
      ))}
      <button type="button" className="filter-link" onClick={onClearAll}>
        Clear all
      </button>
      {summary && <p className="active-filters-summary">{summary}</p>}
    </div>
  )
}

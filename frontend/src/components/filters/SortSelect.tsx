import { useId } from 'react'
import sortIcon from '../../assets/icons/sort.svg'
import chevronIcon from '../../assets/icons/chevron-down-sm.svg'
import Icon from '../ui/Icon'
import type { SortChoice } from '../../utils/sorts'
import './SortSelect.css'

// "Sort: …" dropdown for a list toolbar. options: [{ value, label }]; onChange gets the value.
export default function SortSelect({ options, value, onChange }: { options: SortChoice[]; value: string; onChange: (value: string) => void }) {
  const id = useId()
  return (
    <div className="sort-select">
      <Icon src={sortIcon} />
      <label htmlFor={id} className="sort-select-label">
        Sort
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Icon src={chevronIcon} size={16} className="sort-select-chevron" />
    </div>
  )
}

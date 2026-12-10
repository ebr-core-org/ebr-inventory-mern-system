import { useId, type ReactNode } from 'react'
import Icon, { type IconTone } from './Icon'
import './SegmentedControl.css'

// options: [{ value, label, icon?, tone? }]. tone ('in' | 'out' | 'reserve' | 'adjust') colors the selected option;
// 'danger' colors the option red whether or not it's selected.
// hideLabel keeps the label for screen readers only, e.g. inside a toolbar.
export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
  // An SVG from assets/icons, shown before the label.
  icon?: string
  tone?: IconTone
}

interface SegmentedControlProps<T extends string> {
  label: ReactNode
  options: SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  name?: string
  hideLabel?: boolean
}

export default function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  name,
  hideLabel = false,
}: SegmentedControlProps<T>) {
  const labelId = useId()

  return (
    <div className="segmented-field">
      <span id={labelId} className={hideLabel ? 'visually-hidden' : 'field-label'}>
        {label}
      </span>
      <div className="segmented" role="radiogroup" aria-labelledby={labelId}>
        {options.map((option) => (
          <label
            key={option.value}
            className={`segmented-option ${option.tone ? `segmented-${option.tone}` : ''} ${
              value === option.value ? 'is-selected' : ''
            }`}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            {option.icon && <Icon src={option.icon} tone={option.tone} size={6} />}
            {option.label}
          </label>
        ))}
      </div>
    </div>
  )
}

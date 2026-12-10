import { useId, type ComponentProps, type ReactNode } from 'react'
import Icon from './Icon'
import './TextField.css'

// ComponentProps includes ref (React 19 passes it as a prop; it lands on the <input>).
interface TextFieldProps extends ComponentProps<'input'> {
  label?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  // Shown inside the field's right end, e.g. a button.
  endAdornment?: ReactNode
  // An SVG from assets/icons, shown inside the field's right end.
  endIcon?: string
}

export default function TextField({
  label,
  hint,
  error,
  endAdornment,
  endIcon,
  required,
  className = '',
  ...inputProps
}: TextFieldProps) {
  const id = useId()
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined

  return (
    <div className={`field ${error ? 'has-error' : ''} ${className}`}>
      {label && (
        <label className="field-label" htmlFor={id}>
          {label}
          {required && <span className="field-required"> *</span>}
        </label>
      )}
      <div className="field-control">
        <input
          id={id}
          className="field-input"
          aria-invalid={!!error}
          aria-describedby={describedBy}
          required={required}
          {...inputProps}
        />
        {endAdornment && <div className="field-adornment">{endAdornment}</div>}
        {endIcon && (
          <div className="field-adornment field-adornment-icon" aria-hidden="true">
            <Icon src={endIcon} size={20} />
          </div>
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

import type { ComponentProps } from 'react'
import './Button.css'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

// ComponentProps includes ref (React 19 passes it as a prop; it lands on the <button>).
interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant
  size?: 'sm' | 'md' | 'lg'
  // Full width.
  block?: boolean
  // Shows a spinner and disables the button.
  isLoading?: boolean
}

export default function Button({
  variant = 'primary',
  size = 'md',
  block = false,
  isLoading = false,
  disabled,
  className = '',
  children,
  ...props
}: ButtonProps) {
  const classes = ['btn', `btn-${variant}`, `btn-${size}`, block && 'btn-block', className]
    .filter(Boolean)
    .join(' ')

  return (
    <button type="button" className={classes} disabled={disabled || isLoading} {...props}>
      {isLoading && <span className="btn-spinner" aria-hidden="true" />}
      {children}
    </button>
  )
}

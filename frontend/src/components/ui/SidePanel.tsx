import { useEffect, useId, type ElementType, type ReactNode } from 'react'
import closeIcon from '../../assets/icons/close.svg'
import Icon from './Icon'
import './SidePanel.css'

// Right-hand panel that sits beside the page content (it doesn't cover it).
// Esc closes it, unless a dialog is open on top (Esc closes the dialog then).
interface SidePanelProps {
  title: ReactNode
  subtitle?: ReactNode
  onClose: () => void
  footer?: ReactNode
  children?: ReactNode
  // What the body is drawn as, e.g. 'form' so the footer's submit button sends it.
  as?: ElementType
  bodyProps?: Record<string, unknown>
}

export default function SidePanel({ title, subtitle, onClose, footer, children, as: Body = 'div', bodyProps }: SidePanelProps) {
  const titleId = useId()

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return (
    <aside className="side-panel" aria-labelledby={titleId}>
      <header className="side-panel-header">
        <div className="side-panel-titles">
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button type="button" className="side-panel-close" onClick={onClose} aria-label="Close panel">
          <Icon src={closeIcon} size={20} />
        </button>
      </header>

      <Body className="side-panel-content" {...bodyProps}>
        <div className="side-panel-body">{children}</div>
        {footer && <footer className="side-panel-footer">{footer}</footer>}
      </Body>
    </aside>
  )
}

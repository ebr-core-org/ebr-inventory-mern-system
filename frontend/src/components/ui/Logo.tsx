import { LOGO_PATH, LOGO_VIEW_BOX } from './logoPath'
import './Logo.css'

// Drawn in the page (not an <img>), so its colour follows the theme and it prints like text.
export default function Logo({ size = 'md' }: { size?: string }) {
  return (
    <svg className={`logo logo-${size}`} viewBox={LOGO_VIEW_BOX} role="img" aria-label="The EBR Group">
      <path fillRule="evenodd" d={LOGO_PATH} />
    </svg>
  )
}

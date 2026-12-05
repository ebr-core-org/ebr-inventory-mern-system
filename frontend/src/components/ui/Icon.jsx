import './Icon.css'

// An SVG from assets/icons, drawn as a CSS mask so its colour comes from tokens and follows the
// theme (an <img> keeps the colour baked into the file). Only the file's shape is used.
// tone: 'faint' | 'strong' | 'success' | 'danger' | 'in' | 'out' | 'reserve' | 'adjust', or
// 'current' to take the parent's text colour (e.g. white on a primary button). Default: icon grey.
// Decorative by default; pass label when the icon alone carries meaning.
export default function Icon({ src, size = 18, tone, label, className = '' }) {
  return (
    <span
      className={`icon${tone ? ` icon-${tone}` : ''}${className ? ` ${className}` : ''}`}
      style={{ '--icon': `url("${src}")`, width: size, height: size }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  )
}

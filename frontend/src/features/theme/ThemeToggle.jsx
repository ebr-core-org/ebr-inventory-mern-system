import Icon from '../../components/ui/Icon'
import moonIcon from '../../assets/icons/moon.svg'
import sunIcon from '../../assets/icons/sun.svg'
import { useTheme } from './useTheme'
import './ThemeToggle.css'

// Icon button that switches between light and dark. The icon is the theme it switches to.
export default function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  const label = `Switch to ${next} mode`
  return (
    <button type="button" className="theme-toggle" onClick={() => setTheme(next)} aria-label={label} title={label}>
      <Icon src={next === 'dark' ? moonIcon : sunIcon} size={20} />
    </button>
  )
}

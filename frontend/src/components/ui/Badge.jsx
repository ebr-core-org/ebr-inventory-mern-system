import dotIn from '../../assets/icons/dot-in.svg'
import dotOut from '../../assets/icons/dot-out.svg'
import dotReserve from '../../assets/icons/dot-reserve.svg'
import dotAdjust from '../../assets/icons/dot-adjust.svg'
import Icon from './Icon'
import './Badge.css'

const KINDS = {
  IN: { className: 'badge-in', dot: dotIn, tone: 'in' },
  OUT: { className: 'badge-out', dot: dotOut, tone: 'out' },
  RESERVE: { className: 'badge-reserve', dot: dotReserve, tone: 'reserve' },
  ADJUST: { className: 'badge-adjust', dot: dotAdjust, tone: 'adjust', text: 'COUNT' },
}

// Transaction type. IN adds stock, OUT removes stock, RESERVE holds stock until it's confirmed out,
// ADJUST (shown as COUNT) sets the balance to a physical count.
export default function Badge({ kind }) {
  const label = KINDS[kind] ? kind : 'IN'
  const { className, dot, tone, text = label } = KINDS[label]
  return (
    <span className={`badge ${className}`}>
      <Icon src={dot} tone={tone} size={6} />
      {text}
    </span>
  )
}

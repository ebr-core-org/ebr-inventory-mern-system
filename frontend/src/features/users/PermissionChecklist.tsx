import { useId, type ReactNode } from 'react'
import { PERMISSIONS, togglePermission } from '../../utils/permissions'
import type { Permission } from '../../api/types'
import './PermissionChecklist.css'

// What a warehouse user or encoder may do. value: the ticked permission keys.
interface PermissionChecklistProps {
  value: Permission[]
  onChange: (value: Permission[]) => void
  hint?: ReactNode
}

export default function PermissionChecklist({ value, onChange, hint }: PermissionChecklistProps) {
  const labelId = useId()

  return (
    <div className="field" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="field-label">
        Permissions
      </span>
      <div className="permission-list">
        {PERMISSIONS.map((p) => (
          <label key={p.value} className="permission-option">
            <input type="checkbox" checked={value.includes(p.value)} onChange={() => onChange(togglePermission(value, p.value))} />
            <span>
              {p.label}
              {p.hint && <span className="permission-hint">{p.hint}</span>}
            </span>
          </label>
        ))}
      </div>
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  )
}

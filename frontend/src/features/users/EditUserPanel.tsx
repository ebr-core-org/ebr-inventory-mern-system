import { useState, type FormEvent } from 'react'
import Button from '../../components/ui/Button'
import SegmentedControl from '../../components/ui/SegmentedControl'
import SidePanel from '../../components/ui/SidePanel'
import TextField from '../../components/ui/TextField'
import { getErrorMessage } from '../../api/auth'
import { unlockUser, updateUser, type UserChanges } from '../../api/users'
import { formatTime, isLockedNow } from '../../utils/format'
import { COST_CENTERS, userCostCenters } from '../../utils/costCenters'
import { ROLE_LABELS } from '../../utils/roles'
import { permissionsOf } from '../../utils/permissions'
import { useAuth } from '../auth/useAuth'
import PermissionChecklist from './PermissionChecklist'
import CostCenterChecklist from './CostCenterChecklist'
import type { SegmentedOption } from '../../components/ui/SegmentedControl'
import type { User } from '../../api/types'

const STATUS_OPTIONS: SegmentedOption<'active' | 'disabled'>[] = [
  { value: 'active', label: 'Enable' },
  { value: 'disabled', label: 'Disable', tone: 'danger' },
]

// Opened by clicking a row on User management. Anyone can be renamed, admins included.
// Warehouse users and encoders get cost
// centers and permissions (admins have neither: they switch between all cost centers and can
// do everything), and any account but your own can be disabled. All apply from the user's
// next request.
interface EditUserPanelProps {
  user: User
  onClose: () => void
  onSaved: (user: User) => void
  // After Unlock now: the user may sign in again.
  onUnlocked: (id: User['_id']) => void
}

export default function EditUserPanel({ user, onClose, onSaved, onUnlocked }: EditUserPanelProps) {
  const { user: me } = useAuth()
  const isAdmin = user.role === 'admin'
  // Only admins open User management, so someone is logged in.
  const isMe = user._id === me!._id
  const [name, setName] = useState(user.name)
  const [nameError, setNameError] = useState('')
  const [costCenters, setCostCenters] = useState(() => userCostCenters(user))
  const [permissions, setPermissions] = useState(() => permissionsOf(user))
  const [isActive, setIsActive] = useState(user.isActive)
  const [error, setError] = useState('')
  const [formError, setFormError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isUnlocking, setIsUnlocking] = useState(false)
  const [unlockedNow, setUnlockedNow] = useState(false)

  // Unlock now: straight away, apart from Save changes.
  async function handleUnlock() {
    setFormError('')
    setIsUnlocking(true)
    try {
      await unlockUser(user._id)
      setUnlockedNow(true)
      onUnlocked(user._id)
    } catch (err) {
      setFormError(getErrorMessage(err))
    } finally {
      setIsUnlocking(false)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError('')
    const trimmedName = name.trim()
    if (!trimmedName) return setNameError('Enter a name')
    if (!isAdmin && !costCenters.length) return setError('Pick at least one cost center')
    const changes: UserChanges = {}
    if (trimmedName !== user.name) changes.name = trimmedName
    // In the COST_CENTERS order, so the comparison doesn't depend on the order they were ticked.
    const picked = COST_CENTERS.map((c) => c.value).filter((c) => costCenters.includes(c))
    if (!isAdmin && picked.join() !== userCostCenters(user).join()) changes.costCenters = picked
    if (!isAdmin && [...permissions].sort().join() !== [...permissionsOf(user)].sort().join()) {
      changes.permissions = permissions
    }
    if (isActive !== user.isActive) changes.isActive = isActive
    if (!Object.keys(changes).length) return onClose()

    setIsSaving(true)
    try {
      onSaved(await updateUser(user._id, changes))
    } catch (err) {
      setFormError(getErrorMessage(err))
      setIsSaving(false)
    }
  }

  return (
    <SidePanel
      title="Edit user"
      subtitle={`${user.name} · ${user.userId}`}
      onClose={onClose}
      as="form"
      bodyProps={{ onSubmit: handleSubmit, noValidate: true }}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isSaving}>
            Save changes
          </Button>
        </>
      }
    >
      {formError && (
        <div className="panel-alert panel-alert-error" role="alert">
          {formError}
        </div>
      )}

      {isLockedNow(user.lockedUntil) && (
        <div className="panel-alert users-lock-alert">
          <p>
            Locked out after too many wrong passwords. {user.name} can try again at {formatTime(user.lockedUntil!)}.
          </p>
          <Button variant="secondary" size="sm" onClick={handleUnlock} isLoading={isUnlocking}>
            Unlock now
          </Button>
        </div>
      )}
      {unlockedNow && (
        <div className="panel-alert panel-alert-success" role="status">
          Unlocked. {user.name} can sign in now.
        </div>
      )}

      <TextField
        label="Full name"
        name="name"
        required
        autoComplete="off"
        maxLength={80}
        value={name}
        onChange={(event) => {
          setName(event.target.value)
          setNameError('')
        }}
        error={nameError}
      />
      <div className="panel-row">
        <TextField label="User ID" readOnly tabIndex={-1} value={user.userId} />
        <TextField label="Role" readOnly tabIndex={-1} value={ROLE_LABELS[user.role] ?? user.role} />
      </div>

      {isAdmin ? (
        <TextField
          label="Cost centers"
          readOnly
          tabIndex={-1}
          value="All cost centers"
          hint="Admins switch between every cost center in the sidebar, so they aren't assigned one."
        />
      ) : (
        <CostCenterChecklist
          value={costCenters}
          onChange={(value) => {
            setCostCenters(value)
            setError('')
          }}
          error={error}
        />
      )}

      {isAdmin ? (
        <TextField
          label="Permissions"
          readOnly
          tabIndex={-1}
          value="Everything"
          hint="Admins can do everything, so they have no permissions to set."
        />
      ) : (
        <PermissionChecklist value={permissions} onChange={setPermissions} />
      )}

      {isMe ? (
        <TextField
          label="Account status"
          readOnly
          tabIndex={-1}
          value="Active"
          hint="You can't disable your own account."
        />
      ) : (
        <div className="field">
          <SegmentedControl
            label="Account status"
            name="status"
            options={STATUS_OPTIONS}
            value={isActive ? 'active' : 'disabled'}
            onChange={(value) => setIsActive(value === 'active')}
          />
        </div>
      )}
    </SidePanel>
  )
}

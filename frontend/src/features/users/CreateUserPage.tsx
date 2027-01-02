import { useId, useState, type ChangeEvent, type FormEvent } from 'react'
import Button from '../../components/ui/Button'
import TextField from '../../components/ui/TextField'
import { getErrorMessage } from '../../api/auth'
import { createUser } from '../../api/users'
import { COST_CENTERS, costCenterLabel } from '../../utils/costCenters'
import CostCenterChecklist from './CostCenterChecklist'
import { ROLE_DEFAULTS } from '../../utils/permissions'
import { useCostCenter } from '../costCenter/useCostCenter'
import PermissionChecklist from './PermissionChecklist'
import type { CostCenter, Permission, Role } from '../../api/types'
import './CreateUserPage.css'

// costCenters starts as the one on screen (see CreateUserPage); permissions as the role's defaults.
interface UserForm {
  userId: string
  name: string
  password: string
  confirmPassword: string
  role: Role
  costCenters: CostCenter[]
  permissions: Permission[]
}

type FormErrors = Partial<Record<'userId' | 'name' | 'password' | 'confirmPassword' | 'costCenters', string>>

const EMPTY_FORM: UserForm = {
  userId: '',
  name: '',
  password: '',
  confirmPassword: '',
  role: 'warehouse',
  costCenters: [],
  permissions: ROLE_DEFAULTS.warehouse,
}

function validate(form: UserForm): FormErrors {
  const errors: FormErrors = {}
  const userId = form.userId.trim()
  if (!userId) errors.userId = 'Enter an ID'
  else if (userId.length < 3 || userId.length > 16) errors.userId = 'ID must be 3–16 characters'
  if (!form.name.trim()) errors.name = 'Enter a name'
  if (!form.password) errors.password = 'Enter a password'
  else if (form.password.length < 8) errors.password = 'Password must be at least 8 characters'
  if (form.confirmPassword !== form.password) errors.confirmPassword = 'Passwords do not match'
  if (form.role !== 'admin' && !form.costCenters.length) errors.costCenters = 'Pick at least one warehouse'
  return errors
}

export default function CreateUserPage() {
  const roleId = useId()
  const { costCenter } = useCostCenter()
  const emptyForm: UserForm = { ...EMPTY_FORM, costCenters: costCenter ? [costCenter] : [] }

  const [form, setForm] = useState(emptyForm)
  const isAdminRole = form.role === 'admin'
  const [fieldErrors, setFieldErrors] = useState<FormErrors>({})
  const [formError, setFormError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  function handleChange(event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) {
    const { name, value } = event.target
    // Picking a role ticks its default permissions; the admin can change them after.
    // name is a UserForm field (each input's name attribute), so the result is a UserForm.
    setForm((f) => ({ ...f, [name]: value, ...(name === 'role' && { permissions: ROLE_DEFAULTS[value as Role] ?? [] }) }) as UserForm)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const errors = validate(form)
    setFieldErrors(errors)
    setFormError('')
    setSuccessMessage('')
    if (Object.keys(errors).length) return

    setIsSubmitting(true)
    try {
      const created = await createUser({
        userId: form.userId.trim(),
        name: form.name.trim(),
        password: form.password,
        role: form.role,
        // Admins switch between every cost center and can do everything.
        costCenters: isAdminRole ? undefined : COST_CENTERS.map((c) => c.value).filter((c) => form.costCenters.includes(c)),
        permissions: isAdminRole ? undefined : form.permissions,
      })
      const where = created.costCenters?.length ? `, ${created.costCenters.map(costCenterLabel).join(', ')}` : ''
      setSuccessMessage(`User "${created.userId}" (${created.role}${where}) created.`)
      setForm(emptyForm)
    } catch (err) {
      setFormError(getErrorMessage(err))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <section className="create-user-page">
      <header className="create-user-header">
        <h1>Create user</h1>
      </header>

      <form className="create-user-card" onSubmit={handleSubmit} noValidate>
        {formError && (
          <div className="create-user-alert is-error" role="alert">
            {formError}
          </div>
        )}
        {successMessage && (
          <div className="create-user-alert is-success" role="status">
            {successMessage}
          </div>
        )}

        <TextField
          label="ID"
          name="userId"
          required
          autoComplete="off"
          autoFocus
          hint="Used to log in. 3–16 characters."
          value={form.userId}
          onChange={handleChange}
          error={fieldErrors.userId}
        />

        <TextField
          label="Full name"
          name="name"
          required
          autoComplete="off"
          value={form.name}
          onChange={handleChange}
          error={fieldErrors.name}
        />

        <TextField
          label="Password"
          name="password"
          type="password"
          required
          autoComplete="new-password"
          hint="At least 8 characters."
          value={form.password}
          onChange={handleChange}
          error={fieldErrors.password}
        />

        <TextField
          label="Confirm password"
          name="confirmPassword"
          type="password"
          required
          autoComplete="new-password"
          value={form.confirmPassword}
          onChange={handleChange}
          error={fieldErrors.confirmPassword}
        />

        <div className="field">
          <label className="field-label" htmlFor={roleId}>
            Role
          </label>
          <select id={roleId} name="role" className="field-input" value={form.role} onChange={handleChange}>
            <option value="warehouse">Warehouse: transactions</option>
            <option value="encoder">Encoder: items</option>
            <option value="accounting">Accounting: reconcile</option>
            <option value="sales">Sales: view items and balances</option>
            <option value="purchaser">Purchaser: edit prices</option>
            <option value="admin">Admin: everything</option>
          </select>
        </div>

        {isAdminRole ? (
          <p className="field-hint">Admins can do everything, so they have no permissions to set.</p>
        ) : (
          <PermissionChecklist
            value={form.permissions}
            onChange={(permissions) => setForm((f) => ({ ...f, permissions }))}
          />
        )}

        {isAdminRole ? (
          <p className="field-hint">Admins can switch between every warehouse.</p>
        ) : (
          <CostCenterChecklist
            value={form.costCenters}
            onChange={(costCenters) => {
              setForm((f) => ({ ...f, costCenters }))
              setFieldErrors((e) => ({ ...e, costCenters: undefined }))
            }}
            error={fieldErrors.costCenters}
          />
        )}

        <Button type="submit" size="lg" block isLoading={isSubmitting}>
          {isSubmitting ? 'Creating…' : 'Create user'}
        </Button>
      </form>
    </section>
  )
}

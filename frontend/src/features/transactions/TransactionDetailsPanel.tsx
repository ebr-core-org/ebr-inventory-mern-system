import { Fragment, useEffect, useState, type FormEvent } from 'react'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import PickDateDialog from '../../components/ui/PickDateDialog'
import SidePanel from '../../components/ui/SidePanel'
import SegmentedControl from '../../components/ui/SegmentedControl'
import TextField from '../../components/ui/TextField'
import { getErrorMessage } from '../../api/auth'
import { getTransaction, rollbackTransaction, updateTransaction } from '../../api/transactions'
import { updateSlipDate } from '../../api/receiving'
import { costCenterLabel } from '../../utils/costCenters'
import { formatDate, formatNumber } from '../../utils/format'
import ReservationDialogs, { type ReservationAction } from '../reservations/ReservationDialogs'
import type { SegmentedOption } from '../../components/ui/SegmentedControl'
import type { EntryType, Id, SlipKind, TransactionChanges, TransactionDetails } from '../../api/types'
import { useAuth } from '../auth/useAuth'
import { can } from '../../utils/permissions'
import { ROLE_LABELS } from '../../utils/roles'
import dotIn from '../../assets/icons/dot-in.svg'
import dotOut from '../../assets/icons/dot-out.svg'
import './TransactionDetailsPanel.css'

const EDIT_TYPE_OPTIONS: SegmentedOption<EntryType>[] = [
  { value: 'IN', label: 'IN', icon: dotIn, tone: 'in' },
  { value: 'OUT', label: 'OUT', icon: dotOut, tone: 'out' },
]
const FORM_ID = 'txn-edit-form'

// "2026-11-11T00:00:00.000Z" → "2026-11-11" for a date input.
const toDayInput = (value: string | null | undefined) => (value ? String(value).slice(0, 10) : '')

const dateTime = new Intl.DateTimeFormat('en-US', {
  month: '2-digit',
  day: '2-digit',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

// Details of one ledger entry, opened by clicking it in the Transactions table.
// Reservations also get Confirm out and Cancel reservation, and users with editTransactions or rollbackTransactions get Edit or Rollback on any
// entry (Edit only changes the date of the balance forwarded, which can't be rolled back).
// onChanged(itemId) runs after each.
// The Edit form's fields, as typed. type: IN or OUT (a reservation's isn't sent).
interface EditFormValues {
  date: string
  type: EntryType
  quantity: string
  customerName: string
  neededBy: string
  notes: string
}

interface TransactionDetailsPanelProps {
  transactionId: Id
  onClose: () => void
  onChanged?: (itemId: Id) => void
}

export default function TransactionDetailsPanel({ transactionId, onClose, onChanged }: TransactionDetailsPanelProps) {
  const { user } = useAuth()
  // The last finished request; it's loading while that isn't the current one.
  const [response, setResponse] = useState<{ key: string | null; data: TransactionDetails | null; error: string }>({
    key: null,
    data: null,
    error: '',
  })
  const [reloadKey, setReloadKey] = useState(0)

  const requestKey = `${transactionId}|${reloadKey}`
  useEffect(() => {
    const controller = new AbortController()
    getTransaction(transactionId, { signal: controller.signal })
      .then((data) => setResponse({ key: requestKey, data, error: '' }))
      .catch((err) => {
        if (controller.signal.aborted) return
        setResponse({ key: requestKey, data: null, error: getErrorMessage(err, 'Could not load this transaction.') })
      })
    return () => controller.abort()
  }, [transactionId, requestKey])

  const isLoading = response.key !== requestKey
  const { transaction: t, receiving, transfer } = ((!isLoading && response.data) || {}) as Partial<TransactionDetails>
  const isReserved = t?.type === 'RESERVE'
  const isCount = t?.type === 'ADJUST'
  const isBalanceForwarded = Boolean(t?.isBalanceForwarded)
  // Only logged-in users reach the Transactions page.
  const canRollback = can(user, 'rollbackTransactions') && t && !isBalanceForwarded
  const canEdit = can(user, 'editTransactions') && t && !isCount
  // Users with only viewTransactions see reservations but can't confirm or cancel them.
  const canManageReservation = isReserved && can(user, 'addTransactions')

  const [dialog, setDialog] = useState<ReservationAction | 'rollback' | 'slipDate' | null>(null)
  const [rollback, setRollback] = useState({ isBusy: false, error: '' })
  const [slipDate, setSlipDate] = useState({ isBusy: false, error: '' })
  // Admins move a whole slip to another date; its entries can't change date one by one.
  const canChangeSlipDate = user!.role === 'admin' && Boolean(receiving)
  const slipName = receiving?.kind === 'OUT' ? 'batch out' : 'receiving report'
  const [edit, setEdit] = useState<{ form: EditFormValues; isBusy: boolean; error: string } | null>(null) // while editing

  function startEdit() {
    setEdit({
      form: {
        // Edit opens only once the entry has loaded; counts can't be edited.
        date: toDayInput(t!.date),
        type: t!.type as EntryType,
        quantity: String(t!.quantity),
        customerName: t!.customerName ?? '',
        neededBy: toDayInput(t!.neededBy),
        notes: t!.notes ?? '',
      },
      isBusy: false,
      error: '',
    })
  }

  const setField = (changes: Partial<EditFormValues>) =>
    setEdit((prev) => ({
      ...prev!,
      form: { ...prev!.form, ...changes },
      error: '',
    }))

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const { form } = edit!
    // The balance forwarded only changes its date; its amount is set with Edit Item.
    const changes: TransactionChanges = isBalanceForwarded ? { date: form.date } : editChanges(form)
    setEdit((prev) => ({ ...prev!, isBusy: true, error: '' }))
    try {
      await updateTransaction(t!._id, changes)
      setEdit(null)
      onChanged?.(t!.item?._id)
      setReloadKey((k) => k + 1)
    } catch (err) {
      setEdit((prev) => ({
        ...prev!,
        isBusy: false,
        error: getErrorMessage(err, 'Could not save the changes.'),
      }))
    }
  }

  function editChanges(form: EditFormValues): TransactionChanges {
    // Slip entries keep the slip's date and type; only reservations have needed-by and notes.
    const changes: TransactionChanges = {
      quantity: form.quantity,
      customerName: form.customerName,
    }
    if (!receiving) changes.date = form.date
    // Stock transfer entries keep their type; a new date also goes on the other side.
    if (!receiving && !isReserved && !transfer) changes.type = form.type
    if (isReserved) Object.assign(changes, { neededBy: form.neededBy, notes: form.notes })
    return changes
  }

  // Released: show it again as OUT. Cancelled or rolled back: the entry is gone, so the panel closes.
  function handleDone(action: ReservationAction | 'rollback') {
    setDialog(null)
    onChanged?.(t!.item?._id)
    if (action === 'release') setReloadKey((k) => k + 1)
    else onClose()
  }

  async function handleRollback() {
    setRollback({ isBusy: true, error: '' })
    try {
      await rollbackTransaction(t!._id)
      handleDone('rollback')
    } catch (err) {
      setRollback({ isBusy: false, error: getErrorMessage(err) })
    }
  }

  async function handleSlipDate(date: string) {
    setSlipDate({ isBusy: true, error: '' })
    try {
      await updateSlipDate(t!._id, date)
      setDialog(null)
      setSlipDate({ isBusy: false, error: '' })
      onChanged?.(t!.item?._id)
      setReloadKey((k) => k + 1)
    } catch (err) {
      setSlipDate({ isBusy: false, error: getErrorMessage(err, 'Could not change the slip date.') })
    }
  }

  function closeSlipDate() {
    setDialog(null)
    setSlipDate({ isBusy: false, error: '' })
  }

  function closeRollback() {
    setDialog(null)
    setRollback({ isBusy: false, error: '' })
  }

  return (
    <SidePanel
      title="Transaction details"
      subtitle={t ? `${t.isBalanceForwarded ? 'Balance forwarded' : t.type} · ${formatDate(t.date)}` : undefined}
      onClose={onClose}
      footer={
        // Separate keys, so Save is a new button: if it reused Edit's button, the click on Edit would
        // also submit the form.
        edit ? (
          <Fragment key="editing">
            <Button variant="secondary" onClick={() => setEdit(null)} disabled={edit.isBusy}>
              Cancel
            </Button>
            <Button type="submit" form={FORM_ID} isLoading={edit.isBusy}>
              Save changes
            </Button>
          </Fragment>
        ) : (
          (canManageReservation || canEdit) && (
            <Fragment key="viewing">
              {canRollback && (
                <Button variant="danger" className="txn-details-rollback" onClick={() => setDialog('rollback')}>
                  Rollback
                </Button>
              )}
              {canEdit && (
                <Button variant="secondary" onClick={startEdit}>
                  Edit
                </Button>
              )}
              {canManageReservation && (
                <>
                  <Button variant="secondary" onClick={() => setDialog('cancel')}>
                    Cancel reservation
                  </Button>
                  <Button onClick={() => setDialog('release')}>Confirm out</Button>
                </>
              )}
            </Fragment>
          )
        )
      }
    >
      {isLoading && <p className="txn-details-status">Loading…</p>}

      {!isLoading && response.error && (
        <div className="page-error" role="alert">
          {response.error}
          <Button variant="secondary" size="sm" onClick={() => setReloadKey((k) => k + 1)}>
            Try again
          </Button>
        </div>
      )}

      {t && (
        <>
          {edit ? (
            <EditForm
              form={edit.form}
              error={edit.error}
              isReserved={isReserved}
              slipKind={receiving ? receiving.kind : null}
              isTransfer={Boolean(transfer)}
              isBalanceForwarded={isBalanceForwarded}
              onChange={setField}
              onSubmit={handleSave}
            />
          ) : (
            <>
              <section className="txn-details-section">
                <h3>Transaction</h3>
                <dl>
                  <div>
                    <dt>Type</dt>
                    <dd>
                      <Badge kind={t.type} />
                    </dd>
                  </div>
                  <div>
                    <dt>Date</dt>
                    <dd>{formatDate(t.date)}</dd>
                  </div>
                  {isCount ? (
                    <>
                      <div>
                        <dt>Physical count</dt>
                        <dd>{formatNumber(t.countedQuantity ?? 0)}</dd>
                      </div>
                      <div>
                        <dt>Change to balance</dt>
                        <dd>
                          {(t.adjustment ?? 0) > 0 ? '+' : (t.adjustment ?? 0) < 0 ? '−' : ''}
                          {formatNumber(Math.abs(t.adjustment ?? 0))}
                          <span className="txn-details-muted">
                            {' '}
                            · system balance was {formatNumber(t.endingBalance - (t.adjustment ?? 0))}
                          </span>
                        </dd>
                      </div>
                    </>
                  ) : (
                    <div>
                      <dt>Quantity</dt>
                      <dd>
                        {formatNumber(t.quantity)}
                        {receiving?.unit && ` ${receiving.unit}`}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>Ending balance</dt>
                    <dd className={t.endingBalance < 0 ? 'is-negative' : ''}>{formatNumber(t.endingBalance)}</dd>
                  </div>
                  <div className="txn-details-wide">
                    <dt>{isCount ? 'Notes' : 'Customer name / Details'}</dt>
                    <dd>{(isCount ? t.notes : t.customerName) || '—'}</dd>
                  </div>
                </dl>
              </section>
            </>
          )}

          {!edit && (isReserved || t.releasedAt) && (
            <section className="txn-details-section">
              <h3>Reservation</h3>
              {isReserved && (
                <p className="txn-details-note">
                  This stock is held for the customer and already deducted from the balance. Confirm it out when it
                  leaves the warehouse.
                </p>
              )}
              <dl>
                <div>
                  <dt>Needed by</dt>
                  <dd>{t.neededBy ? formatDate(t.neededBy) : '—'}</dd>
                </div>
                {t.releasedAt && (
                  <div>
                    <dt>Released by</dt>
                    <dd>
                      {t.releasedBy?.name ?? '—'}
                      <span className="txn-details-muted"> · {dateTime.format(new Date(t.releasedAt))}</span>
                    </dd>
                  </div>
                )}
                <div className="txn-details-wide">
                  <dt>Notes</dt>
                  <dd>{t.notes || '—'}</dd>
                </div>
              </dl>
            </section>
          )}

          {transfer && (
            <section className="txn-details-section">
              <h3>Stock transfer</h3>
              <dl>
                <div>
                  <dt>From</dt>
                  <dd>{costCenterLabel(transfer.fromCostCenter)}</dd>
                </div>
                <div>
                  <dt>To</dt>
                  <dd>{costCenterLabel(transfer.toCostCenter)}</dd>
                </div>
                <div>
                  <dt>Quantities</dt>
                  <dd>
                    Out {formatNumber(transfer.outQuantity)} → In {formatNumber(transfer.inQuantity)}
                  </dd>
                </div>
                <div>
                  <dt>Reference no.</dt>
                  <dd>{transfer.reference || '—'}</dd>
                </div>
                <div>
                  <dt>{transfer.side === 'OUT' ? 'Went into' : 'Came from'}</dt>
                  <dd>
                    {transfer.partner
                      ? [transfer.partner.itemId, transfer.partner.code, transfer.partner.brand].filter(Boolean).join(' · ')
                      : '—'}
                  </dd>
                </div>
                {transfer.notes && (
                  <div className="txn-details-wide">
                    <dt>Notes</dt>
                    <dd>{transfer.notes}</dd>
                  </div>
                )}
              </dl>
            </section>
          )}

          {receiving && (
            <section className="txn-details-section">
              <h3>{receiving.kind === 'OUT' ? 'Batch out' : 'Receiving report'}</h3>
              <dl>
                <div>
                  <dt>Ref. No.</dt>
                  <dd>{receiving.reportNo || '—'}</dd>
                </div>
                <div>
                  <dt>{receiving.kind === 'OUT' ? 'Released by' : 'Received by'}</dt>
                  <dd>{(receiving.kind === 'OUT' ? receiving.releasedBy : receiving.receivedBy) || '—'}</dd>
                </div>
              </dl>
              {canChangeSlipDate && !edit && (
                <Button variant="secondary" size="sm" onClick={() => setDialog('slipDate')}>
                  Change slip date
                </Button>
              )}
            </section>
          )}

          <section className="txn-details-section">
            <h3>Recorded</h3>
            <dl>
              <div className="txn-details-wide">
                <dt>Recorded by</dt>
                <dd>
                  {t.createdBy ? (
                    <>
                      {t.createdBy.name}
                      <span className="txn-details-muted">
                        {' '}
                        · {ROLE_LABELS[t.createdBy.role!] ?? t.createdBy.role} · {t.createdBy.userId}
                      </span>
                    </>
                  ) : (
                    'Not recorded'
                  )}
                </dd>
              </div>
              <div className="txn-details-wide">
                <dt>Recorded on</dt>
                <dd>{t.createdAt ? dateTime.format(new Date(t.createdAt)) : '—'}</dd>
              </div>
            </dl>
          </section>
        </>
      )}

      {dialog === 'rollback' && t && (
        <ConfirmDialog
          title="Roll back this transaction?"
          message={`The ${isCount ? `physical count of ${formatNumber(t.countedQuantity ?? 0)}` : `${t.type} of ${formatNumber(t.quantity)}`} ${t.item?.code ?? ''} on ${formatDate(t.date)} will be removed as if it was never recorded${receiving ? ', including its line on the receiving report' : ''}${transfer ? `, together with its ${transfer.side === 'OUT' ? 'IN' : 'OUT'} in ${costCenterLabel(transfer.side === 'OUT' ? transfer.toCostCenter : transfer.fromCostCenter)} (stock transfer)` : ''}. The item's balance will be recalculated. This can't be undone.`}
          cancelLabel="Keep it"
          confirmLabel="Rollback"
          isBusy={rollback.isBusy}
          error={rollback.error}
          onConfirm={handleRollback}
          onCancel={closeRollback}
        />
      )}

      {dialog === 'slipDate' && t && receiving && (
        <PickDateDialog
          title="Change slip date"
          subtitle={`All ${receiving.lineCount ?? ''} line${receiving.lineCount === 1 ? '' : 's'} of ${slipName}${receiving.reportNo ? ` No. ${receiving.reportNo}` : ''} will move to this date together. Each item's balance will be recalculated.`}
          initialDate={toDayInput(t.date)}
          label="New date"
          confirmLabel="Change date"
          isBusy={slipDate.isBusy}
          error={slipDate.error}
          onConfirm={handleSlipDate}
          onCancel={closeSlipDate}
        />
      )}

      {(dialog === 'release' || dialog === 'cancel') && t && (
        <ReservationDialogs reservation={t} action={dialog} onDone={handleDone} onClose={() => setDialog(null)} />
      )}
    </SidePanel>
  )
}

// The Edit form for one entry (admin). slipKind: 'IN' | 'OUT' when it's on a receiving report /
// batch out slip, which sets its date and type. isTransfer: a stock transfer entry, which keeps
// its type; its date and quantity also change on the other side. isBalanceForwarded: only the
// date shows; the amount is set with Edit Item.
interface EditFormProps {
  form: EditFormValues
  error: string
  isReserved: boolean
  slipKind: SlipKind | null
  isTransfer: boolean
  isBalanceForwarded: boolean
  onChange: (changes: Partial<EditFormValues>) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}

function EditForm({ form, error, isReserved, slipKind, isTransfer, isBalanceForwarded, onChange, onSubmit }: EditFormProps) {
  const slipNote =
    slipKind && `Set by the ${slipKind === 'OUT' ? 'batch out slip' : 'receiving report'}. Use Change slip date to move the whole slip.`
  return (
    <form id={FORM_ID} className="txn-details-section txn-edit-form" onSubmit={onSubmit}>
      <h3>Edit transaction</h3>
      {error && (
        <div className="page-error" role="alert">
          {error}
        </div>
      )}
      <TextField
        label="Date"
        type="date"
        required
        value={form.date}
        disabled={Boolean(slipKind)}
        hint={slipNote || undefined}
        onChange={(e) => onChange({ date: e.target.value })}
      />
      {isBalanceForwarded && (
        <p className="field-hint">
          Balance forwarded: only its date can change here, and not to a day after the item’s first transaction.
          Change its amount with Edit Item on the Items page.
        </p>
      )}
      {isTransfer && (
        <p className="field-hint">Stock transfer: a new date also changes the other side; the quantity only changes this side.</p>
      )}
      {!isReserved && !slipKind && !isTransfer && !isBalanceForwarded && (
        <SegmentedControl
          label="Transaction type"
          name="txn-edit-type"
          options={EDIT_TYPE_OPTIONS}
          value={form.type}
          onChange={(type) => onChange({ type })}
        />
      )}
      {!isBalanceForwarded && (
        <div className="txn-edit-row">
          <TextField
            label="Quantity"
            type="number"
            inputMode="numeric"
            min="1"
            step="1"
            required
            value={form.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
          />
          <TextField
            label="Customer name / Details"
            autoComplete="off"
            maxLength={120}
            value={form.customerName}
            onChange={(e) => onChange({ customerName: e.target.value })}
          />
        </div>
      )}
      {isReserved && (
        <div className="txn-edit-row">
          <TextField
            label="Needed by"
            type="date"
            value={form.neededBy}
            onChange={(e) => onChange({ neededBy: e.target.value })}
          />
          <TextField
            label="Notes"
            autoComplete="off"
            maxLength={300}
            value={form.notes}
            onChange={(e) => onChange({ notes: e.target.value })}
          />
        </div>
      )}
    </form>
  )
}

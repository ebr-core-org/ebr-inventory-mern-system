import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { UserEvent } from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '../../../test/server'
import { CostCenterContext, type CostCenterValue } from '../costCenter/CostCenterContext'
import StockTransferPanel from './StockTransferPanel'

// What the item search finds in each cost center (X-Cost-Center).
const ITEMS: Record<string, object[]> = {
  servitek: [{ _id: 's1', itemId: 'ITM-00001', code: '2.25-17', brand: 'IZUMI', category: 'TUBES', balance: 5 }],
  carlota: [{ _id: 'c1', itemId: 'ITM-00900', code: '2.25-17', brand: 'IZUMI', category: 'TUBES', balance: 0 }],
}

let saved: unknown[]
let onSaved: ReturnType<typeof vi.fn<() => void>>
beforeEach(() => {
  saved = []
  onSaved = vi.fn()
  server.use(
    http.get('/api/items/search', ({ request }) =>
      HttpResponse.json({ items: ITEMS[request.headers.get('X-Cost-Center') ?? ''] ?? [] }),
    ),
    http.post('/api/transfers', async ({ request }) => {
      saved.push(await request.json())
      return HttpResponse.json({ transfer: {} }, { status: 201 })
    }),
  )
  render(
    // The panel only reads costCenter and allowed.
    <CostCenterContext.Provider value={{ costCenter: 'servitek', allowed: ['servitek', 'carlota', 'repair-shop'] } as CostCenterValue}>
      <StockTransferPanel onClose={() => {}} onSaved={onSaved} />
    </CostCenterContext.Provider>,
  )
})

const qtyOut = () => screen.getByLabelText('Line 1 quantity out')
const qtyIn = () => screen.getByLabelText('Line 1 quantity in')

async function pick(user: UserEvent, side: string, text: string) {
  await user.type(screen.getByRole('combobox', { name: `Line 1 ${side} item` }), text)
  await user.click(await screen.findByRole('option', { name: /ITM-/ }))
}

describe('StockTransferPanel', () => {
  it('starts from the cost center on screen to the next one the user may use', () => {
    expect(screen.getByLabelText(/^From/)).toHaveValue('servitek')
    expect(screen.getByLabelText(/^To/)).toHaveValue('carlota')
  })

  it('copies Qty out into Qty in until Qty in is typed', async () => {
    const user = userEvent.setup()
    await user.type(qtyOut(), '3')
    expect(qtyIn()).toHaveValue(3)

    await user.type(qtyIn(), '6') // 3 → 36, typed by hand
    await user.clear(qtyOut())
    await user.type(qtyOut(), '1')
    expect(qtyIn()).toHaveValue(36)
  })

  it('makes a cleared Qty in follow Qty out again', async () => {
    const user = userEvent.setup()
    await user.type(qtyOut(), '3')
    await user.type(qtyIn(), '6')
    await user.clear(qtyIn())
    expect(qtyIn()).toHaveValue(3)
    await user.type(qtyOut(), '0')
    expect(qtyIn()).toHaveValue(30)
  })

  it('swaps the sides, items included, when From is set to the To cost center', async () => {
    const user = userEvent.setup()
    await pick(user, 'From', '2.25')
    await user.selectOptions(screen.getByLabelText(/^From/), 'carlota')

    expect(screen.getByLabelText(/^From/)).toHaveValue('carlota')
    expect(screen.getByLabelText(/^To/)).toHaveValue('servitek')
    expect(screen.getByRole('combobox', { name: 'Line 1 From item' })).toHaveValue('')
    expect(screen.getByRole('combobox', { name: 'Line 1 To item' })).toHaveValue('2.25-17')
  })

  it('shows what is missing instead of saving', async () => {
    const user = userEvent.setup()
    await user.type(qtyOut(), '2')
    await user.click(screen.getByRole('button', { name: 'Transfer stock' }))
    expect(screen.getByText('Pick the From item · Pick the To item')).toBeInTheDocument()
    expect(saved).toEqual([])
  })

  it('warns about a negative balance, then saves both sides of each line', async () => {
    const user = userEvent.setup()
    await pick(user, 'From', '2.25')
    await pick(user, 'To', '2.25')
    await user.type(qtyOut(), '8')
    await user.type(qtyIn(), '0') // 8 boxes out, 80 pcs in
    await user.click(screen.getByRole('button', { name: 'Transfer stock' }))

    const dialog = screen.getByRole('dialog', { name: 'Transfer 1 line?' })
    expect(dialog).toHaveTextContent('1 item in Servitek (#2 - #7) will have a negative balance after this.')
    await user.click(within(dialog).getByRole('button', { name: 'Transfer stock' }))

    expect(await screen.findByText(/Transferred 1 line \(Out 8 · In 80\) from Servitek \(#2 - #7\) to Carlota\./)).toBeInTheDocument()
    expect(saved).toEqual([
      expect.objectContaining({
        fromCostCenter: 'servitek',
        toCostCenter: 'carlota',
        lines: [{ fromItemId: 's1', toItemId: 'c1', outQuantity: 8, inQuantity: 80 }],
      }),
    ])
    expect(onSaved).toHaveBeenCalledOnce()
    expect(qtyOut()).toHaveValue(null) // a fresh form for the next transfer
  })
})

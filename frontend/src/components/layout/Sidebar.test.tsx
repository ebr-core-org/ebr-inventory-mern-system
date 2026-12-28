import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { CostCenter, User } from '../../api/types'
import { AuthContext, type AuthValue } from '../../features/auth/AuthContext'
import { CostCenterContext } from '../../features/costCenter/CostCenterContext'
import { COST_CENTERS } from '../../utils/costCenters'
import Sidebar from './Sidebar'

// jsdom has no EventSource, which the live updates need.
vi.mock('../../hooks/useLiveUpdates', () => ({ useLiveUpdates: () => {} }))

const ALL = COST_CENTERS.map((c) => c.value)
// No permissions, so the sidebar doesn't ask the server for the reservation counts.
const user = { role: 'warehouse', name: 'Wendy', permissions: [] } as unknown as User

// Opens the card from the sidebar, as a user on `costCenter` who may work in `allowed`.
async function openCard({ costCenter = 'warehouse-1', allowed = ALL }: { costCenter?: CostCenter; allowed?: CostCenter[] } = {}) {
  const setCostCenter = vi.fn()
  render(
    <AuthContext.Provider value={{ user, isLoading: false } as AuthValue}>
      <CostCenterContext.Provider value={{ costCenter, allowed, canSwitch: allowed.length > 1, setCostCenter }}>
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>
      </CostCenterContext.Provider>
    </AuthContext.Provider>,
  )
  const mouse = userEvent.setup()
  await mouse.click(screen.getByRole('button', { name: /^Warehouse:/ }))
  return { mouse, setCostCenter }
}

const heading = (name: string) => screen.getByRole('menuitem', { name })
// The warehouses showing under a cost center, by name.
const warehousesIn = (name: string) =>
  within(screen.getByRole('group', { name }))
    .queryAllByRole('menuitemradio')
    .map((option) => option.textContent!.slice(2)) // after the two-character mark

const SERVITEK = ['Warehouse #1', 'Servitek (#2 - #7)', 'Repair shop', 'Accessory shop', 'Carlota', 'Ryan Peddling']

describe('the warehouse card', () => {
  it("opens with only the current warehouse's cost center expanded", async () => {
    await openCard({ costCenter: 'warehouse-1' })
    expect(heading('Servitek')).toHaveAttribute('aria-expanded', 'true')
    expect(warehousesIn('Servitek')).toEqual(SERVITEK)
    expect(heading('Tyrepro')).toHaveAttribute('aria-expanded', 'false')
    expect(warehousesIn('Tyrepro')).toEqual([])
  })

  it('starts on the current warehouse, whichever cost center it is in', async () => {
    await openCard({ costCenter: 'tyrepro' })
    expect(screen.getByRole('menuitemradio', { name: 'Tyrepro' })).toHaveFocus()
    expect(warehousesIn('Servitek')).toEqual([])
  })

  it('keeps the other cost centers as they are when one is expanded', async () => {
    const { mouse } = await openCard()
    await mouse.click(heading('Tyrepro'))
    expect(warehousesIn('Tyrepro')).toEqual(['Tyrepro'])
    expect(warehousesIn('Servitek')).toEqual(SERVITEK)
  })

  it('collapses a cost center without switching warehouse', async () => {
    const { mouse, setCostCenter } = await openCard()
    await mouse.click(heading('Servitek'))
    expect(heading('Servitek')).toHaveAttribute('aria-expanded', 'false')
    expect(warehousesIn('Servitek')).toEqual([])
    expect(setCostCenter).not.toHaveBeenCalled()
  })

  it('switches to the picked warehouse and closes', async () => {
    const { mouse, setCostCenter } = await openCard()
    await mouse.click(screen.getByRole('menuitemradio', { name: 'Carlota' }))
    expect(setCostCenter).toHaveBeenCalledExactlyOnceWith('carlota')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it("leaves out warehouses the user isn't assigned to, and cost centers with none left", async () => {
    await openCard({ costCenter: 'carlota', allowed: ['servitek', 'carlota'] })
    expect(warehousesIn('Servitek')).toEqual(['Servitek (#2 - #7)', 'Carlota'])
    expect(screen.queryByRole('menuitem', { name: 'Tyrepro' })).not.toBeInTheDocument()
  })

  it('moves over headings and visible warehouses with the arrow keys', async () => {
    const { mouse } = await openCard({ costCenter: 'warehouse-1' })
    expect(screen.getByRole('menuitemradio', { name: 'Warehouse #1' })).toHaveFocus()
    await mouse.keyboard('{ArrowUp}')
    expect(heading('Servitek')).toHaveFocus()
    // Collapsed: the next stop is the next heading, then around to the first.
    await mouse.keyboard('{Enter}{ArrowDown}')
    expect(heading('Tyrepro')).toHaveFocus()
    await mouse.keyboard('{ArrowDown}')
    expect(heading('Servitek')).toHaveFocus()
  })
})

import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import ReportsPage from './ReportsPage'
import type { Permission } from '../../api/types'

let permissions: Permission[]
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { role: 'warehouse', permissions } }) }))

function Location() {
  const { pathname, search } = useLocation()
  return <output data-testid="url">{pathname + search}</output>
}

function open(allowed: Permission[]) {
  permissions = allowed
  render(
    <MemoryRouter initialEntries={['/reports']}>
      <ReportsPage />
      <Location />
    </MemoryRouter>,
  )
}

describe('the All Warehouses Balance card', () => {
  it('opens the report for the chosen day', async () => {
    open(['viewDailyReport'])
    const card = screen.getByRole('form', { name: 'All Warehouses Balance' })
    fireEvent.change(card.querySelector('input[type="date"]')!, { target: { value: '2026-11-20' } })
    await userEvent.click(card.querySelector('button[type="submit"]')!)
    expect(screen.getByTestId('url')).toHaveTextContent('/reports/warehouses?date=2026-11-20')
  })

  it('is hidden without the daily report permission', () => {
    open(['viewTransactionReport'])
    expect(screen.getByRole('form', { name: 'Transaction Report' })).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'All Warehouses Balance' })).not.toBeInTheDocument()
  })
})

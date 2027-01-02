import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it } from 'vitest'
import { server } from '../../../test/server'
import type { User } from '../../api/types'
import { AuthContext, type AuthValue } from '../auth/AuthContext'
import UsersPage from './UsersPage'

const admin: User = {
  _id: 'a1',
  userId: 'boss',
  name: 'Boss',
  role: 'admin',
  permissions: [],
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
}
// Locked out by wrong passwords for another 10 minutes.
const juan: User = {
  _id: 'u2',
  userId: 'juan',
  name: 'Juan',
  role: 'warehouse',
  permissions: ['addTransactions'],
  costCenters: ['servitek'],
  isActive: true,
  lockedUntil: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  createdAt: '2026-01-01T00:00:00.000Z',
}
const grace: User = {
  _id: 'u1',
  userId: 'grace',
  name: 'Grace',
  role: 'warehouse',
  permissions: ['addTransactions', 'viewItems'],
  costCenters: ['servitek'],
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
}

let patched: unknown[]
let unlocked: string[]
beforeEach(() => {
  patched = []
  unlocked = []
  server.use(
    http.get('/api/users', () => HttpResponse.json({ users: [admin, grace, juan] })),
    http.post('/api/users/:id/unlock', ({ params }) => {
      unlocked.push(String(params.id))
      return HttpResponse.json({ unlocked: true })
    }),
    // Answers like the backend: the whole user, with the changes applied.
    http.patch('/api/users/:id', async ({ request }) => {
      const changes = (await request.json()) as Partial<User>
      patched.push(changes)
      return HttpResponse.json({ user: { ...grace, ...changes } })
    }),
  )
  render(
    // The page only reads the logged-in user.
    <AuthContext.Provider value={{ user: admin, isLoading: false } as AuthValue}>
      <MemoryRouter>
        <UsersPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
})

const graceRow = () => screen.findByRole('row', { name: 'Grace, edit user' })
const itemsCheckbox = () => screen.getByRole('checkbox', { name: 'Allow user to open the Items page' })

it('shows the new permissions after they are saved', async () => {
  const user = userEvent.setup()
  expect(within(await graceRow()).getByText('Add transactions, Items page')).toBeInTheDocument()

  await user.click(await graceRow())
  expect(itemsCheckbox()).toBeChecked()
  await user.click(itemsCheckbox())
  await user.click(screen.getByRole('button', { name: 'Save changes' }))

  expect(patched).toEqual([{ permissions: ['addTransactions'] }])
  // The table row follows the save, without reloading the page.
  expect(await within(await graceRow()).findByText('Add transactions')).toBeInTheDocument()
  expect(within(await graceRow()).queryByText(/Items page/)).not.toBeInTheDocument()

  // Opening the user again starts from what was saved.
  await user.click(await graceRow())
  expect(itemsCheckbox()).not.toBeChecked()
})

it('ticks the pricelist along with changing prices, and saves both', async () => {
  const user = userEvent.setup()
  await user.click(await graceRow())
  expect(screen.getByRole('checkbox', { name: /^Allow user to open the Pricelist/ })).not.toBeChecked()
  await user.click(screen.getByRole('checkbox', { name: /^Allow user to change prices/ }))
  expect(screen.getByRole('checkbox', { name: /^Allow user to open the Pricelist/ })).toBeChecked()
  await user.click(screen.getByRole('button', { name: 'Save changes' }))

  expect(patched).toEqual([{ permissions: ['addTransactions', 'viewItems', 'viewPricelist', 'editPrices'] }])
  expect(await within(await graceRow()).findByText('Add transactions, Items page, Pricelist, Edit prices')).toBeInTheDocument()
})

it('names the Purchaser role, in the table and in Edit user', async () => {
  cleanup() // the page opened before each test has no purchaser
  const pat: User = { ...grace, _id: 'u3', userId: 'pat', name: 'Pat', role: 'purchaser', permissions: ['viewItems', 'viewPricelist', 'editPrices'] }
  server.use(http.get('/api/users', () => HttpResponse.json({ users: [pat] })))
  render(
    <AuthContext.Provider value={{ user: admin, isLoading: false } as AuthValue}>
      <MemoryRouter>
        <UsersPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
  const row = await screen.findByRole('row', { name: 'Pat, edit user' })
  expect(within(row).getByText('Purchaser')).toBeInTheDocument()

  await userEvent.setup().click(row)
  expect(screen.getByRole('textbox', { name: 'Role' })).toHaveValue('Purchaser')
})

it("renames a user and shows the new name in the table", async () => {
  const user = userEvent.setup()
  await user.click(await graceRow())
  const nameField = screen.getByRole('textbox', { name: /Full name/ })
  await user.clear(nameField)
  await user.type(nameField, '  Grace Hopper ')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))

  expect(patched).toEqual([{ name: 'Grace Hopper' }])
  expect(await screen.findByRole('row', { name: 'Grace Hopper, edit user' })).toBeInTheDocument()
})

// "Cost center" means a group of warehouses (Servitek, Tyrepro); users are assigned warehouses.
it('calls the warehouses a user works in warehouses, in the table and for each kind of account', async () => {
  const user = userEvent.setup()
  await user.click(await graceRow())
  expect(screen.getByRole('columnheader', { name: 'Warehouses' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: /^Warehouses/ })).toBeInTheDocument()
  expect(document.body).not.toHaveTextContent(/cost center/i)

  await user.click(screen.getByRole('row', { name: 'Boss, edit user' }))
  expect(screen.getByLabelText('Warehouses')).toHaveValue('All warehouses')
  expect(document.body).not.toHaveTextContent(/cost center/i)
})

it("won't save a blank name", async () => {
  const user = userEvent.setup()
  await user.click(await graceRow())
  await user.clear(screen.getByRole('textbox', { name: /Full name/ }))
  await user.click(screen.getByRole('button', { name: 'Save changes' }))

  expect(await screen.findByText('Enter a name')).toBeInTheDocument()
  expect(patched).toEqual([])
})

const juanRow = () => screen.findByRole('row', { name: 'Juan, edit user' })

it('shows locked accounts and unlocks them', async () => {
  const user = userEvent.setup()
  expect(within(await juanRow()).getByText('Locked')).toBeInTheDocument()
  expect(within(await graceRow()).queryByText('Locked')).not.toBeInTheDocument()

  await user.click(await juanRow())
  expect(screen.getByText(/Locked out after too many wrong passwords/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Unlock now' }))

  expect(unlocked).toEqual(['u2'])
  expect(await screen.findByText('Unlocked. Juan can sign in now.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Unlock now' })).not.toBeInTheDocument()
  // The table follows, without reloading the page.
  expect(within(await juanRow()).queryByText('Locked')).not.toBeInTheDocument()
})

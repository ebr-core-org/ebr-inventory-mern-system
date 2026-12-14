import { render, screen, within } from '@testing-library/react'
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
beforeEach(() => {
  patched = []
  server.use(
    http.get('/api/users', () => HttpResponse.json({ users: [admin, grace] })),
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

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, expect, it } from 'vitest'
import { server } from '../../../test/server'
import { CostCenterContext } from '../costCenter/CostCenterContext'
import CreateUserPage from './CreateUserPage'

let created: unknown[]
beforeEach(() => {
  created = []
  server.use(
    // Answers like the backend: the new user, without the password.
    http.post('/api/users', async ({ request }) => {
      const sent = (await request.json()) as Record<string, unknown>
      created.push(sent)
      const user: Record<string, unknown> = { _id: 'u9', isActive: true, createdAt: '2027-01-02T00:00:00.000Z', ...sent }
      delete user.password
      return HttpResponse.json({ user }, { status: 201 })
    }),
  )
  render(
    <CostCenterContext.Provider value={{ costCenter: 'servitek', allowed: ['servitek'], canSwitch: false, setCostCenter: () => {} }}>
      <CreateUserPage />
    </CostCenterContext.Provider>,
  )
})

const pickRole = (role: string) => userEvent.setup().selectOptions(screen.getByRole('combobox', { name: 'Role' }), role)
// The ticked permissions, by label.
const ticked = () =>
  within(screen.getByRole('group', { name: 'Permissions' }))
    .queryAllByRole<HTMLInputElement>('checkbox', { checked: true })
    .map((box) => box.labels![0].textContent)

it("ticks a purchaser's permissions, and only the next role's after changing it", async () => {
  await pickRole('purchaser')
  expect(ticked()).toEqual([
    expect.stringMatching(/^Allow user to open the Items page/),
    expect.stringMatching(/^Allow user to open the Pricelist/),
    expect.stringMatching(/^Allow user to change prices/),
    expect.stringMatching(/^Allow user to view price history/),
  ])

  await pickRole('sales')
  expect(ticked()).toEqual([
    expect.stringMatching(/^Allow user to open the Items page/),
    expect.stringMatching(/^Allow user to open the Pricelist/),
  ])
})

it('unticks changing prices and price history along with the pricelist', async () => {
  await pickRole('purchaser')
  await userEvent.setup().click(screen.getByRole('checkbox', { name: /^Allow user to open the Pricelist/ }))
  expect(ticked()).toEqual([expect.stringMatching(/^Allow user to open the Items page/)])
})

it('creates a purchaser with the permissions ticked', async () => {
  const user = userEvent.setup()
  await user.type(screen.getByRole('textbox', { name: /^ID/ }), 'pat')
  await user.type(screen.getByRole('textbox', { name: /^Full name/ }), 'Pat Purchaser')
  await user.type(screen.getByLabelText(/^Password/), 'password123')
  await user.type(screen.getByLabelText(/^Confirm password/), 'password123')
  await pickRole('purchaser')
  await user.click(screen.getByRole('button', { name: 'Create user' }))

  expect(await screen.findByRole('status')).toHaveTextContent('User "pat" (purchaser, Servitek (#2 - #7)) created.')
  expect(created).toEqual([
    {
      userId: 'pat',
      name: 'Pat Purchaser',
      password: 'password123',
      role: 'purchaser',
      costCenters: ['servitek'],
      permissions: ['viewItems', 'viewPricelist', 'editPrices', 'viewPriceHistory'],
    },
  ])
})

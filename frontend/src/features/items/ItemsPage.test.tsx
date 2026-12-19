import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { server } from '../../../test/server'
import { AuthContext, type AuthValue } from '../auth/AuthContext'
import { CostCenterContext, type CostCenterValue } from '../costCenter/CostCenterContext'
import ItemsPage from './ItemsPage'

// Live updates need a browser connection jsdom doesn't have.
vi.mock('../../hooks/useLiveUpdates', () => ({ useLiveUpdates: () => {} }))

// The file names sent to the import endpoint.
let imported: string[]
beforeEach(() => {
  imported = []
  server.use(
    http.get('/api/items', () => HttpResponse.json({ items: [], page: 1, limit: 50, total: 0, totalPages: 1 })),
    http.get('/api/items/facets', () => HttpResponse.json({ categories: [], brands: [] })),
    http.get('/api/items/imports/latest', () => HttpResponse.json({ import: null })),
    http.post('/api/items/import', ({ request }) => {
      imported.push(decodeURIComponent(request.headers.get('X-File-Name')!))
      return HttpResponse.json(
        {
          importId: 'i1',
          added: 2,
          asOf: '2026-12-19T00:00:00.000Z',
          dated: null,
          skippedExisting: [],
          skippedDuplicates: [],
          invalid: [],
        },
        { status: 201 },
      )
    }),
  )
})

// Opens the page in Carlota as an admin and chooses a file to import.
async function chooseFile() {
  const { container } = render(
    <MemoryRouter>
      <AuthContext.Provider value={{ user: { role: 'admin', permissions: [] } } as unknown as AuthValue}>
        <CostCenterContext.Provider value={{ costCenter: 'carlota' } as CostCenterValue}>
          <ItemsPage />
        </CostCenterContext.Provider>
      </AuthContext.Provider>
    </MemoryRouter>,
  )
  await userEvent.upload(container.querySelector<HTMLInputElement>('input[type="file"]')!, new File(['x'], 'stock.xlsx'))
  return screen.findByRole('dialog', { name: 'Import into Carlota?' })
}

it('names the file and the warehouse, and imports only after confirming', async () => {
  const dialog = await chooseFile()
  expect(within(dialog).getByText('stock.xlsx')).toBeInTheDocument()
  expect(imported).toEqual([])

  await userEvent.click(within(dialog).getByRole('button', { name: 'Import into Carlota' }))

  expect(await screen.findByText(/Imported 2 new items from stock.xlsx/)).toBeInTheDocument()
  expect(imported).toEqual(['stock.xlsx'])
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('imports nothing when cancelled', async () => {
  const dialog = await chooseFile()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(imported).toEqual([])
})

it('keeps the dialog open with the reason when the import fails', async () => {
  server.use(http.post('/api/items/import', () => HttpResponse.json({ message: 'Missing column: BRAND NAME.' }, { status: 400 })))
  const dialog = await chooseFile()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Import into Carlota' }))
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Missing column: BRAND NAME.')
})

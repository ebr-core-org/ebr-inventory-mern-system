import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '../../../test/server'
import { todayInputValue } from '../../utils/format'
import WarehouseReportPage from './WarehouseReportPage'

vi.mock('../../api/download', () => ({ saveDownload: vi.fn() }))

let requests: URLSearchParams[]
let exports: URLSearchParams[]
let facets: URLSearchParams[]
beforeEach(() => {
  requests = []
  exports = []
  facets = []
  server.use(
    http.get('/api/reports/warehouses', ({ request }) => {
      requests.push(new URL(request.url).searchParams)
      return HttpResponse.json({
        generatedAt: new Date().toISOString(),
        preparedBy: 'Ana',
        warehouses: [
          { value: 'servitek', label: 'Servitek' },
          { value: 'repair-shop', label: 'Repair shop' },
          { value: 'carlota', label: 'Carlota' },
        ],
        rows: [{ code: '2.25-17', brand: 'IZUMI', category: 'TUBES', balances: { servitek: -4, 'repair-shop': 0 }, total: -4 }],
      })
    }),
    http.get('/api/reports/warehouses/export', ({ request }) => {
      exports.push(new URL(request.url).searchParams)
      return new HttpResponse('file')
    }),
    http.get('/api/items/facets', ({ request }) => {
      facets.push(new URL(request.url).searchParams)
      return HttpResponse.json({ categories: [], brands: [], addedBy: [], addedToday: 0 })
    }),
  )
})

function Location() {
  return <output data-testid="url">{useLocation().search}</output>
}

function open(query: string) {
  render(
    <MemoryRouter initialEntries={[`/reports/warehouses?${query}`]}>
      <WarehouseReportPage />
      <Location />
    </MemoryRouter>,
  )
}

describe('WarehouseReportPage', () => {
  it("shows today's report when the date in the link is not a date", async () => {
    open('date=abc')
    await screen.findByText('2.25-17')
    expect(requests[0].get('date')).toBe(todayInputValue())
  })

  it('has a column for each warehouse the server sends, then the total', async () => {
    open('date=2026-11-20')
    const row = (await screen.findByText('2.25-17')).closest('tr')!
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Item description', 'Category', 'Brand name', 'Servitek', 'Repair shop', 'Carlota', 'Total',
    ])
    // 0 is carried without stock; — is not carried.
    expect(within(row).getAllByRole('cell').map((td) => td.textContent)).toEqual(['2.25-17', 'TUBES', 'IZUMI', '-4', '0', '—', '-4'])
  })

  it('sends the date, sort and filters to the report and the Excel export', async () => {
    open('date=2026-11-20&sort=brand&search=2.25&stock=negative&category=TUBES')
    await screen.findByText('2.25-17')
    await userEvent.click(screen.getByRole('button', { name: 'Export Excel' }))
    await waitFor(() => expect(exports).toHaveLength(1))
    for (const params of [requests[0], exports[0]]) {
      expect(Object.fromEntries(params)).toEqual({ date: '2026-11-20', sort: 'brand', search: '2.25', stock: 'negative', category: 'TUBES' })
    }
  })

  const headers = () => screen.getAllByRole('columnheader').map((th) => th.textContent)
  const openMenu = () => userEvent.click(screen.getByRole('button', { name: /^Columns/ }))
  const box = (name: string) => screen.getByRole('checkbox', { name })

  it('hides a warehouse on the page, in the request and in the Excel export', async () => {
    open('date=2026-11-20')
    await screen.findByText('2.25-17')
    await openMenu()
    await userEvent.click(box('Carlota'))
    expect(screen.getByTestId('url')).toHaveTextContent('hide=carlota')
    expect(headers()).toEqual(['Item description', 'Category', 'Brand name', 'Servitek', 'Repair shop', 'Total'])
    expect(screen.getByText(/Servitek, Repair shop$/)).toBeInTheDocument()
    await waitFor(() => expect(requests.at(-1)!.get('hide')).toBe('carlota'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Export Excel' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: 'Export Excel' }))
    await waitFor(() => expect(exports[0]?.get('hide')).toBe('carlota'))
  })

  it('hides Brand name without loading the report again, but leaves it out of the export', async () => {
    open('date=2026-11-20')
    await screen.findByText('2.25-17')
    await openMenu()
    await userEvent.click(box('Brand name'))
    expect(headers()).not.toContain('Brand name')
    await userEvent.click(screen.getByRole('button', { name: 'Export Excel' }))
    await waitFor(() => expect(exports[0]?.get('hide')).toBe('brand'))
    expect(requests).toHaveLength(1)
  })

  it('keeps the last warehouse', async () => {
    open('date=2026-11-20&hide=servitek,carlota')
    await screen.findByText('2.25-17')
    await openMenu()
    expect(box('Repair shop')).toBeDisabled()
    expect(box('Servitek')).toBeEnabled()
    await userEvent.click(box('Servitek'))
    expect(box('Repair shop')).toBeEnabled()
  })

  it('loads filter choices from all warehouses, and keeps the filters when the date changes', async () => {
    open('date=2026-11-20&category=TUBES')
    await screen.findByText('2.25-17')
    await userEvent.click(screen.getByRole('button', { name: /^Filter/ }))
    await waitFor(() => expect(facets[0]?.get('warehouses')).toBe('all'))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await userEvent.click(screen.getByRole('button', { name: 'Change date' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(screen.getByTestId('url')).toHaveTextContent('?category=TUBES&date=2026-11-20')
  })
})

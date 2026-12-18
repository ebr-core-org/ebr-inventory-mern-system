import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '../../../test/server'
import { CostCenterContext, type CostCenterValue } from '../costCenter/CostCenterContext'
import { todayInputValue } from '../../utils/format'
import DailyReportPage from './DailyReportPage'

vi.mock('../../api/download', () => ({ saveDownload: vi.fn() }))

const ROW = { _id: 'a', itemId: 'ITM-00001', code: '2.25-17', brand: 'IZUMI', typeDesign: '', category: 'TUBES', endingBalance: 4, lastTransactionDate: null }

let requests: URLSearchParams[]
let exports: URLSearchParams[]
let rows: object[]
beforeEach(() => {
  requests = []
  exports = []
  rows = [ROW]
  server.use(
    http.get('/api/reports/daily', ({ request }) => {
      requests.push(new URL(request.url).searchParams)
      return HttpResponse.json({ generatedAt: new Date().toISOString(), preparedBy: 'Ana', rows, negativeCount: 0 })
    }),
    http.get('/api/reports/daily/export', ({ request }) => {
      exports.push(new URL(request.url).searchParams)
      return new HttpResponse('file')
    }),
    // No stock counts, as for a user who can't see item stock.
    http.get('/api/items/facets', () =>
      HttpResponse.json({ categories: [{ value: 'TUBES', count: 2 }], brands: [{ value: 'IZUMI', count: 1 }], addedBy: [], addedToday: 0 }),
    ),
  )
})

function Location() {
  return <output data-testid="url">{useLocation().search}</output>
}
const url = () => new URLSearchParams(screen.getByTestId('url').textContent ?? '')

function open(query: string) {
  render(
    <MemoryRouter initialEntries={[`/reports/daily?${query}`]}>
      <CostCenterContext.Provider value={{ costCenter: 'servitek', allowed: ['servitek'] } as CostCenterValue}>
        <DailyReportPage />
        <Location />
      </CostCenterContext.Provider>
    </MemoryRouter>,
  )
}

// The same key may come as category or category[], however the client writes lists.
const list = (params: URLSearchParams, key: string) => [...params.getAll(key), ...params.getAll(`${key}[]`)]

describe('DailyReportPage dates', () => {
  it.each(['date=abc', 'from=abc&to=2026-02-31'])("shows today's report for a link with %s", async (query) => {
    open(query)
    await screen.findByText('ITM-00001')
    expect(requests[0].get('from') ?? requests[0].get('date')).toBe(todayInputValue())
    expect(requests[0].get('to') ?? requests[0].get('date')).toBe(todayInputValue())
  })
})

describe('DailyReportPage filters', () => {
  it('sends the filters in the URL to the report and the Excel export', async () => {
    open('date=2026-11-20&search=2.25&stock=in&category=TUBES&brand=IZUMI')
    await screen.findByText('ITM-00001')
    await userEvent.click(screen.getByRole('button', { name: 'Export Excel' }))
    await waitFor(() => expect(exports).toHaveLength(1))
    for (const params of [requests[0], exports[0]]) {
      expect(params.get('search')).toBe('2.25')
      expect(params.get('stock')).toBe('in')
      expect(list(params, 'category')).toEqual(['TUBES'])
      expect(list(params, 'brand')).toEqual(['IZUMI'])
      expect(params.get('to')).toBe('2026-11-20')
    }
    expect(screen.getByText('Filtered by')).toBeInTheDocument()
  })

  it('applies the search box after typing, keeping the dates, sort and hidden columns', async () => {
    open('date=2026-11-20&sort=brand&hide=itemId')
    await screen.findByText('2.25-17')
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search items' }), 'tube')
    await waitFor(() => expect(url().get('search')).toBe('tube'))
    expect(Object.fromEntries(url())).toEqual({ date: '2026-11-20', sort: 'brand', hide: 'itemId', search: 'tube' })
  })

  it('applies a filter without touching the report dates, and Clear all removes it', async () => {
    open('from=2026-11-01&to=2026-11-20')
    await screen.findByText('ITM-00001')
    await userEvent.click(screen.getByRole('button', { name: 'Filter' }))
    await userEvent.click(await screen.findByRole('checkbox', { name: /TUBES/ }))
    await userEvent.click(screen.getByRole('radio', { name: 'In stock' }))
    await userEvent.click(screen.getByRole('button', { name: 'Show results' }))
    expect(Object.fromEntries(url())).toEqual({ from: '2026-11-01', to: '2026-11-20', stock: 'in', category: 'TUBES' })

    await userEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(Object.fromEntries(url())).toEqual({ from: '2026-11-01', to: '2026-11-20' })
  })

  it('keeps the filters when the dates change', async () => {
    open('date=2026-11-20&search=tube&category=TUBES&hide=itemId')
    await screen.findByText('2.25-17')
    await userEvent.click(screen.getByRole('button', { name: 'Change dates' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(Object.fromEntries(url())).toEqual({ date: '2026-11-20', search: 'tube', category: 'TUBES', hide: 'itemId' })
  })

  it('says so when nothing matches, with nothing to export or print', async () => {
    rows = []
    open('date=2026-11-20&search=zzz')
    expect(await screen.findByText('No items match these filters.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export Excel' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Print' })).toBeDisabled()
  })
})

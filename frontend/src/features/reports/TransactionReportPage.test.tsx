import { render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { server } from '../../../test/server'
import { todayInputValue } from '../../utils/format'
import { CostCenterContext, type CostCenterValue } from '../costCenter/CostCenterContext'
import TransactionReportPage from './TransactionReportPage'

it("shows today's report when the dates in the link are not dates", async () => {
  const requests: URLSearchParams[] = []
  server.use(
    http.get('/api/reports/transactions', ({ request }) => {
      requests.push(new URL(request.url).searchParams)
      return HttpResponse.json({
        generatedAt: new Date().toISOString(),
        preparedBy: 'Ana',
        rows: [{ _id: 'a', itemId: 'ITM-00001', code: '2.25-17', brand: 'IZUMI', category: 'TUBES', in: 1, out: 0, adjust: 0, endingBalance: 4 }],
        totals: { in: 1, out: 0, adjust: 0 },
      })
    }),
  )
  render(
    <MemoryRouter initialEntries={['/reports/transactions?from=abc&to=2026-02-31']}>
      <CostCenterContext.Provider value={{ costCenter: 'servitek', allowed: ['servitek'] } as CostCenterValue}>
        <TransactionReportPage />
      </CostCenterContext.Provider>
    </MemoryRouter>,
  )
  await screen.findByText('ITM-00001')
  expect(Object.fromEntries(requests[0])).toEqual({ from: todayInputValue(), to: todayInputValue() })
})

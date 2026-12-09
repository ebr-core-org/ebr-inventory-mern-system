import api from './client'
import type { StockTransfer, TransferInput } from './types'

// Stock Transfer: { fromCostCenter, toCostCenter, date, reference, notes, lines: [{ fromItemId, toItemId, quantity }] }.
// Every line becomes an OUT in From and an IN in To (backend transfers.controller.js).
export async function createTransfer(body: TransferInput): Promise<StockTransfer> {
  const { data } = await api.post<{ transfer: StockTransfer }>('/transfers', body)
  return data.transfer
}

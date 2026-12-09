import api from './client'
import type { BatchOutInput, Id, IsoDate, ReceivingReportInput, SlipKind, SlipRedated, SlipSaved } from './types'

// Has this Ref. No. been saved before on a slip of this kind ('IN' | 'OUT')? Returns { savedAt } or null.
export async function checkReportNo(reportNo: string, kind: SlipKind = 'IN'): Promise<{ savedAt: IsoDate } | null> {
  const { data } = await api.get<{ existing: { savedAt: IsoDate } | null }>('/receiving-reports/check', { params: { reportNo, kind } })
  return data.existing
}

// Bodega Receiving Report: { date, origin, customerName, receivedBy, reportNo,
// lines: [{ itemId, quantity, unit }], allowDuplicate }. Every line is saved as IN.
export async function createReceivingReport(report: ReceivingReportInput): Promise<SlipSaved> {
  const { data } = await api.post<SlipSaved>('/receiving-reports', report)
  return data
}

// Batch Out slip: { date, customerName, releasedBy, reportNo, lines, allowDuplicate }.
// Every line is saved as OUT.
export async function createBatchOut(slip: BatchOutInput): Promise<SlipSaved> {
  const { data } = await api.post<SlipSaved>('/receiving-reports/out', slip)
  return data
}

// Admin: moves the whole slip that transaction `transactionId` is on (and every transaction on it) to
// `date` ("YYYY-MM-DD"). Each item's balance is recalculated. { report, changed }.
export async function updateSlipDate(transactionId: Id, date: string): Promise<SlipRedated> {
  const { data } = await api.patch<SlipRedated>(`/receiving-reports/by-transaction/${transactionId}/date`, { date })
  return data
}

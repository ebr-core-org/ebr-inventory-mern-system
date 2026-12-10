import type { Unit } from '../api/types'

// Limits the server also enforces. The backend contract test (backend/test/unit/contract.test.js)
// checks they match.

// Item lines on a receiving report, Batch Out slip or stock transfer (backend models/ReceivingReport.js).
export const LINE_LIMIT = 12

// Units on a receiving report or Batch Out line (backend models/ReceivingReport.js UNITS).
export const UNITS: Unit[] = ['pcs', 'sets', 'pairs', 'boxes', 'rolls']

// How far a clock may be off before the app warns (backend services/clock.service.js).
export const MAX_DRIFT_MS = 2 * 60 * 1000

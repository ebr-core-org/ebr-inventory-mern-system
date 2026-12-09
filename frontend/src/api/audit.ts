import api, { cleanParams } from './client'
import type { AuditFacets, AuditLog, RequestOptions } from './types'

export interface AuditQuery {
  type?: string[]
  user?: string[]
  from?: string
  to?: string
  search?: string
  page?: number
  limit?: number
}

// Admin Activity page. type and user are lists (see features/audit/activityFilters.js);
// from / to: "YYYY-MM-DD".
export async function getAuditLog(
  { type, user, from, to, search, page, limit }: AuditQuery = {},
  { signal }: RequestOptions = {},
): Promise<AuditLog> {
  const { data } = await api.get<AuditLog>('/audit', { params: cleanParams({ type, user, from, to, search, page, limit }), signal })
  return data
}

// Choices and counts for the Activity filter dropdown.
export async function getAuditFacets(): Promise<AuditFacets> {
  const { data } = await api.get<AuditFacets>('/audit/facets')
  return data
}

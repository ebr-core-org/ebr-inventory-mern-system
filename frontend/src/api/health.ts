import api from './client'
import type { Health } from './types'

export async function getHealth(): Promise<Health> {
  // 503 still carries a useful body (db status), so don't treat it as an error.
  const { data } = await api.get<Health>('/health', { validateStatus: (s) => s < 600 })
  return data
}

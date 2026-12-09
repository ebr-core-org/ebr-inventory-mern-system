import api from './client'
import type { Dashboard, RequestOptions } from './types'

// The dashboard's numbers for the current cost center. Sections the user can't see are null.
export async function getDashboard({ signal }: RequestOptions = {}): Promise<Dashboard> {
  const { data } = await api.get<Dashboard>('/dashboard', { signal })
  return data
}

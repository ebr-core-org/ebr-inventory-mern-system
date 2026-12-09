import api from './client'
import type { User } from './types'

export async function login(userId: string, password: string): Promise<User> {
  const { data } = await api.post<{ user: User }>('/auth/login', { userId, password })
  return data.user
}

export async function logout(): Promise<void> {
  await api.post('/auth/logout')
}

export async function getCurrentUser(): Promise<User> {
  const { data } = await api.get<{ user: User }>('/auth/me')
  return data.user
}

// A failed request (an axios error): no response means the server couldn't be reached.
interface RequestError {
  response?: { data?: { message?: string } }
}

// err: what a catch block caught (unknown in TypeScript), normally an axios error.
export function getErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const { response } = err as RequestError
  if (!response) return 'Cannot reach the server. Check that the API is running.'
  return response.data?.message || fallback
}

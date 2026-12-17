import api from './client'
import type { CostCenter, Id, Permission, RequestOptions, Role, User } from './types'

export interface NewUser {
  userId: string
  name: string
  password: string
  role: Role
  costCenters?: CostCenter[]
  permissions?: Permission[]
}

export interface UserChanges {
  name?: string
  costCenters?: CostCenter[]
  permissions?: Permission[]
  isActive?: boolean
}

// costCenters: one or more, required unless role is 'admin' (admins switch between every cost center).
// permissions: see utils/permissions.js; the role's defaults when left out, none for admins.
export async function createUser({ userId, name, password, role, costCenters, permissions }: NewUser): Promise<User> {
  const { data } = await api.post<{ user: User }>('/users', { userId, name, password, role, costCenters, permissions })
  return data.user
}

// Every account, for User management.
export async function getUsers({ signal }: RequestOptions = {}): Promise<User[]> {
  const { data } = await api.get<{ users: User[] }>('/users', { signal })
  return data.users
}

// Lets a user locked out by wrong passwords try again at once. unlocked: whether they were locked.
export async function unlockUser(id: Id): Promise<boolean> {
  const { data } = await api.post<{ unlocked: boolean }>(`/users/${id}/unlock`)
  return data.unlocked
}

// Edit user: { name?, costCenters?, permissions?, isActive? }. Anyone can be renamed. Only
// non-admins have cost centers and permissions, and admins can't disable themselves. Returns
// the saved user.
export async function updateUser(id: Id, changes: UserChanges): Promise<User> {
  const { data } = await api.patch<{ user: User }>(`/users/${id}`, changes)
  return data.user
}

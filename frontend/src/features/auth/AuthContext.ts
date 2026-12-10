import { createContext } from 'react'
import type { User } from '../../api/types'

// What AuthProvider shares. user is null when nobody is logged in.
export interface AuthValue {
  user: User | null
  isLoading: boolean
  login: (userId: string, password: string) => Promise<User>
  logout: () => Promise<void>
}

export const AuthContext = createContext<AuthValue | null>(null)

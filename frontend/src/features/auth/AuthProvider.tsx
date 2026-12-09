import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import api from '../../api/client'
import * as authApi from '../../api/auth'
import { forgetViews } from '../../utils/rememberedViews'
import { AuthContext, type AuthValue } from './AuthContext'
import type { User } from '../../api/types'

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  // Restore the session from the httpOnly cookie on first load.
  useEffect(() => {
    authApi
      .getCurrentUser()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setIsLoading(false))
  }, [])

  // Any 401 from a protected endpoint means the session ended: drop back to the login screen.
  useEffect(() => {
    const id = api.interceptors.response.use(undefined, (err) => {
      const url = err.config?.url ?? ''
      if (err.response?.status === 401 && !url.startsWith('/auth/')) setUser(null)
      return Promise.reject(err)
    })
    return () => api.interceptors.response.eject(id)
  }, [])

  const login = useCallback(async (userId: string, password: string) => {
    const loggedIn = await authApi.login(userId, password)
    // The next user starts with no filters.
    forgetViews()
    setUser(loggedIn)
    return loggedIn
  }, [])

  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } finally {
      forgetViews()
      setUser(null)
    }
  }, [])

  const value = useMemo<AuthValue>(() => ({ user, isLoading, login, logout }), [user, isLoading, login, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

import {
  useEffect,
  useState,
  type ReactNode,
} from 'react'

import { apiRequest, endSession, SessionExpiredError } from '../api/client'
import { AuthContext, type User } from './AuthContextValue'

type LoginResponse = {
  access_token: string
  token_type: string
}


const TOKEN_KEY = 'kotrack_access_token'

export function AuthProvider({
  children,
}: {
  children: ReactNode
}) {
  const [user, setUser] =
    useState<User | null>(null)

  const [token, setToken] =
    useState<string | null>(
      () => localStorage.getItem(TOKEN_KEY),
    )

  const [loading, setLoading] =
    useState(true)

  useEffect(() => {
    let cancelled = false
    let retry: ReturnType<typeof setTimeout> | undefined

    async function restoreSession() {
      try {
        const currentUser =
          await apiRequest<User>(
            '/api/users/me',
          )

        if (cancelled) return
        setToken(localStorage.getItem(TOKEN_KEY))
        setUser(currentUser)
        setLoading(false)
      } catch (error) {
        if (cancelled) return
        if (error instanceof SessionExpiredError) {
          localStorage.removeItem(TOKEN_KEY)
          setToken(null)
          setUser(null)
          setLoading(false)
        } else {
          // Keep the valid session during temporary network/server failures.
          retry = setTimeout(restoreSession, 5000)
        }
      }
    }

    restoreSession()
    return () => {
      cancelled = true
      if (retry) clearTimeout(retry)
    }
  }, [])

  async function login(
    name: string,
    password: string,
    onCredentialsVerified?: () => void,
  ) {
    const cleanName = name.trim()

    if (!cleanName) {
      throw new Error('Name is required.')
    }

    if (!password) {
      throw new Error('Password is required.')
    }

    // Step 1: authenticate
    const response =
      await apiRequest<LoginResponse>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({
            name: cleanName,
            password,
          }),
        },
      )

    // The backend has verified the password. Let the login UI show its
    // verification stage while the authenticated profile is initialized.
    onCredentialsVerified?.()

    // Step 2: store token immediately
    localStorage.setItem(
      TOKEN_KEY,
      response.access_token,
    )

    setToken(response.access_token)

    // Step 3: retrieve the authenticated user
    let currentUser: User
    try {
      currentUser = await apiRequest<User>(
        '/api/users/me',
        {
          headers: {
            Authorization:
              `Bearer ${response.access_token}`,
          },
        },
      )
    } catch (error) {
      localStorage.removeItem(TOKEN_KEY)
      setToken(null)
      setUser(null)
      throw error
    }

    setUser(currentUser)

    return currentUser
  }

  function updateUser(
    updatedUser: User,
  ) {
    setUser(updatedUser)
  }

  function logout() {
    void endSession().catch(() => { /* local logout still completes */ })
    localStorage.removeItem(TOKEN_KEY)
    setToken(null)
    setUser(null)
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        login,
        logout,
        updateUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

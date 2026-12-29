const API_URL = import.meta.env.VITE_API_URL ?? ''

const TOKEN_KEY = 'kotrack_access_token'

export class SessionExpiredError extends Error {}

let refreshPromise: Promise<string> | undefined
function expired(token: string | null): boolean {
  if (!token) return true
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(part)).exp * 1000 <= Date.now() + 15000
  } catch { return true }
}

export async function refreshSession(previous: string | null): Promise<string> {
  if (refreshPromise) return refreshPromise
  const run = async () => {
    const current = localStorage.getItem(TOKEN_KEY)
    if (current !== previous && !expired(current)) return current!
    const response = await fetch(`${API_URL}/api/auth/refresh`, { method: 'POST', credentials: 'include', signal: AbortSignal.timeout(15000) })
    if (response.status === 401) {
      if (localStorage.getItem(TOKEN_KEY) === current) localStorage.removeItem(TOKEN_KEY)
      throw new SessionExpiredError('Your session has expired. Please sign in again.')
    }
    if (!response.ok) throw new Error('Unable to refresh your session.')
    const data = await response.json() as {access_token: string}
    localStorage.setItem(TOKEN_KEY, data.access_token)
    return data.access_token
  }
  refreshPromise = (navigator.locks ? navigator.locks.request('kotrack-refresh', run) : run())
    .finally(() => { refreshPromise = undefined })
  return refreshPromise
}

export async function endSession(): Promise<void> {
  await fetch(`${API_URL}/api/auth/logout`, {method: 'POST', credentials: 'include'})
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const publicAuth = ['/api/auth/login', '/api/auth/register', '/api/auth/token'].includes(path) || path.startsWith('/api/auth/password-reset')
  let token = localStorage.getItem(TOKEN_KEY)
  if (!publicAuth && expired(token)) token = await refreshSession(token)

  const headers = new Headers(options.headers)

  /*
   * IMPORTANT:
   * FormData must NOT receive a manually assigned
   * application/json Content-Type.
   *
   * The browser automatically creates:
   *
   * multipart/form-data; boundary=...
   *
   * when body is FormData.
   */
  const isFormData = options.body instanceof FormData

  if (
    options.body &&
    !isFormData &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json')
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  let response: Response
  const signal = options.signal ?? AbortSignal.timeout(15000)

  try {
    response = await fetch(`${API_URL}${path}`, { ...options, headers, credentials: 'include', signal })
    if (response.status === 401 && !publicAuth) {
      token = await refreshSession(token)
      headers.set('Authorization', `Bearer ${token}`)
      response = await fetch(`${API_URL}${path}`, { ...options, headers, credentials: 'include', signal })
    }
  } catch (error) {
    if (error instanceof SessionExpiredError) throw error
    throw new Error('Unable to connect to KoTrack server. Please make sure the backend is running.', { cause: error })
  }

  if (response.status === 401 && !publicAuth) {
    throw new SessionExpiredError('Your session has expired. Please sign in again.')
  }

  const contentType =
    response.headers.get('content-type') || ''

  const data: unknown = contentType.includes(
    'application/json',
  )
    ? await response.json().catch(() => null)
    : await response.text().catch(() => null)

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`

    if (
      data &&
      typeof data === 'object' &&
      'detail' in data
    ) {
      const detail = (
        data as {
          detail?: unknown
        }
      ).detail

      if (typeof detail === 'string') {
        message = detail
      } else if (Array.isArray(detail)) {
        message = detail
          .map((item) => {
            if (
              item &&
              typeof item === 'object' &&
              'msg' in item
            ) {
              return String(
                (item as { msg: unknown }).msg,
              )
            }

            return String(item)
          })
          .join(', ')
      }
    }

    throw new Error(message)
  }

  if (
    response.status === 204 ||
    data === null ||
    data === ''
  ) {
    return undefined as T
  }

  return data as T
}

export async function apiBlobRequest(
  path: string,
): Promise<Blob> {
  const headers = new Headers()
  let token = localStorage.getItem(TOKEN_KEY)
  if (expired(token)) token = await refreshSession(token)
  headers.set('Authorization', `Bearer ${token}`)
  let response: Response

  try {
    response = await fetch(`${API_URL}${path}`, { headers, credentials: 'include' })
    if (response.status === 401) {
      token = await refreshSession(token)
      headers.set('Authorization', `Bearer ${token}`)
      response = await fetch(`${API_URL}${path}`, { headers, credentials: 'include' })
    }
  } catch {
    throw new Error(
      'Unable to reach KoTrack API. Check your connection and try again.',
    )
  }

  if (response.status === 401) {
    localStorage.removeItem(TOKEN_KEY)

    throw new SessionExpiredError(
      'Your session has expired. Please sign in again.',
    )
  }

  if (!response.ok) {
    throw new Error(
      `Unable to open receipt (HTTP ${response.status}).`,
    )
  }

  return response.blob()
}
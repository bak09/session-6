import { decodeJwtPayload } from '../lib/jwt'
import { expectJson, expectOk, readTextSafe, HttpError } from '../lib/net'

type LoginResponse = {
  access_token: string
  refresh_token: string
  expires_in: number
  token_type: string
  scope?: string
}

type AuthState = {
  accessToken: string | null
  refreshToken: string | null
  expiresAtEpochMs: number | null
}

const STORAGE_KEY = 'file-platform.auth.v1'

function loadState(): AuthState {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (!raw) return { accessToken: null, refreshToken: null, expiresAtEpochMs: null }
  try {
    const parsed = JSON.parse(raw) as Partial<AuthState>
    return {
      accessToken: typeof parsed.accessToken === 'string' ? parsed.accessToken : null,
      refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : null,
      expiresAtEpochMs: typeof parsed.expiresAtEpochMs === 'number' ? parsed.expiresAtEpochMs : null,
    }
  } catch {
    return { accessToken: null, refreshToken: null, expiresAtEpochMs: null }
  }
}

function persistState(next: AuthState) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
}

let state: AuthState = loadState()

export function getAuthSnapshot(): AuthState {
  return { ...state }
}

export function getCurrentUserLabel(): string {
  if (!state.accessToken) return 'guest'
  const payload = decodeJwtPayload(state.accessToken)
  return payload?.preferred_username || payload?.email || payload?.sub || 'user'
}

export function getCurrentRealmRoles(): string[] {
  if (!state.accessToken) return []
  const payload = decodeJwtPayload(state.accessToken)
  const roles = payload?.realm_access?.roles
  return Array.isArray(roles) ? roles.filter((r) => typeof r === 'string') : []
}

export function hasRealmRole(role: string): boolean {
  const wanted = role.trim().toUpperCase()
  if (!wanted) return false
  return getCurrentRealmRoles().some((r) => r.trim().toUpperCase() === wanted)
}

function setTokensFromLoginResponse(resp: LoginResponse) {
  const expiresAtEpochMs = Date.now() + resp.expires_in * 1000
  state = { accessToken: resp.access_token, refreshToken: resp.refresh_token, expiresAtEpochMs }
  persistState(state)
}

function clearTokens() {
  state = { accessToken: null, refreshToken: null, expiresAtEpochMs: null }
  persistState(state)
}

export async function login(username: string, password: string): Promise<void> {
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })

  const payload = await expectJson<LoginResponse>(response, 'Login')
  setTokensFromLoginResponse(payload)
}

export async function register(body: {
  username: string
  email: string
  password: string
  firstName?: string
  lastName?: string
}): Promise<void> {
  const response = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  await expectOk(response, 'Register')
}

async function refreshAccessToken(): Promise<boolean> {
  if (!state.refreshToken) return false
  const response = await fetch('/api/auth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: state.refreshToken }),
  })

  if (!response.ok) {
    const txt = await readTextSafe(response)
    if (response.status === 401 || response.status === 400) {
      clearTokens()
      return false
    }
    throw new HttpError(`Refresh failed (${response.status})`, response.status, txt)
  }

  const payload = (await response.json()) as LoginResponse
  setTokensFromLoginResponse(payload)
  return true
}

export async function logout(): Promise<void> {
  try {
    if (state.refreshToken) {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: state.refreshToken }),
      })
      await expectOk(response, 'Logout')
    }
  } finally {
    clearTokens()
  }
}

function isExpiringSoon(expiresAtEpochMs: number | null): boolean {
  if (!expiresAtEpochMs) return false
  return expiresAtEpochMs - Date.now() < 30_000
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const snapshot = getAuthSnapshot()
  if (!snapshot.accessToken) return fetch(input, init)

  if (isExpiringSoon(snapshot.expiresAtEpochMs)) {
    await refreshAccessToken()
  }

  if (!state.accessToken) return fetch(input, init)

  const withAuth = withBearer(init, state.accessToken)
  let response = await fetch(input, withAuth)

  if (response.status !== 401) return response
  const refreshed = await refreshAccessToken()
  if (!refreshed || !state.accessToken) return response

  response = await fetch(input, withBearer(init, state.accessToken))
  return response
}

function withBearer(init: RequestInit, accessToken: string): RequestInit {
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${accessToken}`)
  return { ...init, headers }
}

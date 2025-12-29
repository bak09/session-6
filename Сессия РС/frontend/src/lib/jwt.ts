export type JwtPayload = Record<string, unknown> & {
  sub?: string
  preferred_username?: string
  email?: string
  realm_access?: { roles?: string[] }
}

function base64UrlToBase64(value: string): string {
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/')
  const padding = '='.repeat((4 - (normalized.length % 4)) % 4)
  return normalized + padding
}

export function decodeJwtPayload(token: string): JwtPayload | null {
  const parts = token.split('.')
  if (parts.length < 2) return null
  try {
    const json = atob(base64UrlToBase64(parts[1]))
    const parsed = JSON.parse(json)
    return typeof parsed === 'object' && parsed ? (parsed as JwtPayload) : null
  } catch {
    return null
  }
}


/** Read the session identity for client-side state. The server verifies the token. */
export function tokenSubject(token: string | null): string | null {
  try {
    const payload = token?.split('.')[1]
    if (!payload) return null
    const decoded: unknown = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    return typeof decoded === 'object' &&
      decoded !== null &&
      'sub' in decoded &&
      typeof decoded.sub === 'string' &&
      decoded.sub
      ? decoded.sub
      : null
  } catch {
    return null
  }
}

/** Only used to schedule renewal. Authentication remains the server's responsibility. */
export function tokenExpiresAt(token: string | null): number | null {
  try {
    const payload = token?.split('.')[1]
    if (!payload) return null
    const decoded: unknown = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      !('exp' in decoded) ||
      typeof decoded.exp !== 'number' ||
      !Number.isFinite(decoded.exp)
    )
      return null
    return decoded.exp * 1000
  } catch {
    return null
  }
}

export type RenterAuthMethod = 'google' | 'passkey' | 'magic-link' | 'password'

export interface SavedCustomerAddress {
  street: string
  unit?: string
  city: string
  zip: string
  verified?: boolean
}

export interface RenterSession {
  name: string
  email: string
  phone?: string
  orderRef: string
  authMethod: RenterAuthMethod
  signedInAt: string
  savedAddress?: SavedCustomerAddress
}

const AUTH_SESSION_KEY = 'arkbins-renter-session-v2'
export const AUTH_CHANGE_EVENT = 'arkbins-auth-change'

function emitAuthChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(AUTH_CHANGE_EVENT))
  }
}

export function loadRenterSession(): RenterSession | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(AUTH_SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<RenterSession>
    if (!parsed.email || !parsed.orderRef) return null
    return {
      name: parsed.name || 'ArkBins Customer',
      email: parsed.email,
      phone: parsed.phone,
      orderRef: parsed.orderRef,
      authMethod: parsed.authMethod || 'passkey',
      signedInAt: parsed.signedInAt || new Date().toISOString(),
      savedAddress: parsed.savedAddress,
    }
  } catch {
    return null
  }
}

export function saveRenterSession(session: RenterSession): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session))
    emitAuthChange()
  } catch {
    // Ignore storage errors
  }
}

export function clearRenterSession(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(AUTH_SESSION_KEY)
    emitAuthChange()
  } catch {
    // Ignore storage errors
  }
}

export function deriveNameFromEmail(email: string): string {
  const local = email.split('@')[0] || ''
  const cleaned = local
    .replace(/[._-]+/g, ' ')
    .replace(/[^a-zA-Z ]/g, '')
    .trim()
  if (!cleaned) return 'ArkBins Customer'
  return cleaned
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ')
}

import { createServerFn } from '@tanstack/react-start'

/**
 * Radar address search and geocoding. Runs only on the server, so the
 * RADAR_SECRET_KEY never reaches the browser. Results are limited to Arkansas.
 */

export interface RadarAddressSuggestion {
  id: string
  formatted: string
  street: string
  city: string
  state: 'AR'
  zip: string
  county?: string
  lat?: number
  lng?: number
  confidence?: string
}

export interface RadarVerifyResult {
  verified: boolean
  reason?: 'not-arkansas' | 'low-confidence' | 'not-found' | 'not-configured' | 'radar-error'
  address?: RadarAddressSuggestion
}

type RadarAddress = {
  formattedAddress?: string
  addressLabel?: string
  number?: string
  street?: string
  city?: string
  locality?: string
  state?: string
  stateCode?: string
  postalCode?: string
  county?: string
  latitude?: number
  longitude?: number
  confidence?: string
}

function getSecretKey(): string | null {
  const key = process.env.RADAR_SECRET_KEY
  return key && key.trim() ? key.trim() : null
}

function normalize(addr: RadarAddress, index: number): RadarAddressSuggestion | null {
  const state = addr.stateCode ?? addr.state
  if (state !== 'AR') return null
  const street = [addr.number, addr.street].filter(Boolean).join(' ') || addr.street || ''
  return {
    id: `radar-${index}-${addr.latitude ?? 'x'}-${addr.longitude ?? 'x'}`,
    formatted: addr.formattedAddress ?? addr.addressLabel ?? [street, addr.city].filter(Boolean).join(', '),
    street,
    city: addr.city ?? addr.locality ?? '',
    state: 'AR',
    zip: addr.postalCode ?? '',
    county: addr.county,
    lat: typeof addr.latitude === 'number' ? addr.latitude : undefined,
    lng: typeof addr.longitude === 'number' ? addr.longitude : undefined,
    confidence: addr.confidence,
  }
}

export const searchArkansasAddressesFn = createServerFn({ method: 'GET' })
  .validator((input: { query: string }) => ({ query: String(input.query ?? '').trim().slice(0, 200) }))
  .handler(async ({ data }): Promise<{ results: RadarAddressSuggestion[]; configured: boolean }> => {
    const key = getSecretKey()
    if (!key || data.query.length < 3) return { results: [], configured: Boolean(key) }

    const url = `https://api.radar.io/v1/search/autocomplete?query=${encodeURIComponent(data.query)}&limit=8&country=US`
    const response = await fetch(url, { headers: { Authorization: key } })
    if (!response.ok) return { results: [], configured: true }

    const payload = (await response.json()) as { addresses?: RadarAddress[] }
    const results = (payload.addresses ?? [])
      .map((addr, i) => normalize(addr, i))
      .filter((x): x is RadarAddressSuggestion => x !== null)
    return { results, configured: true }
  })

export const verifyArkansasAddressFn = createServerFn({ method: 'GET' })
  .validator((input: { street: string; city: string; zip: string }) => ({
    street: String(input.street ?? '').trim().slice(0, 120),
    city: String(input.city ?? '').trim().slice(0, 80),
    zip: String(input.zip ?? '').trim().slice(0, 10),
  }))
  .handler(async ({ data }): Promise<RadarVerifyResult> => {
    const key = getSecretKey()
    if (!key) return { verified: false, reason: 'not-configured' }

    const query = [data.street, data.city, data.zip ? `AR ${data.zip}` : 'AR'].filter(Boolean).join(', ')
    const url = `https://api.radar.io/v1/geocode/forward?query=${encodeURIComponent(query)}&limit=1&country=US`
    const response = await fetch(url, { headers: { Authorization: key } })
    if (!response.ok) return { verified: false, reason: 'radar-error' }

    const payload = (await response.json()) as { addresses?: RadarAddress[] }
    const first = payload.addresses?.[0]
    if (!first) return { verified: false, reason: 'not-found' }

    const address = normalize(first, 0)
    if (!address) return { verified: false, reason: 'not-arkansas' }
    if (address.confidence === 'fallback' || address.lat === undefined || address.lng === undefined) {
      return { verified: false, reason: 'low-confidence', address }
    }
    return { verified: true, address }
  })

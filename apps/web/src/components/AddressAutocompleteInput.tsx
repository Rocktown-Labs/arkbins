import { useEffect, useRef, useState } from 'react'
import { useDebouncedValue } from '@tanstack/react-pacer'
import {
  searchArkansasAddressesFn,
  verifyArkansasAddressFn,
  type RadarAddressSuggestion,
} from '../lib/radar'
import { POPULAR_ARKANSAS_CITIES } from '../lib/service-area'
import {
  isValidArkansasZip,
  sanitizeAddress,
  sanitizeCity,
  sanitizeUnit,
  sanitizeZip,
} from '../lib/booking-validation'

const SEARCH_WAIT_MS = 300
const MIN_QUERY_LENGTH = 3

interface AddressAutocompleteInputProps {
  prefix: 'delivery' | 'pickup'
  streetLabel: string
  streetPlaceholder: string
  street: string
  unit: string
  city: string
  zip: string
  verified: boolean
  streetError?: string
  cityError?: string
  zipError?: string
  onChange: (patch: {
    street?: string
    unit?: string
    city?: string
    zip?: string
    verified?: boolean
  }) => void
}

export function AddressAutocompleteInput({
  prefix,
  streetLabel,
  streetPlaceholder,
  street,
  unit,
  city,
  zip,
  verified,
  streetError,
  cityError,
  zipError,
  onChange,
}: AddressAutocompleteInputProps) {
  const [open, setOpen] = useState(false)
  const [selectedCounty, setSelectedCounty] = useState<string | null>(null)
  const [multiUnitHint, setMultiUnitHint] = useState(false)
  const [suggestions, setSuggestions] = useState<RadarAddressSuggestion[]>([])
  const [searching, setSearching] = useState(false)
  const [checking, setChecking] = useState(false)
  const [radarNotice, setRadarNotice] = useState<string | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  // Debounce keystrokes so Radar is queried once the typing pauses.
  const [debouncedStreet] = useDebouncedValue(street, { wait: SEARCH_WAIT_MS })

  useEffect(() => {
    const query = debouncedStreet.trim()
    if (!open || query.length < MIN_QUERY_LENGTH || verified) {
      setSuggestions([])
      setSearching(false)
      return
    }
    let cancelled = false
    setSearching(true)
    searchArkansasAddressesFn({ data: { query } })
      .then((res) => {
        if (cancelled) return
        setSuggestions(res.results)
        if (!res.configured) setRadarNotice('Address search is not configured yet. Enter your address and confirm it.')
      })
      .catch(() => {
        if (!cancelled) setSuggestions([])
      })
      .finally(() => {
        if (!cancelled) setSearching(false)
      })
    return () => {
      cancelled = true
    }
  }, [debouncedStreet, open, verified])

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [])

  async function verifyAndApply(input: { street: string; city: string; zip: string }, countyFallback: string | null) {
    setChecking(true)
    setRadarNotice(null)
    try {
      const result = await verifyArkansasAddressFn({ data: input })
      if (result.verified && result.address) {
        onChange({
          street: result.address.street || input.street,
          city: result.address.city || input.city,
          zip: result.address.zip || input.zip,
          verified: true,
        })
        setSelectedCounty(result.address.county ?? countyFallback)
        return true
      }
      if (result.reason === 'not-configured') {
        setRadarNotice('Address check is not configured yet, so this address was not confirmed by Radar.')
        return false
      }
      const messages: Record<string, string> = {
        'not-arkansas': 'That address is outside Arkansas. We only deliver in Arkansas.',
        'low-confidence': 'We could not confirm this exact address. Check the street number and ZIP.',
        'not-found': 'We could not find that address. Check the spelling and ZIP.',
        'radar-error': 'Address check failed. Please try again.',
      }
      setRadarNotice(messages[result.reason ?? 'radar-error'] ?? 'Address check failed.')
      return false
    } catch {
      setRadarNotice('Address check failed. Please try again.')
      return false
    } finally {
      setChecking(false)
    }
  }

  function handleSelectSuggestion(item: RadarAddressSuggestion) {
    setOpen(false)
    setSuggestions([])
    setMultiUnitHint(false)
    void verifyAndApply({ street: item.street, city: item.city, zip: item.zip }, item.county ?? null)
  }

  async function handleManualVerify() {
    const cleanStreet = sanitizeAddress(street)
    const cleanCity = sanitizeCity(city)
    const cleanZip = sanitizeZip(zip)
    if (cleanStreet.length >= 5 && cleanCity.length >= 2 && isValidArkansasZip(cleanZip)) {
      await verifyAndApply({ street: cleanStreet, city: cleanCity, zip: cleanZip }, null)
    }
  }

  const canManualVerify =
    !verified &&
    street.trim().length >= 5 &&
    /\d+/.test(street) &&
    /[A-Za-z]{2,}/.test(street) &&
    city.trim().length >= 2 &&
    isValidArkansasZip(zip)

  return (
    <div className="address-autocomplete-block" ref={wrapRef}>
      <div className="address-street-unit-grid">
        <div className="field-group address-search-wrap">
          <label htmlFor={`${prefix}-street`}>
            {streetLabel} <span className="req-star" aria-hidden="true">*</span>
          </label>
          <div className="address-input-shell">
            <input
              id={`${prefix}-street`}
              type="text"
              autoComplete="off"
              placeholder={streetPlaceholder}
              aria-invalid={Boolean(streetError)}
              aria-expanded={open}
              aria-autocomplete="list"
              value={street}
              onFocus={() => setOpen(true)}
              onChange={(e) => {
                onChange({ street: e.target.value, verified: false })
                setSelectedCounty(null)
                setMultiUnitHint(false)
                setOpen(true)
              }}
              onBlur={() => {
                onChange({ street: sanitizeAddress(street) })
              }}
            />
            {verified && (
              <span className="address-verified-pill" title="Address verified in Arkansas">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                Verified AR
              </span>
            )}
          </div>

          {open && searching && (
            <div className="address-dropdown-foot">
              <span>Searching Arkansas addresses…</span>
            </div>
          )}

          {open && !searching && suggestions.length > 0 && (
            <div className="address-dropdown" role="listbox" aria-label="Verified Arkansas addresses">
              {suggestions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  className="address-option"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    handleSelectSuggestion(item)
                  }}
                >
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                    <path d="M12 21s7-5.7 7-11a7 7 0 1 0-14 0c0 5.3 7 11 7 11Z" />
                    <circle cx="12" cy="10" r="2.5" />
                  </svg>
                  <span className="address-option-text">
                    <strong>{item.street}</strong>
                    <span>
                      {item.city}, {item.state} {item.zip}{item.county ? ` · ${item.county}` : ''}
                    </span>
                  </span>
                </button>
              ))}
              <div className="address-dropdown-foot">
                <span>Radar Address Autocomplete · Arkansas statewide</span>
              </div>
            </div>
          )}

          {streetError && <p className="field-error">{streetError}</p>}
          {radarNotice && !streetError && <p className="field-error">{radarNotice}</p>}
        </div>

        <div className="field-group">
          <label htmlFor={`${prefix}-unit`}>
            Apt / Suite / Unit <span className="muted-inline">(optional)</span>
          </label>
          <input
            id={`${prefix}-unit`}
            type="text"
            placeholder="Apt 4B, Unit 204..."
            value={unit}
            onChange={(e) => onChange({ unit: e.target.value })}
            onBlur={() => onChange({ unit: sanitizeUnit(unit) })}
          />
        </div>
      </div>

      {multiUnitHint && !unit.trim() && (
        <p className="address-unit-tip">
          Multi-unit or apartment building detected. Add your Apt / Unit number above so our driver navigates straight to your door.
        </p>
      )}

      <div className="field-grid-2" style={{ marginTop: 12 }}>
        <div className="field-group">
          <label htmlFor={`${prefix}-city`}>
            Arkansas city <span className="req-star" aria-hidden="true">*</span>
          </label>
          <input
            id={`${prefix}-city`}
            type="text"
            list={`ar-cities-${prefix}`}
            placeholder="Little Rock, Fayetteville, Conway..."
            aria-invalid={Boolean(cityError)}
            value={city}
            onChange={(e) => onChange({ city: e.target.value, verified: false })}
            onBlur={() => onChange({ city: sanitizeCity(city) })}
          />
          <datalist id={`ar-cities-${prefix}`}>
            {POPULAR_ARKANSAS_CITIES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          {cityError && <p className="field-error">{cityError}</p>}
        </div>

        <div className="field-group">
          <label htmlFor={`${prefix}-zip`}>
            Arkansas ZIP <span className="req-star" aria-hidden="true">*</span>
          </label>
          <input
            id={`${prefix}-zip`}
            type="text"
            inputMode="numeric"
            maxLength={5}
            placeholder="72201"
            aria-invalid={Boolean(zipError)}
            value={zip}
            onChange={(e) => onChange({ zip: sanitizeZip(e.target.value), verified: false })}
          />
          {zipError && <p className="field-error">{zipError}</p>}
        </div>
      </div>

      {verified && (
        <div className="address-verified-bar">
          <span>
            ✓ Geocode verified: <strong>{street}{unit.trim() ? `, ${unit.trim()}` : ''}, {city}, AR {zip}</strong>
            {selectedCounty ? ` (${selectedCounty})` : ''}
          </span>
        </div>
      )}

      {checking && <p className="address-unit-tip">Checking address with Radar…</p>}

      {canManualVerify && (
        <div className="address-manual-verify-row">
          <span>Custom Arkansas address entered.</span>
          <button
            type="button"
            className="login-mode-link"
            onClick={() => void handleManualVerify()}
            disabled={checking}
          >
            Confirm &amp; verify address
          </button>
        </div>
      )}
    </div>
  )
}

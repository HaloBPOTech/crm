// Customer-entered address lines are stored as the account's own data.
// Autocomplete suggestions and place ids are not stored.
// Coordinates come from the US Census geocoder, which can be kept and shown
// to the organization. Google coordinates are never requested or saved.

export type GeocodingStatus = "pending" | "resolved" | "failed" | "unresolved"

export type StructuredAddress = {
  addressLine1: string
  addressLine2: string
  city: string
  state: string
  postalCode: string
  countryCode: string
}

export type StoredAddress = StructuredAddress & {
  id: string
  fieldKey: string
  latitude: number | null
  longitude: number | null
  provider: string | null
  precision: string | null
  status: GeocodingStatus
  geocodedAt: string | null
  generation: number
}

export type AddressWritePlan = {
  changed: boolean
  geocode: boolean
  generation: number
  status: GeocodingStatus
  clearCoordinates: boolean
}

export type GeocodeUpdate = {
  status: GeocodingStatus
  latitude: number | null
  longitude: number | null
  provider: string | null
  precision: string | null
}

export function emptyAddress(): StructuredAddress {
  return {
    addressLine1: "",
    addressLine2: "",
    city: "",
    state: "",
    postalCode: "",
    countryCode: "US",
  }
}

export function normalizeAddress(address: StructuredAddress): StructuredAddress {
  const country = address.countryCode.trim().toUpperCase()
  return {
    addressLine1: address.addressLine1.trim(),
    addressLine2: address.addressLine2.trim(),
    city: address.city.trim(),
    state: address.state.trim(),
    postalCode: address.postalCode.trim(),
    countryCode: /^[A-Z]{2}$/.test(country) ? country : "US",
  }
}

export function formatAddress(address: StructuredAddress) {
  const cityLine = [address.city.trim(), address.state.trim()].filter(Boolean).join(", ")
  const locality = [cityLine, address.postalCode.trim()].filter(Boolean).join(" ")
  return [address.addressLine1, address.addressLine2, locality]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ")
}

export function addressFilled(address: StructuredAddress | undefined) {
  if (!address) return false
  const normalized = normalizeAddress(address)
  return Boolean(normalized.addressLine1 && normalized.state && (normalized.city || normalized.postalCode))
}

export function isApproximatePrecision(precision: string | null | undefined) {
  return precision !== "rooftop" && precision !== "address-point"
}

function samePhysical(left: StructuredAddress, right: StructuredAddress) {
  return (
    left.addressLine1.toLowerCase() === right.addressLine1.toLowerCase() &&
    left.city.toLowerCase() === right.city.toLowerCase() &&
    left.state.toLowerCase() === right.state.toLowerCase() &&
    left.postalCode.toLowerCase() === right.postalCode.toLowerCase() &&
    left.countryCode === right.countryCode
  )
}

function sameLine2(left: StructuredAddress, right: StructuredAddress) {
  return left.addressLine2.toLowerCase() === right.addressLine2.toLowerCase()
}

export function canGeocode(address: StructuredAddress) {
  const normalized = normalizeAddress(address)
  if (normalized.countryCode !== "US") return false
  if (!normalized.addressLine1) return false
  return Boolean((normalized.city && normalized.state) || normalized.postalCode)
}

export function planAddressWrite(
  existing: Pick<StoredAddress, "generation" | "status"> | null,
  previous: StructuredAddress | null,
  next: StructuredAddress,
): AddressWritePlan {
  const normalized = normalizeAddress(next)
  if (!previous) {
    const hasText = Boolean(
      normalized.addressLine1 ||
        normalized.addressLine2 ||
        normalized.city ||
        normalized.state ||
        normalized.postalCode,
    )
    const geocode = canGeocode(normalized)
    return {
      changed: hasText,
      geocode,
      generation: geocode ? 1 : 0,
      status: geocode ? "pending" : "unresolved",
      clearCoordinates: true,
    }
  }
  const before = normalizeAddress(previous)
  if (samePhysical(before, normalized) && sameLine2(before, normalized)) {
    return {
      changed: false,
      geocode: false,
      generation: existing?.generation ?? 0,
      status: existing?.status ?? "unresolved",
      clearCoordinates: false,
    }
  }
  if (samePhysical(before, normalized)) {
    return {
      changed: true,
      geocode: false,
      generation: existing?.generation ?? 0,
      status: existing?.status ?? "unresolved",
      clearCoordinates: false,
    }
  }
  const geocode = canGeocode(normalized)
  return {
    changed: true,
    geocode,
    generation: (existing?.generation ?? 0) + 1,
    status: geocode ? "pending" : "unresolved",
    clearCoordinates: true,
  }
}

export function geocodeUpdate(
  expectedGeneration: number,
  currentGeneration: number,
  result: { latitude: number; longitude: number; precision: string } | null,
): GeocodeUpdate | null {
  if (expectedGeneration !== currentGeneration) return null
  if (!result) {
    return {
      status: "failed",
      latitude: null,
      longitude: null,
      provider: null,
      precision: null,
    }
  }
  return {
    status: "resolved",
    latitude: result.latitude,
    longitude: result.longitude,
    provider: "census",
    precision: result.precision,
  }
}

export type AddressSuggestion = {
  id: string
  label: string
}

type PlaceComponent = {
  longText?: string
  shortText?: string
  types?: string[]
}

export function parsePlaceSuggestions(body: unknown): AddressSuggestion[] {
  if (!body || typeof body !== "object") return []
  const suggestions = (body as { suggestions?: unknown }).suggestions
  if (!Array.isArray(suggestions)) return []
  return suggestions.flatMap((item) => {
    if (!item || typeof item !== "object") return []
    const prediction = (item as { placePrediction?: unknown }).placePrediction
    if (!prediction || typeof prediction !== "object") return []
    const row = prediction as { placeId?: unknown; text?: { text?: unknown } }
    const id = typeof row.placeId === "string" ? row.placeId : ""
    const label = typeof row.text?.text === "string" ? row.text.text : ""
    if (!id || !label) return []
    return [{ id, label }]
  })
}

export function parsePlaceAddress(body: unknown): {
  addressLine1: string
  addressLine2: string
  city: string
  state: string
  postalCode: string
  countryCode: string
} | null {
  if (!body || typeof body !== "object") return null
  const components = (body as { addressComponents?: unknown }).addressComponents
  if (!Array.isArray(components)) return null
  const parts = components.filter((item): item is PlaceComponent => Boolean(item) && typeof item === "object")
  const text = (type: string, short = false) => {
    const match = parts.find((part) => part.types?.includes(type))
    const value = short ? match?.shortText : match?.longText
    return typeof value === "string" ? value.trim() : ""
  }
  const street = [text("street_number"), text("route")].filter(Boolean).join(" ")
  const city = text("locality") || text("postal_town") || text("sublocality")
  const state = text("administrative_area_level_1", true)
  const postalCode = text("postal_code")
  const countryCode = text("country", true).toUpperCase()
  if (!street && !city && !postalCode) return null
  return {
    addressLine1: street,
    addressLine2: text("subpremise"),
    city,
    state,
    postalCode,
    countryCode: /^[A-Z]{2}$/.test(countryCode) ? countryCode : "US",
  }
}

export function parseCensusMatch(body: unknown): {
  latitude: number
  longitude: number
  precision: string
} | null {
  if (!body || typeof body !== "object") return null
  const result = (body as { result?: { addressMatches?: unknown } }).result
  const matches = result?.addressMatches
  if (!Array.isArray(matches) || matches.length === 0) return null
  const first = matches[0]
  if (!first || typeof first !== "object") return null
  const coordinates = (first as { coordinates?: { x?: unknown; y?: unknown } }).coordinates
  const longitude = coordinates?.x
  const latitude = coordinates?.y
  if (typeof latitude !== "number" || typeof longitude !== "number") return null
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null
  return { latitude, longitude, precision: "interpolated" }
}

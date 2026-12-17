import { parsePlaceAddress, parsePlaceSuggestions, type AddressSuggestion } from "@/lib/addresses/parse"

const PLACES = "https://places.googleapis.com/v1"
const hits = new Map<string, number[]>()

export function allowAddressSearch(userId: string, now = Date.now()) {
  const recent = (hits.get(userId) ?? []).filter((time) => now - time < 60_000)
  if (recent.length >= 30) {
    hits.set(userId, recent)
    return false
  }
  recent.push(now)
  hits.set(userId, recent)
  return true
}

function placesKey() {
  return process.env.GOOGLE_PLACES_API_KEY?.trim() || ""
}

export async function searchPlaces(query: string, sessionToken: string): Promise<AddressSuggestion[]> {
  const key = placesKey()
  if (!key) return []
  const response = await fetch(`${PLACES}/places:autocomplete`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text",
    },
    body: JSON.stringify({
      input: query,
      sessionToken,
      includedRegionCodes: ["us"],
      languageCode: "en",
    }),
  })
  if (!response.ok) return []
  return parsePlaceSuggestions(await response.json())
}

export async function resolvePlace(placeId: string, sessionToken: string) {
  const key = placesKey()
  if (!key || !/^[A-Za-z0-9_-]+$/.test(placeId)) return null
  const response = await fetch(`${PLACES}/places/${placeId}?sessionToken=${encodeURIComponent(sessionToken)}`, {
    headers: {
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": "addressComponents",
    },
  })
  if (!response.ok) return null
  return parsePlaceAddress(await response.json())
}

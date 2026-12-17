"use server"

import { getProfile } from "@/lib/auth"
import { allowAddressSearch, resolvePlace, searchPlaces } from "@/lib/addresses/places"

export async function searchAddresses(query: string, sessionToken: string) {
  const profile = await getProfile()
  if (!profile) return { ok: false as const, error: "Sign in first." }
  const trimmed = query.trim()
  if (trimmed.length < 3) return { ok: true as const, suggestions: [] }
  if (!/^[0-9a-f-]{36}$/i.test(sessionToken)) {
    return { ok: false as const, error: "Address search needs a new session." }
  }
  if (!process.env.GOOGLE_PLACES_API_KEY) {
    return { ok: false as const, error: "Address search is not set up." }
  }
  if (!allowAddressSearch(profile.id)) {
    return { ok: false as const, error: "Too many address searches. Enter it manually." }
  }
  try {
    const suggestions = await searchPlaces(trimmed.slice(0, 120), sessionToken)
    return { ok: true as const, suggestions }
  } catch {
    return { ok: false as const, error: "Address search is unavailable." }
  }
}

export async function resolveAddress(placeId: string, sessionToken: string) {
  const profile = await getProfile()
  if (!profile) return { ok: false as const, error: "Sign in first." }
  if (!/^[0-9a-f-]{36}$/i.test(sessionToken)) {
    return { ok: false as const, error: "Address search needs a new session." }
  }
  if (!process.env.GOOGLE_PLACES_API_KEY) {
    return { ok: false as const, error: "Address search is not set up." }
  }
  try {
    const address = await resolvePlace(placeId, sessionToken)
    if (!address) return { ok: false as const, error: "That address could not be filled in." }
    return { ok: true as const, address }
  } catch {
    return { ok: false as const, error: "Address search is unavailable." }
  }
}

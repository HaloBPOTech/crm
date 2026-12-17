import { geocodeCensus } from "@/lib/addresses/census"
import {
  formatAddress,
  geocodeUpdate,
  normalizeAddress,
  planAddressWrite,
  type GeocodingStatus,
  type StoredAddress,
  type StructuredAddress,
} from "@/lib/addresses/model"
import type { createClient } from "@/lib/supabase/server"

type Client = Awaited<ReturnType<typeof createClient>>

type AddressRow = {
  id: string
  field_key: string
  address_line_1: string
  address_line_2: string
  city: string
  state: string
  postal_code: string
  country_code: string
  latitude: number | null
  longitude: number | null
  geocoding_provider: string | null
  geocoding_precision: string | null
  geocoding_status: string
  geocoded_at: string | null
  address_generation: number
}

function asStatus(value: string): GeocodingStatus {
  if (value === "pending" || value === "resolved" || value === "failed") return value
  return "unresolved"
}

export function storedAddress(row: AddressRow): StoredAddress {
  return {
    id: row.id,
    fieldKey: row.field_key,
    addressLine1: row.address_line_1,
    addressLine2: row.address_line_2,
    city: row.city,
    state: row.state,
    postalCode: row.postal_code,
    countryCode: row.country_code,
    latitude: row.latitude,
    longitude: row.longitude,
    provider: row.geocoding_provider,
    precision: row.geocoding_precision,
    status: asStatus(row.geocoding_status),
    geocodedAt: row.geocoded_at,
    generation: row.address_generation,
  }
}

export function addressRecord(addresses: StoredAddress[]) {
  return Object.fromEntries(addresses.map((address) => [address.fieldKey, address]))
}

const ADDRESS_COLUMNS =
  "id, field_key, address_line_1, address_line_2, city, state, postal_code, country_code, latitude, longitude, geocoding_provider, geocoding_precision, geocoding_status, geocoded_at, address_generation"

export async function loadAccountAddresses(supabase: Client, accountId: string) {
  const { data } = await supabase
    .from("account_addresses")
    .select(ADDRESS_COLUMNS)
    .eq("account_id", accountId)
  return (data ?? []).map((row) => storedAddress(row))
}

export async function loadDraftAddresses(supabase: Client, draftId: string) {
  const { data } = await supabase
    .from("account_addresses")
    .select(ADDRESS_COLUMNS)
    .eq("draft_id", draftId)
  return (data ?? []).map((row) => storedAddress(row))
}

export async function saveOwnerAddresses(
  supabase: Client,
  input: {
    organizationId: string
    verticalId: string
    accountId?: string
    draftId?: string
    addresses: Record<string, StructuredAddress>
  },
) {
  const { data: fields } = await supabase
    .from("form_fields")
    .select("key, field_type")
    .eq("vertical_id", input.verticalId)
  const allowed = new Set(
    (fields ?? []).filter((field) => field.field_type === "address").map((field) => field.key),
  )
  const existing = input.accountId
    ? await loadAccountAddresses(supabase, input.accountId)
    : input.draftId
      ? await loadDraftAddresses(supabase, input.draftId)
      : []
  const byKey = new Map(existing.map((address) => [address.fieldKey, address]))

  for (const [key, value] of Object.entries(input.addresses)) {
    if (!allowed.has(key)) continue
    const next = normalizeAddress(value)
    const current = byKey.get(key) ?? null
    const blank = !next.addressLine1 && !next.addressLine2 && !next.city && !next.state && !next.postalCode
    if (blank) {
      if (current) {
        await supabase.from("account_addresses").delete().eq("id", current.id)
        byKey.delete(key)
      }
      continue
    }
    const plan = planAddressWrite(current, current, next)
    if (!plan.changed) continue
    const now = new Date().toISOString()
    const payload = {
      organization_id: input.organizationId,
      account_id: input.accountId ?? null,
      draft_id: input.draftId ?? null,
      field_key: key,
      address_line_1: next.addressLine1,
      address_line_2: next.addressLine2,
      city: next.city,
      state: next.state,
      postal_code: next.postalCode,
      country_code: next.countryCode,
      latitude: plan.clearCoordinates ? null : current?.latitude ?? null,
      longitude: plan.clearCoordinates ? null : current?.longitude ?? null,
      geocoding_provider: plan.clearCoordinates ? null : current?.provider ?? null,
      geocoding_precision: plan.clearCoordinates ? null : current?.precision ?? null,
      geocoding_status: plan.status,
      geocoded_at: plan.clearCoordinates ? null : current?.geocodedAt ?? null,
      address_generation: plan.generation,
      updated_at: now,
    }
    const saved = current
      ? await supabase.from("account_addresses").update(payload).eq("id", current.id).select(ADDRESS_COLUMNS).single()
      : await supabase.from("account_addresses").insert(payload).select(ADDRESS_COLUMNS).single()
    if (saved.error || !saved.data) continue
    let row = storedAddress(saved.data)
    if (plan.geocode) {
      let match: { latitude: number; longitude: number; precision: string } | null = null
      try {
        match = await geocodeCensus(next)
      } catch {
        match = null
      }
      const { data: fresh } = await supabase
        .from("account_addresses")
        .select("address_generation")
        .eq("id", row.id)
        .maybeSingle()
      const update = geocodeUpdate(plan.generation, fresh?.address_generation ?? -1, match)
      if (update) {
        const written = await supabase
          .from("account_addresses")
          .update({
            geocoding_status: update.status,
            latitude: update.latitude,
            longitude: update.longitude,
            geocoding_provider: update.provider,
            geocoding_precision: update.precision,
            geocoded_at: update.status === "resolved" ? new Date().toISOString() : null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", row.id)
          .eq("address_generation", plan.generation)
          .select(ADDRESS_COLUMNS)
          .maybeSingle()
        if (written.data) row = storedAddress(written.data)
      }
    }
    byKey.set(key, row)
  }

  return [...byKey.values()]
}

export function addressesToIntake(addresses: StoredAddress[]) {
  const intake: Record<string, string> = {}
  for (const address of addresses) {
    const line = formatAddress(address)
    if (line) intake[address.fieldKey] = line
  }
  return intake
}

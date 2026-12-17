"use server"

import { randomBytes } from "crypto"
import { revalidatePath } from "next/cache"
import { getProfile, isManager } from "@/lib/auth"
import { explainError } from "@/lib/crm"
import { hashApiSecret, newApiSecret } from "@/lib/api/secret"
import { normalizeApiScopes } from "@/lib/api/scopes"
import { createClient } from "@/lib/supabase/server"

async function requireManager() {
  const profile = await getProfile()
  if (!profile || !isManager(profile.role)) {
    return { profile: null, error: "You cannot change API access." }
  }
  return { profile, error: null }
}

function revalidate(verticalId: string) {
  revalidatePath("/configuration")
  revalidatePath(`/admin/verticals/${verticalId}`)
}

export async function ensureVerticalIdentifiers(verticalId: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }

  const supabase = await createClient()
  const [{ data: vertical }, { data: members }, { data: profiles }, { data: existing }] =
    await Promise.all([
      supabase.from("verticals").select("organization_id").eq("id", verticalId).maybeSingle(),
      supabase.from("vertical_members").select("profile_id").eq("vertical_id", verticalId),
      supabase.from("profiles").select("id, role"),
      supabase
        .from("profile_identifiers")
        .select("profile_id")
        .eq("vertical_id", verticalId)
        .eq("kind", "internal"),
    ])

  if (!vertical || vertical.organization_id !== profile.organization_id) {
    return { ok: false as const, error: "That vertical is not in this company." }
  }

  const memberIds = new Set((members ?? []).map((row) => row.profile_id))
  const have = new Set((existing ?? []).map((row) => row.profile_id))
  const missing = (profiles ?? []).filter(
    (person) =>
      !have.has(person.id) &&
      (memberIds.has(person.id) || person.role === "admin" || person.role === "super_admin"),
  )

  for (const person of missing) {
    const value = `id_${randomBytes(10).toString("hex")}`
    const { error: insertError } = await supabase.from("profile_identifiers").insert({
      organization_id: profile.organization_id,
      vertical_id: verticalId,
      profile_id: person.id,
      value,
      kind: "internal",
    })
    if (insertError && !insertError.message.includes("profile_identifiers_one_internal")) {
      return { ok: false as const, error: explainError(insertError.message) }
    }
  }

  return { ok: true as const }
}

export async function addExternalIdentifier(verticalId: string, profileId: string, value: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const trimmed = value.trim().slice(0, 80)
  if (!trimmed) return { ok: false as const, error: "Enter an identifier." }
  if (trimmed.startsWith("ycrm_") || trimmed.startsWith("id_")) {
    return { ok: false as const, error: "That identifier is reserved." }
  }

  const supabase = await createClient()
  const { data: internal } = await supabase
    .from("profile_identifiers")
    .select("id")
    .eq("vertical_id", verticalId)
    .eq("profile_id", profileId)
    .eq("kind", "internal")
    .maybeSingle()
  if (!internal) return { ok: false as const, error: "Choose a person on this vertical." }

  const { error: insertError } = await supabase.from("profile_identifiers").insert({
    organization_id: profile.organization_id,
    vertical_id: verticalId,
    profile_id: profileId,
    value: trimmed,
    kind: "external",
  })
  if (insertError) return { ok: false as const, error: explainError(insertError.message) }
  revalidate(verticalId)
  return { ok: true as const }
}

export async function removeExternalIdentifier(verticalId: string, identifierId: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: deleteError } = await supabase
    .from("profile_identifiers")
    .delete()
    .eq("id", identifierId)
    .eq("vertical_id", verticalId)
    .eq("kind", "external")
  if (deleteError) return { ok: false as const, error: explainError(deleteError.message) }
  revalidate(verticalId)
  return { ok: true as const }
}

export async function regenerateInternalIdentifier(verticalId: string, profileId: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const value = `id_${randomBytes(10).toString("hex")}`
  const { data, error: updateError } = await supabase
    .from("profile_identifiers")
    .update({ value })
    .eq("vertical_id", verticalId)
    .eq("profile_id", profileId)
    .eq("kind", "internal")
    .select("id")
    .maybeSingle()
  if (updateError) return { ok: false as const, error: explainError(updateError.message) }
  if (!data) return { ok: false as const, error: "That person has no internal identifier." }
  revalidate(verticalId)
  return { ok: true as const, data: { value } }
}

export async function createApiKey(
  verticalId: string,
  name: string,
  master: boolean,
  profileIds: string[],
  scopes: string[],
) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const trimmed = name.trim().slice(0, 80)
  if (!trimmed) return { ok: false as const, error: "Name the key." }
  const allowedScopes = normalizeApiScopes(scopes)
  if (!allowedScopes) return { ok: false as const, error: "Choose at least one scope." }
  const people = [...new Set(profileIds)]
  if (!master && people.length === 0) {
    return { ok: false as const, error: "Choose at least one person, or make this a master key." }
  }

  const supabase = await createClient()
  if (!master) {
    const { data: known } = await supabase
      .from("profile_identifiers")
      .select("profile_id")
      .eq("vertical_id", verticalId)
      .eq("kind", "internal")
      .in("profile_id", people)
    const found = new Set((known ?? []).map((row) => row.profile_id))
    if (people.some((id) => !found.has(id))) {
      return { ok: false as const, error: "Choose a person on this vertical." }
    }
  }

  const { secret, prefix } = newApiSecret()
  const { data: key, error: insertError } = await supabase
    .from("api_keys")
    .insert({
      organization_id: profile.organization_id,
      vertical_id: verticalId,
      name: trimmed,
      key_prefix: prefix,
      key_hash: hashApiSecret(secret),
      master,
      actor_mode: "delegated",
      scopes: allowedScopes,
      created_by: profile.id,
    })
    .select("id")
    .single()

  if (insertError || !key) {
    return { ok: false as const, error: explainError(insertError?.message ?? "Could not create the key.") }
  }

  if (!master) {
    const { error: memberError } = await supabase.from("api_key_profiles").insert(
      people.map((profileId) => ({ key_id: key.id, profile_id: profileId })),
    )
    if (memberError) {
      await supabase.from("api_keys").delete().eq("id", key.id)
      return { ok: false as const, error: explainError(memberError.message) }
    }
  }

  revalidate(verticalId)
  return { ok: true as const, data: { secret } }
}

export async function deleteApiKey(verticalId: string, keyId: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: deleteError } = await supabase
    .from("api_keys")
    .delete()
    .eq("id", keyId)
    .eq("vertical_id", verticalId)
  if (deleteError) return { ok: false as const, error: explainError(deleteError.message) }
  revalidate(verticalId)
  return { ok: true as const }
}

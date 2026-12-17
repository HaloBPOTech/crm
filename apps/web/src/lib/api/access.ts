import { timingSafeEqual } from "crypto"
import { apiSecretPrefix, hashApiSecret } from "@/lib/api/secret"
import { canNameOnVertical, normalizeApiScopes, type ApiScope } from "@/lib/api/scopes"
import { createAdminClient } from "@/lib/supabase/admin"

export { apiSecretPrefix, hashApiSecret, newApiSecret } from "@/lib/api/secret"

function sameHash(stored: string, computed: string) {
  const left = Buffer.from(stored)
  const right = Buffer.from(computed)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

export type ResolvedApiAccess = {
  organizationId: string
  verticalId: string
  profileId: string | null
  master: boolean
  scopes: ApiScope[]
}

export async function resolveApiAccess(secret: string, identifier: string | null) {
  const prefix = apiSecretPrefix(secret.trim())
  if (!prefix) return { ok: false as const, error: "Invalid API key." }

  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: "API access is not configured." }

  const { data: key } = await admin
    .from("api_keys")
    .select("id, organization_id, vertical_id, key_hash, master, actor_mode, scopes")
    .eq("key_prefix", prefix)
    .maybeSingle()

  if (!key || !sameHash(key.key_hash, hashApiSecret(secret.trim()))) {
    return { ok: false as const, error: "Invalid API key." }
  }

  if (key.actor_mode === "integration") {
    return {
      ok: false as const,
      error: "This key is an integration key. Those are not available yet.",
    }
  }
  if (key.actor_mode !== "delegated") return { ok: false as const, error: "Invalid API key." }

  const scopes = normalizeApiScopes(key.scopes)
  if (!scopes) return { ok: false as const, error: "This key cannot perform that operation." }

  const named = identifier?.trim() ?? ""
  if (!named) {
    if (key.master) {
      return {
        ok: true as const,
        access: {
          organizationId: key.organization_id,
          verticalId: key.vertical_id,
          profileId: null,
          master: true,
          scopes,
        } satisfies ResolvedApiAccess,
      }
    }

    const { data: allowed } = await admin
      .from("api_key_profiles")
      .select("profile_id")
      .eq("key_id", key.id)

    const people = allowed ?? []
    if (people.length === 1 && people[0]) {
      const blocked = await nameablePerson(admin, key.organization_id, key.vertical_id, people[0].profile_id)
      if (blocked) return { ok: false as const, error: blocked }
      return {
        ok: true as const,
        access: {
          organizationId: key.organization_id,
          verticalId: key.vertical_id,
          profileId: people[0].profile_id,
          master: false,
          scopes,
        } satisfies ResolvedApiAccess,
      }
    }

    return { ok: false as const, error: "Pass an identifier for this key." }
  }

  const { data: row } = await admin
    .from("profile_identifiers")
    .select("profile_id")
    .eq("vertical_id", key.vertical_id)
    .eq("value", named)
    .maybeSingle()

  if (!row) return { ok: false as const, error: "Unknown identifier." }

  const blocked = await nameablePerson(admin, key.organization_id, key.vertical_id, row.profile_id)
  if (blocked) return { ok: false as const, error: blocked }

  if (!key.master) {
    const { data: allowed } = await admin
      .from("api_key_profiles")
      .select("profile_id")
      .eq("key_id", key.id)
      .eq("profile_id", row.profile_id)
      .maybeSingle()
    if (!allowed) return { ok: false as const, error: "This key cannot act as that person." }
  }

  return {
    ok: true as const,
    access: {
      organizationId: key.organization_id,
      verticalId: key.vertical_id,
      profileId: row.profile_id,
      master: key.master,
      scopes,
    } satisfies ResolvedApiAccess,
  }
}

async function nameablePerson(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  organizationId: string,
  verticalId: string,
  profileId: string,
) {
  const { data: person } = await admin
    .from("profiles")
    .select("organization_id, role")
    .eq("id", profileId)
    .maybeSingle()
  if (!person || person.organization_id !== organizationId) return "Unknown identifier."

  const { data: member } = await admin
    .from("vertical_members")
    .select("profile_id")
    .eq("vertical_id", verticalId)
    .eq("profile_id", profileId)
    .maybeSingle()

  if (!canNameOnVertical(person.role, Boolean(member))) {
    return "That person is not on this vertical."
  }
  return null
}

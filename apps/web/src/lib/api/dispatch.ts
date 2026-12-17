import { timingSafeEqual } from "crypto"
import { envelopeResponse } from "@/lib/api/operation"
import { problem, problemResponse, readApiSecret, readIdentifier } from "@/lib/api/http"
import { apiSecretPrefix, hashApiSecret } from "@/lib/api/secret"
import type { Json } from "@/lib/database.types"
import { createAdminClient } from "@/lib/supabase/admin"

function sameHash(stored: string, computed: string) {
  const left = Buffer.from(stored)
  const right = Buffer.from(computed)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

type Admin = NonNullable<ReturnType<typeof createAdminClient>>

export async function findApiKey(secret: string) {
  const trimmed = secret.trim()
  const prefix = apiSecretPrefix(trimmed)
  if (!prefix) return { ok: false as const, reason: "invalid" as const }

  const admin = createAdminClient()
  if (!admin) return { ok: false as const, reason: "config" as const }

  const { data: key } = await admin
    .from("api_keys")
    .select("id, key_hash")
    .eq("key_prefix", prefix)
    .maybeSingle()

  if (!key || !sameHash(key.key_hash, hashApiSecret(trimmed))) {
    return { ok: false as const, reason: "invalid" as const }
  }

  return { ok: true as const, admin, keyId: key.id }
}

export async function requireApiKey(request: Request) {
  const found = await findApiKey(readApiSecret(request) ?? "")
  if (!found.ok) {
    if (found.reason === "config") {
      return {
        ok: false as const,
        response: problemResponse(
          request,
          problem(500, "not-configured", "Not configured", "API access is not configured."),
        ),
      }
    }
    return { ok: false as const, response: invalidKey(request) }
  }

  return {
    ok: true as const,
    admin: found.admin,
    keyId: found.keyId,
    identifier: readIdentifier(request) ?? "",
  }
}

export function finishOperation(
  request: Request,
  result: { data: Json | null; error: { message: string } | null },
) {
  if (result.error || result.data === null) {
    return problemResponse(
      request,
      problem(500, "internal", "Internal error", "The request could not be completed."),
    )
  }
  return envelopeResponse(request, result.data)
}

function invalidKey(request: Request) {
  return problemResponse(request, problem(401, "invalid-key", "Invalid API key", "Invalid API key."))
}

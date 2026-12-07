"use server"

import type { Json } from "@/lib/database.types"
import { readAccountPortalId } from "@/lib/account-portal"
import { sanitizeProviderError } from "@/lib/signing/credentials"
import { openSigningClient } from "@/lib/signing/providers/open"
import { markSignedFromProvider } from "@/lib/signing/workflow"
import { createAdminClient } from "@/lib/supabase/admin"

function record(value: Json) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

function embeddedInviteIdFrom(metadata: Json) {
  const id = record(metadata).embeddedInviteId
  return typeof id === "string" && id ? id : null
}

function signingDocuments(metadata: Json, snapshot: Json) {
  const roles = new Map<string, string>()
  const snapDocs = record(snapshot).documents
  if (Array.isArray(snapDocs)) {
    for (const item of snapDocs) {
      if (!item || typeof item !== "object") continue
      const row = item as { externalTemplateId?: unknown; roleName?: unknown }
      if (typeof row.externalTemplateId !== "string") continue
      roles.set(
        row.externalTemplateId,
        typeof row.roleName === "string" && row.roleName ? row.roleName : "Recipient 1",
      )
    }
  }
  const docs = record(metadata).documents
  if (!Array.isArray(docs)) return []
  return docs.flatMap((item) => {
    if (!item || typeof item !== "object") return []
    const row = item as { externalDocumentId?: unknown; externalTemplateId?: unknown }
    if (typeof row.externalDocumentId !== "string" || !row.externalDocumentId) return []
    const templateId = typeof row.externalTemplateId === "string" ? row.externalTemplateId : ""
    return [{ id: row.externalDocumentId, role: roles.get(templateId) || "Recipient 1" }]
  })
}

async function ownedRequest(requestId: string) {
  const accountId = await readAccountPortalId()
  if (!accountId) return { error: "Sign in again." as const }
  const admin = createAdminClient()
  if (!admin) return { error: "Signing is not available right now." as const }
  const { data: request } = await admin
    .from("signature_requests")
    .select(
      "id, account_id, status, provider, external_id, external_metadata, template_snapshot, connection_id, recipient_email, recipient_name",
    )
    .eq("id", requestId)
    .eq("account_id", accountId)
    .maybeSingle()
  if (!request || request.status !== "pending" || request.provider !== "signnow" || !request.external_id) {
    return { error: "This agreement is not ready to sign." as const }
  }
  return { admin, request: { ...request, external_id: request.external_id } }
}

export async function openAccountSigning(requestId: string) {
  const owned = await ownedRequest(requestId)
  if ("error" in owned) return { ok: false as const, error: owned.error }
  const { admin, request } = owned
  const { data: connection } = await admin
    .from("signing_connections")
    .select("id, credentials_ciphertext")
    .eq("id", request.connection_id)
    .maybeSingle()
  if (!connection) return { ok: false as const, error: "The signing connection is not available." }
  const opened = await openSigningClient(admin, connection)
  if (!opened.client || !("openEmbeddedSigning" in opened.client)) {
    return { ok: false as const, error: opened.error || "The signing connection is not available." }
  }

  try {
    const session = await opened.client.openEmbeddedSigning({
      groupId: request.external_id,
      embeddedInviteId: embeddedInviteIdFrom(request.external_metadata),
      email: request.recipient_email,
      name: request.recipient_name,
      documents: signingDocuments(request.external_metadata, request.template_snapshot),
    })
    await admin
      .from("signature_requests")
      .update({
        external_metadata: {
          ...record(request.external_metadata),
          embeddedInviteId: session.embeddedInviteId,
        } as Json,
        updated_at: new Date().toISOString(),
      })
      .eq("id", request.id)
    return { ok: true as const, link: session.link }
  } catch (error) {
    return { ok: false as const, error: sanitizeProviderError(error) }
  }
}

export async function finishAccountSigning(requestId: string) {
  const owned = await ownedRequest(requestId)
  if ("error" in owned) return { ok: false as const, error: owned.error }
  const { admin, request } = owned
  const { data: connection } = await admin
    .from("signing_connections")
    .select("id, credentials_ciphertext")
    .eq("id", request.connection_id)
    .maybeSingle()
  if (!connection) return { ok: true as const }
  const opened = await openSigningClient(admin, connection)
  if (!opened.client) return { ok: true as const }
  try {
    const result = await opened.client.status(request.external_id)
    if (result.signed) await markSignedFromProvider(admin, request.id)
  } catch {
    return { ok: true as const }
  }
  return { ok: true as const }
}

import { randomUUID } from "crypto"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database, Json } from "@/lib/database.types"
import { sanitizeProviderError } from "@/lib/signing/credentials"
import { isSignedState } from "@/lib/signing/events"
import { openSigningClient } from "@/lib/signing/providers/open"

type Admin = SupabaseClient<Database>

type StoredDocument = {
  externalTemplateId: string
  externalDocumentId: string
  name: string
}

const CHECK_INTERVAL_MS = 60_000

function safeName(name: string) {
  const cleaned = name.replace(/[^\w.\-]+/g, "_").replace(/_+/g, "_")
  const base = cleaned.slice(0, 80) || "signed"
  return base.toLowerCase().endsWith(".pdf") ? base : `${base}.pdf`
}

function storedDocuments(metadata: Json): StoredDocument[] {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return []
  const documents = (metadata as { documents?: unknown }).documents
  if (!Array.isArray(documents)) return []
  return documents.flatMap((item) => {
    if (!item || typeof item !== "object") return []
    const row = item as Partial<StoredDocument>
    if (!row.externalDocumentId) return []
    return [
      {
        externalTemplateId: row.externalTemplateId || "",
        externalDocumentId: row.externalDocumentId,
        name: row.name || "Signed document",
      },
    ]
  })
}

async function clientFor(admin: Admin, connectionId: string) {
  const { data: connection } = await admin
    .from("signing_connections")
    .select("id, credentials_ciphertext")
    .eq("id", connectionId)
    .maybeSingle()
  if (!connection) return null
  const opened = await openSigningClient(admin, connection)
  return opened.client
}

export async function archiveSignedRequest(admin: Admin, requestId: string) {
  const { data: request } = await admin
    .from("signature_requests")
    .select("id, organization_id, account_id, connection_id, status, external_metadata")
    .eq("id", requestId)
    .maybeSingle()
  if (!request || (request.status !== "signed" && request.status !== "flushed")) return

  const documents = storedDocuments(request.external_metadata)
  if (documents.length === 0) {
    await admin
      .from("signature_requests")
      .update({
        archive_status: "failed",
        last_error: "No provider documents were stored for this request.",
        updated_at: new Date().toISOString(),
      })
      .eq("id", request.id)
    return
  }

  const client = await clientFor(admin, request.connection_id)
  if (!client) {
    await admin
      .from("signature_requests")
      .update({
        archive_status: "failed",
        last_error: "The signing connection could not be opened.",
        updated_at: new Date().toISOString(),
      })
      .eq("id", request.id)
    return
  }

  let failed = false
  let lastError: string | null = null
  for (const document of documents) {
    const { data: existing } = await admin
      .from("files")
      .select("id")
      .eq("signature_request_id", request.id)
      .eq("external_document_id", document.externalDocumentId)
      .maybeSingle()
    if (existing) continue

    try {
      const bytes = await client.downloadPdf(document.externalDocumentId)
      const path = `${request.organization_id}/${request.account_id}/${randomUUID()}-${safeName(document.name)}`
      const uploaded = await admin.storage.from("account-files").upload(path, bytes, {
        contentType: "application/pdf",
        upsert: false,
      })
      if (uploaded.error) throw new Error(uploaded.error.message)
      const inserted = await admin.from("files").insert({
        organization_id: request.organization_id,
        account_id: request.account_id,
        storage_path: path,
        file_name: safeName(document.name),
        mime_type: "application/pdf",
        size_bytes: bytes.length,
        purpose: "signature",
        signature_request_id: request.id,
        external_document_id: document.externalDocumentId,
      })
      if (inserted.error && inserted.error.code !== "23505") {
        await admin.storage.from("account-files").remove([path])
        throw new Error(inserted.error.message)
      }
    } catch (error) {
      failed = true
      lastError = sanitizeProviderError(error)
    }
  }

  await admin
    .from("signature_requests")
    .update({
      archive_status: failed ? "failed" : "completed",
      archived_at: failed ? null : new Date().toISOString(),
      last_error: failed ? lastError : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", request.id)
}

export async function markSignedFromProvider(admin: Admin, requestId: string) {
  const now = new Date().toISOString()
  const { data: current } = await admin
    .from("signature_requests")
    .select("status, signed_at, archive_status")
    .eq("id", requestId)
    .maybeSingle()
  if (!current || current.status === "flushed" || current.status === "superseded") return

  if (current.status !== "signed") {
    await admin
      .from("signature_requests")
      .update({
        status: "signed",
        signed_at: current.signed_at ?? now,
        archive_status: current.archive_status === "completed" ? "completed" : "pending",
        last_checked_at: now,
        last_error: null,
        updated_at: now,
      })
      .eq("id", requestId)
  } else {
    await admin
      .from("signature_requests")
      .update({ last_checked_at: now, updated_at: now })
      .eq("id", requestId)
  }

  if (current.archive_status !== "completed") {
    await archiveSignedRequest(admin, requestId)
  }
}

type InviteRecovery = {
  recoverSigningUrl(groupId: string): Promise<{ signed: boolean; sent: boolean; url: string | null }>
}

function inviteRecovery(client: object): InviteRecovery | null {
  if (!("recoverSigningUrl" in client) || typeof client.recoverSigningUrl !== "function") return null
  return client as InviteRecovery
}

export async function refreshAccountRequests(admin: Admin, accountId: string, force: boolean) {
  const { data: rows } = await admin
    .from("signature_requests")
    .select("id, status, archive_status, external_id, connection_id, last_checked_at, last_error")
    .eq("account_id", accountId)
    .in("status", ["pending", "signed", "superseded", "failed"])
    .order("created_at", { ascending: false })
    .limit(8)

  for (const row of rows ?? []) {
    if (row.status === "signed") {
      if (row.archive_status !== "completed") await archiveSignedRequest(admin, row.id)
      continue
    }
    if (!row.external_id) continue
    if (row.status === "failed" && !row.last_error?.includes("active invite")) continue
    if (
      !force &&
      row.last_checked_at &&
      Date.now() - new Date(row.last_checked_at).getTime() < CHECK_INTERVAL_MS
    ) {
      continue
    }

    const client = await clientFor(admin, row.connection_id)
    const now = new Date().toISOString()
    if (!client) {
      await admin
        .from("signature_requests")
        .update({
          last_checked_at: now,
          last_error: "The signing connection could not be opened.",
          updated_at: now,
        })
        .eq("id", row.id)
      continue
    }

    try {
      if (row.status === "failed") {
        const recovery = inviteRecovery(client)
        const recovered = recovery ? await recovery.recoverSigningUrl(row.external_id) : null
        if (recovered?.signed) {
          await markSignedFromProvider(admin, row.id)
        } else if (recovered?.sent) {
          await admin
            .from("signature_requests")
            .update({
              status: "pending",
              signing_url: recovered.url,
              delivery_status: "sent",
              sent_at: now,
              last_error: null,
              last_checked_at: now,
              updated_at: now,
            })
            .eq("id", row.id)
        } else {
          await admin
            .from("signature_requests")
            .update({ last_checked_at: now, updated_at: now })
            .eq("id", row.id)
        }
        continue
      }
      const result = await client.status(row.external_id)
      if (result.signed || isSignedState(result.state)) {
        await markSignedFromProvider(admin, row.id)
      } else {
        await admin
          .from("signature_requests")
          .update({ last_checked_at: now, updated_at: now })
          .eq("id", row.id)
      }
    } catch (error) {
      await admin
        .from("signature_requests")
        .update({
          last_checked_at: now,
          last_error: row.status === "failed" ? row.last_error : sanitizeProviderError(error),
          updated_at: now,
        })
        .eq("id", row.id)
    }
  }
}

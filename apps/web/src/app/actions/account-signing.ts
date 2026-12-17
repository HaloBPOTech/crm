"use server"

import type { Json } from "@/lib/database.types"
import { appUrl } from "@/lib/crm"
import { readAccountPortalId } from "@/lib/account-portal"
import { sanitizeProviderError } from "@/lib/signing/credentials"
import { asSigningMethod } from "@/lib/signing/method"
import { notifySigningMovedToPortal } from "@/lib/signing/notice"
import { DocuSignClient } from "@/lib/signing/providers/docusign/client"
import { openSigningClient } from "@/lib/signing/providers/open"
import { SignNowClient } from "@/lib/signing/providers/signnow/client"
import {
  agreementNameFrom,
  embeddedInviteIdFrom,
  signingDocuments,
} from "@/lib/signing/request-documents"
import { markSignedFromProvider } from "@/lib/signing/workflow"
import { createAdminClient } from "@/lib/supabase/admin"

function record(value: Json) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

async function ownedRequest(requestId: string) {
  const accountId = await readAccountPortalId()
  if (!accountId) return { error: "Sign in again." as const }
  const admin = createAdminClient()
  if (!admin) return { error: "Signing is not available right now." as const }
  const { data: request } = await admin
    .from("signature_requests")
    .select(
      "id, account_id, status, provider, external_id, external_metadata, template_snapshot, connection_id, recipient_email, recipient_name, signing_method",
    )
    .eq("id", requestId)
    .eq("account_id", accountId)
    .maybeSingle()
  if (
    !request ||
    request.status !== "pending" ||
    !request.external_id ||
    (request.provider !== "signnow" && request.provider !== "docusign")
  ) {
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
  if (!opened.client) {
    return { ok: false as const, error: opened.error || "The signing connection is not available." }
  }

  const switched = asSigningMethod(request.signing_method) === "email"
  try {
    if (opened.client instanceof SignNowClient) {
      const session = await opened.client.openEmbeddedSigning({
        groupId: request.external_id,
        embeddedInviteId: embeddedInviteIdFrom(request.external_metadata),
        email: request.recipient_email,
        name: request.recipient_name,
        documents: signingDocuments(request.external_metadata, request.template_snapshot),
      })
      const { error } = await admin
        .from("signature_requests")
        .update({
          signing_method: "portal",
          external_metadata: {
            ...record(request.external_metadata),
            embeddedInviteId: session.embeddedInviteId,
          } as Json,
          updated_at: new Date().toISOString(),
        })
        .eq("id", request.id)
        .eq("status", "pending")
      if (error) return { ok: false as const, error: "The agreement could not be opened." }
      const noticeError = switched
        ? (await notifySigningMovedToPortal(request.recipient_email, agreementNameFrom(request.template_snapshot)))
            .error
        : null
      return { ok: true as const, link: session.link, noticeError }
    }

    if (!(opened.client instanceof DocuSignClient)) {
      return { ok: false as const, error: "The signing connection is not available." }
    }
    if (switched) {
      await opened.client.useEmbeddedSigner(request.external_id, request.id)
    }
    const { error } = await admin
      .from("signature_requests")
      .update({
        signing_method: "portal",
        signing_url: `${appUrl()}/sign/${request.id}`,
        updated_at: new Date().toISOString(),
      })
      .eq("id", request.id)
      .eq("status", "pending")
    if (error) return { ok: false as const, error: "The agreement could not be opened." }
    const noticeError = switched
      ? (await notifySigningMovedToPortal(request.recipient_email, agreementNameFrom(request.template_snapshot)))
          .error
      : null
    return { ok: true as const, link: `/sign/${request.id}`, noticeError }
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

import { addressesToIntake } from "@/lib/addresses/save"
import type { StoredAddress } from "@/lib/addresses/model"
import { problem, type ApiProblem } from "@/lib/api/http"
import { signingOrigin } from "@/lib/api/signing-link"
import { appUrl, asIntake } from "@/lib/crm"
import type { Json } from "@/lib/database.types"
import { sanitizeProviderError } from "@/lib/signing/credentials"
import { parseTemplateDocuments, resolveMappings } from "@/lib/signing/mapping"
import { DocuSignClient } from "@/lib/signing/providers/docusign/client"
import { openSigningClient } from "@/lib/signing/providers/open"
import { SignNowClient, SignNowPartialError } from "@/lib/signing/providers/signnow/client"
import {
  agreementNameFrom,
  embeddedInviteIdFrom,
  signingDocuments,
} from "@/lib/signing/request-documents"
import { createAdminClient } from "@/lib/supabase/admin"

type Admin = NonNullable<ReturnType<typeof createAdminClient>>

type RpcResult = { data: Json | null; error: { message: string } | null }

export type SigningCall =
  | { type: "envelope"; result: RpcResult }
  | { type: "problem"; problem: ApiProblem }

type ReleaseInput = {
  keyId: string
  identifier: string
  idempotencyKey: string
  accountId: string
  templateId: string
  method: "portal" | "email"
}

export async function releaseSignature(admin: Admin, input: ReleaseInput): Promise<SigningCall> {
  const prepared = await admin.rpc("api_prepare_signature_release", {
    p_key_id: input.keyId,
    p_identifier: input.identifier,
    p_idempotency_key: input.idempotencyKey,
    p_account: input.accountId,
    p_template: input.templateId,
    p_method: input.method,
  })
  if (prepared.error || prepared.data === null) return { type: "envelope", result: prepared }
  const ready = readEnvelope(prepared.data)
  if (!ready) return internalCall()
  if (ready.status !== 200) return publicCall(prepared)

  const context = readReleaseContext(ready.body)
  if (!context) return internalCall()
  const documents = parseTemplateDocuments(context.documents)
  if (!documents) {
    return validation("This template is not configured correctly.")
  }

  const intake = {
    ...asIntake(context.intake),
    ...addressesToIntake(asAddresses(context.addresses)),
  }
  const account = {
    name: context.signerName,
    phone: context.phone,
    email: context.email,
    state: context.state,
  }
  const resolved = documents.map((document) => ({
    document,
    result: resolveMappings(document.mappings, intake, account),
  }))
  const missing = resolved.flatMap((item) => item.result.missing)
  if (missing.length > 0) {
    return {
      type: "problem",
      problem: problem(
        422,
        "validation",
        "Validation failed",
        `Missing required values: ${missing.join(", ")}`,
        missing.map((target) => ({
          field: target,
          code: "required",
          message: `${target} is required.`,
        })),
      ),
    }
  }

  const opened = await openSigningClient(admin, {
    id: context.connectionId,
    credentials_ciphertext: context.credentialsCiphertext,
  })
  if (!opened.client || !opened.credentials) {
    return {
      type: "problem",
      problem: problem(
        422,
        "signing-unavailable",
        "Signing unavailable",
        opened.error || "The signing connection is not available.",
      ),
    }
  }

  const snapshot = {
    name: context.templateName,
    documents: resolved.map((item) => ({
      externalTemplateId: item.document.externalTemplateId,
      roleName: item.document.roleName,
      fields: item.result.fields,
    })),
  }
  const begun = await admin.rpc("api_begin_signature_request", {
    p_key_id: input.keyId,
    p_identifier: input.identifier,
    p_idempotency_key: input.idempotencyKey,
    p_account: input.accountId,
    p_template: input.templateId,
    p_method: input.method,
    p_snapshot: snapshot as Json,
  })
  if (begun.error || begun.data === null) return { type: "envelope", result: begun }
  const started = readEnvelope(begun.data)
  if (!started) return internalCall()
  if (started.status !== 200) return publicCall(begun)
  const requestId = textField(record(started.body).requestId)
  if (!requestId) return internalCall()

  try {
    const sent = await opened.client.send({
      groupName: `${context.templateName} — ${context.signerName || "Account"}`.slice(0, 120),
      recipientEmail: context.signerEmail,
      recipientName: context.signerName,
      clientUserId: requestId,
      mode: input.method,
      webhookUrl:
        opened.credentials.provider === "docusign" && appUrl().startsWith("https://")
          ? docusignWebhookUrl(context.connectionId, opened.credentials.webhookSecret)
          : undefined,
      documents: resolved.map((item) => ({
        externalTemplateId: item.document.externalTemplateId,
        documentName: context.templateName,
        roleName: item.document.roleName,
        fields: item.result.fields,
      })),
    })
    const embeddedInviteId =
      "embeddedInviteId" in sent && typeof sent.embeddedInviteId === "string" ? sent.embeddedInviteId : null
    return finishRelease(admin, input, requestId, true, sent.externalId, {
      documentIds: sent.documents.map((document) => document.externalDocumentId),
      documents: sent.documents,
      embeddedInviteId,
    }, null)
  } catch (error) {
    const partial = error instanceof SignNowPartialError ? error : null
    return finishRelease(
      admin,
      input,
      requestId,
      false,
      partial?.groupId ?? null,
      {
        documentIds: (partial?.documents ?? []).map((document) => document.externalDocumentId),
        documents: partial?.documents ?? [],
      },
      sanitizeProviderError(error),
    )
  }
}

export async function resendSignature(
  admin: Admin,
  input: { keyId: string; identifier: string; requestId: string },
): Promise<SigningCall> {
  const prepared = await admin.rpc("api_prepare_signature_resend", {
    p_key_id: input.keyId,
    p_identifier: input.identifier,
    p_request: input.requestId,
  })
  if (prepared.error || prepared.data === null) return { type: "envelope", result: prepared }
  const ready = readEnvelope(prepared.data)
  if (!ready) return internalCall()
  if (ready.status !== 200) return publicCall(prepared)

  const context = readResendContext(ready.body)
  if (!context) return internalCall()
  const opened = await openSigningClient(admin, {
    id: context.connectionId,
    credentials_ciphertext: context.credentialsCiphertext,
  })
  if (!opened.client) {
    return finishResend(admin, input, false, opened.error || "The signing connection is not available.")
  }

  try {
    if (opened.client instanceof SignNowClient) {
      await opened.client.useEmailInvite({
        groupId: context.externalId,
        embeddedInviteId: embeddedInviteIdFrom(context.metadata),
        email: context.recipientEmail,
        subject: agreementNameFrom(context.snapshot),
        documents: signingDocuments(context.metadata, context.snapshot),
      })
    } else if (opened.client instanceof DocuSignClient) {
      await opened.client.resendEmailInvite(context.externalId)
    } else {
      return finishResend(admin, input, false, "The signing connection is not available.")
    }
  } catch (error) {
    return finishResend(admin, input, false, sanitizeProviderError(error))
  }
  return finishResend(admin, input, true, null)
}

async function finishRelease(
  admin: Admin,
  input: ReleaseInput,
  requestId: string,
  ok: boolean,
  externalId: string | null,
  metadata: Json,
  error: string | null,
): Promise<SigningCall> {
  const signingUrl = input.method === "portal" ? `${signingOrigin()}/sign/${requestId}` : null
  const finished = await admin.rpc("api_finish_signature_request", {
    p_key_id: input.keyId,
    p_identifier: input.identifier,
    p_idempotency_key: input.idempotencyKey,
    p_account: input.accountId,
    p_template: input.templateId,
    p_method: input.method,
    p_request: requestId,
    p_ok: ok,
    p_external_id: externalId,
    p_metadata: metadata,
    p_error: error,
    p_signing_url: signingUrl,
  })
  return publicCall(finished)
}

async function finishResend(
  admin: Admin,
  input: { keyId: string; identifier: string; requestId: string },
  ok: boolean,
  error: string | null,
): Promise<SigningCall> {
  const finished = await admin.rpc("api_finish_signature_resend", {
    p_key_id: input.keyId,
    p_identifier: input.identifier,
    p_request: input.requestId,
    p_ok: ok,
    p_error: error,
  })
  return publicCall(finished)
}

function docusignWebhookUrl(connectionId: string, secret: string) {
  const url = new URL(`${appUrl()}/api/webhooks/docusign/${connectionId}`)
  url.searchParams.set("key", secret)
  return url.toString()
}

function publicCall(result: RpcResult): SigningCall {
  const envelope = readEnvelope(result.data)
  if (envelope && hasCiphertext(envelope.body)) return internalCall()
  return { type: "envelope", result }
}

function internalCall(): SigningCall {
  return {
    type: "problem",
    problem: problem(500, "internal", "Internal error", "The request could not be completed."),
  }
}

function validation(detail: string): SigningCall {
  return {
    type: "problem",
    problem: problem(422, "validation", "Validation failed", detail),
  }
}

function readEnvelope(value: Json | null) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  if (typeof value.status !== "number") return null
  const body = "body" in value ? value.body : null
  return { status: value.status, body: body ?? null }
}

function hasCiphertext(value: Json | null) {
  return Boolean(record(value).credentialsCiphertext)
}

function readReleaseContext(value: Json | null) {
  const row = record(value)
  const provider = row.provider
  if (provider !== "signnow" && provider !== "docusign") return null
  const connectionId = textField(row.connectionId)
  const credentialsCiphertext = textField(row.credentialsCiphertext)
  const signerEmail = textField(row.signerEmail)
  const templateName = textField(row.templateName) || "Agreement"
  if (!connectionId || !credentialsCiphertext || !signerEmail) return null
  return {
    connectionId,
    provider,
    credentialsCiphertext,
    signerEmail,
    signerName: textField(row.signerName),
    phone: textField(row.phone),
    email: textField(row.email),
    state: textField(row.state),
    intake: isJson(row.intake) ? row.intake : {},
    addresses: isJson(row.addresses) ? row.addresses : [],
    documents: isJson(row.documents) ? row.documents : [],
    templateName,
  }
}

function readResendContext(value: Json | null) {
  const row = record(value)
  const connectionId = textField(row.connectionId)
  const credentialsCiphertext = textField(row.credentialsCiphertext)
  const externalId = textField(row.externalId)
  const recipientEmail = textField(row.recipientEmail)
  if (!connectionId || !credentialsCiphertext || !externalId || !recipientEmail) return null
  return {
    connectionId,
    credentialsCiphertext,
    externalId,
    recipientEmail,
    metadata: isJson(row.metadata) ? row.metadata : {},
    snapshot: isJson(row.snapshot) ? row.snapshot : {},
  }
}

function asAddresses(value: Json): StoredAddress[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const row = record(item)
    const fieldKey = textField(row.fieldKey)
    if (!fieldKey) return []
    return [
      {
        id: "",
        fieldKey,
        addressLine1: textField(row.addressLine1),
        addressLine2: textField(row.addressLine2),
        city: textField(row.city),
        state: textField(row.state),
        postalCode: textField(row.postalCode),
        countryCode: textField(row.countryCode) || "US",
        latitude: null,
        longitude: null,
        provider: null,
        precision: null,
        status: "unresolved" as const,
        geocodedAt: null,
        generation: 0,
      },
    ]
  })
}

function record(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

function textField(value: unknown) {
  return typeof value === "string" ? value : ""
}

function isJson(value: unknown): value is Json {
  return value !== undefined
}

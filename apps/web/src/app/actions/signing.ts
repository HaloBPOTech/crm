"use server"

import { revalidatePath } from "next/cache"
import { canEditSales, getProfile, isManager } from "@/lib/auth"
import { appUrl, asIntake, explainError } from "@/lib/crm"
import type { Json } from "@/lib/database.types"
import {
  credentialsKey,
  credentialsKeyMissingMessage,
  openCredentials,
  sanitizeProviderError,
  sealCredentials,
  type DocuSignCredentials,
  type SignNowCredentials,
} from "@/lib/signing/credentials"
import {
  disallowedSigningFields,
  mismatchedRoleName,
  parseTemplateDocuments,
  resolveMappings,
  type AccountSigningFields,
  type FieldMapping,
  type SigningTemplateDocument,
} from "@/lib/signing/mapping"
import {
  SignNowClient,
  SignNowPartialError,
  clearSignNowToken,
} from "@/lib/signing/providers/signnow/client"
import {
  clearDocuSignToken,
  DocuSignClient,
  exchangeDocuSignCode,
} from "@/lib/signing/providers/docusign/client"
import { docusignSingleSignerError } from "@/lib/signing/providers/docusign/fields"
import { docusignAuthHost, sealDocuSignState } from "@/lib/signing/providers/docusign/oauth"
import { asSigningMethod, type SigningMethod } from "@/lib/signing/method"
import { addressesToIntake, loadAccountAddresses } from "@/lib/addresses/save"
import {
  agreementNameFrom,
  embeddedInviteIdFrom,
  signingDocuments,
} from "@/lib/signing/request-documents"
import { openSigningClient } from "@/lib/signing/providers/open"
import {
  archiveSignedRequest,
  refreshAccountRequests,
} from "@/lib/signing/workflow"
import { createAdminClient, secretKeyMissingMessage } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

async function providerRoleError(
  organizationId: string,
  connectionId: string,
  document: SigningTemplateDocument,
) {
  const admin = createAdminClient()
  if (!admin) return secretKeyMissingMessage()
  const { data: connection } = await admin
    .from("signing_connections")
    .select("id, provider, credentials_ciphertext")
    .eq("id", connectionId)
    .eq("organization_id", organizationId)
    .maybeSingle()
  if (!connection) return "Choose a signing connection."
  const opened = await openSigningClient(admin, connection)
  if (!opened.client || !opened.credentials) return opened.error || credentialsKeyMissingMessage()
  try {
    const listed = await opened.client.listPrefillFields(document.externalTemplateId)
    if (opened.credentials.provider === "docusign") {
      const single = docusignSingleSignerError(listed.roleNames, listed.extraRoles)
      if (single) return single
    }
    return mismatchedRoleName(document.roleName, listed.roleNames)
  } catch (error) {
    return sanitizeProviderError(error)
  }
}

function docusignWebhookUrl(connectionId: string, secret: string) {
  const url = new URL(`${appUrl()}/api/webhooks/docusign/${connectionId}`)
  url.searchParams.set("key", secret)
  return url.toString()
}

function revalidateSigning(accountId?: string) {
  revalidatePath("/admin/integrations")
  revalidatePath("/admin/integrations/signing")
  revalidatePath("/configuration")
  revalidatePath("/account")
  revalidatePath("/account/agreements")
  if (accountId) revalidatePath(`/accounts/${accountId}`)
}

export async function saveSigningConnection(input: {
  name: string
  basicAuthToken: string
  username: string
  password: string
  webhookSecret: string
  enabled: boolean
}) {
  const profile = await getProfile()
  if (!profile || !isManager(profile.role)) {
    return { ok: false as const, error: "You cannot change signing settings." }
  }

  const name = input.name.trim() || "SignNow"
  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }

  const { data: existing } = await admin
    .from("signing_connections")
    .select("id, credentials_ciphertext")
    .eq("organization_id", profile.organization_id)
    .eq("provider", "signnow")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle()

  const current = existing ? openCredentials(existing.credentials_ciphertext) : null
  const saved = current?.provider === "signnow" ? current : null
  const next: SignNowCredentials = {
    provider: "signnow",
    basicAuthToken: input.basicAuthToken.trim() || saved?.basicAuthToken || "",
    username: input.username.trim() || saved?.username || "",
    password: input.password || saved?.password || "",
    webhookSecret: input.webhookSecret.trim() || saved?.webhookSecret || "",
  }
  if (!next.basicAuthToken || !next.username || !next.password || !next.webhookSecret) {
    return {
      ok: false as const,
      error: "Enter the SignNow app token, username, password, and webhook secret.",
    }
  }

  const sealed = sealCredentials(next)
  if (!sealed) return { ok: false as const, error: credentialsKeyMissingMessage() }

  if (input.enabled) {
    try {
      const probe = new SignNowClient(existing?.id ?? "pending", next)
      await probe.verifyLogin()
      if (existing) clearSignNowToken(existing.id)
    } catch (error) {
      return { ok: false as const, error: sanitizeProviderError(error) }
    }
  }

  if (existing) {
    const { error } = await admin
      .from("signing_connections")
      .update({
        name,
        credentials_ciphertext: sealed,
        enabled: input.enabled,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
    if (error) return { ok: false as const, error: explainError(error.message) }
  } else {
    const { error } = await admin.from("signing_connections").insert({
      organization_id: profile.organization_id,
      provider: "signnow",
      name,
      credentials_ciphertext: sealed,
      enabled: input.enabled,
    })
    if (error) return { ok: false as const, error: explainError(error.message) }
  }

  revalidateSigning()
  return { ok: true as const }
}

export async function setSigningConnectionEnabled(
  provider: "signnow" | "docusign",
  enabled: boolean,
) {
  const profile = await getProfile()
  if (!profile || !isManager(profile.role)) {
    return { ok: false as const, error: "You cannot change signing settings." }
  }
  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }

  const { data: existing } = await admin
    .from("signing_connections")
    .select("id, credentials_ciphertext")
    .eq("organization_id", profile.organization_id)
    .eq("provider", provider)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle()
  if (!existing) {
    return {
      ok: false as const,
      error: provider === "docusign" ? "Save the DocuSign connection first." : "Save the SignNow connection first.",
    }
  }

  if (enabled) {
    const opened = await openSigningClient(admin, existing)
    if (!opened.client || !opened.credentials) return { ok: false as const, error: opened.error || credentialsKeyMissingMessage() }
    try {
      if (opened.credentials.provider === "signnow") {
        await new SignNowClient(existing.id, opened.credentials).verifyLogin()
      } else if (opened.credentials.provider === "docusign") {
        await new DocuSignClient(existing.id, opened.credentials).account()
      }
    } catch (error) {
      return { ok: false as const, error: sanitizeProviderError(error) }
    }
  }

  const { error } = await admin
    .from("signing_connections")
    .update({ enabled, updated_at: new Date().toISOString() })
    .eq("id", existing.id)
  if (error) return { ok: false as const, error: explainError(error.message) }
  revalidateSigning()
  return { ok: true as const }
}

export async function saveDocuSignConnection(input: {
  name: string
  integrationKey: string
  secretKey: string
  webhookSecret: string
  environment: "demo" | "production"
  enabled: boolean
}) {
  const profile = await getProfile()
  if (!profile || !isManager(profile.role)) {
    return { ok: false as const, error: "You cannot change signing settings." }
  }
  const name = input.name.trim() || "DocuSign"
  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }

  const { data: existing } = await admin
    .from("signing_connections")
    .select("id, credentials_ciphertext")
    .eq("organization_id", profile.organization_id)
    .eq("provider", "docusign")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle()
  const current = existing ? openCredentials(existing.credentials_ciphertext) : null
  const saved = current?.provider === "docusign" ? current : null
  const integrationKey = input.integrationKey.trim() || saved?.integrationKey || ""
  const secretKey = input.secretKey.trim() || saved?.secretKey || ""
  const webhookSecret = input.webhookSecret.trim() || saved?.webhookSecret || ""
  if (!integrationKey || !secretKey || !webhookSecret) {
    return {
      ok: false as const,
      error: "Enter the DocuSign integration key, secret key, and webhook secret.",
    }
  }
  const identityChanged =
    !saved ||
    saved.integrationKey !== integrationKey ||
    saved.secretKey !== secretKey ||
    saved.environment !== input.environment
  const next: DocuSignCredentials = {
    provider: "docusign",
    integrationKey,
    secretKey,
    webhookSecret,
    environment: input.environment,
    refreshToken: identityChanged ? "" : saved.refreshToken,
    accountId: identityChanged ? "" : saved.accountId,
    baseUri: identityChanged ? "" : saved.baseUri,
  }
  const enabled = input.enabled && Boolean(next.refreshToken)
  const sealed = sealCredentials(next)
  if (!sealed) return { ok: false as const, error: credentialsKeyMissingMessage() }

  if (enabled && existing) {
    try {
      await new DocuSignClient(existing.id, next).account()
    } catch (error) {
      return { ok: false as const, error: sanitizeProviderError(error) }
    }
  }

  if (existing) {
    if (identityChanged) clearDocuSignToken(existing.id)
    const { error } = await admin
      .from("signing_connections")
      .update({
        name,
        credentials_ciphertext: sealed,
        enabled,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
    if (error) return { ok: false as const, error: explainError(error.message) }
  } else {
    const { error } = await admin.from("signing_connections").insert({
      organization_id: profile.organization_id,
      provider: "docusign",
      name,
      credentials_ciphertext: sealed,
      enabled,
    })
    if (error) return { ok: false as const, error: explainError(error.message) }
  }
  revalidateSigning()
  return { ok: true as const, needsConnect: !next.refreshToken }
}

export async function startDocuSignOAuth() {
  const profile = await getProfile()
  if (!profile || !isManager(profile.role)) {
    return { ok: false as const, error: "You cannot change signing settings." }
  }
  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }
  const { data: existing } = await admin
    .from("signing_connections")
    .select("id, credentials_ciphertext")
    .eq("organization_id", profile.organization_id)
    .eq("provider", "docusign")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle()
  if (!existing) return { ok: false as const, error: "Save the DocuSign connection first." }
  const credentials = openCredentials(existing.credentials_ciphertext)
  if (credentials?.provider !== "docusign") {
    return { ok: false as const, error: credentialsKeyMissingMessage() }
  }
  const key = credentialsKey()
  if (!key) return { ok: false as const, error: credentialsKeyMissingMessage() }
  const state = sealDocuSignState(existing.id, key)
  const redirectUri = `${appUrl()}/api/signing/docusign/callback`
  const url = new URL(`${docusignAuthHost(credentials.environment)}/oauth/auth`)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("scope", "signature extended")
  url.searchParams.set("client_id", credentials.integrationKey)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("state", state)
  return { ok: true as const, url: url.toString() }
}

export async function listSigningTemplates(connectionId: string, refresh = false) {
  const opened = await openListedConnection(connectionId)
  if (!opened.ok) return opened
  try {
    const listed = await opened.client.listTemplates(refresh)
    return { ok: true as const, data: listed }
  } catch (error) {
    return { ok: false as const, error: sanitizeProviderError(error) }
  }
}

export async function listSigningTemplateFields(connectionId: string, templateId: string) {
  const opened = await openListedConnection(connectionId)
  if (!opened.ok) return opened
  try {
    const listed = await opened.client.listPrefillFields(templateId)
    return { ok: true as const, data: listed }
  } catch (error) {
    return { ok: false as const, error: sanitizeProviderError(error) }
  }
}

async function openListedConnection(connectionId: string) {
  const profile = await getProfile()
  if (!profile || !isManager(profile.role)) {
    return { ok: false as const, error: "You cannot view signing templates." }
  }
  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }
  const { data: connection } = await admin
    .from("signing_connections")
    .select("id, credentials_ciphertext")
    .eq("id", connectionId)
    .eq("organization_id", profile.organization_id)
    .maybeSingle()
  if (!connection) return { ok: false as const, error: "Save the signing connection first." }
  const opened = await openSigningClient(admin, connection)
  if (!opened.client) return { ok: false as const, error: opened.error || credentialsKeyMissingMessage() }
  return { ok: true as const, client: opened.client }
}

export async function saveSigningTemplate(input: {
  id?: string
  verticalId: string
  connectionId: string
  lawFirmId: string
  name: string
  documents: SigningTemplateDocument[]
  enabled: boolean
}) {
  const profile = await getProfile()
  if (!profile || !isManager(profile.role)) {
    return { ok: false as const, error: "You cannot change signing templates." }
  }
  const documents = parseTemplateDocuments(input.documents)
  if (!documents || documents.length !== 1) {
    return {
      ok: false as const,
      error: documents
        ? "A template uses one SignNow template."
        : "Choose a SignNow template. Field names cannot be blank.",
    }
  }
  const name = input.name.trim()
  if (!name) return { ok: false as const, error: "Name the template." }
  if (!input.lawFirmId) return { ok: false as const, error: "Choose a law firm." }

  const supabase = await createClient()
  const { data: firm } = await supabase
    .from("law_firms")
    .select("id")
    .eq("id", input.lawFirmId)
    .eq("vertical_id", input.verticalId)
    .maybeSingle()
  if (!firm) return { ok: false as const, error: "Choose a law firm from this vertical." }

  const externalTemplateId = documents[0].externalTemplateId
  let clashQuery = supabase
    .from("signing_templates")
    .select("id")
    .eq("vertical_id", input.verticalId)
    .eq("external_template_id", externalTemplateId)
  if (input.id) clashQuery = clashQuery.neq("id", input.id)
  const { data: clash } = await clashQuery.maybeSingle()
  if (clash) {
    return { ok: false as const, error: "That SignNow template is already assigned to another template." }
  }

  const { data: allowedRows, error: allowedError } = await supabase
    .from("signing_fields")
    .select("name")
    .eq("vertical_id", input.verticalId)
  if (allowedError) return { ok: false as const, error: explainError(allowedError.message) }
  const unknown = disallowedSigningFields(
    documents.flatMap((document) => document.mappings.map((mapping) => mapping.target)),
    (allowedRows ?? []).map((row) => row.name),
  )
  if (unknown.length > 0) {
    return {
      ok: false as const,
      error: `These fields are not allowed on this vertical: ${unknown.join(", ")}`,
    }
  }

  const roleError = await providerRoleError(
    profile.organization_id,
    input.connectionId,
    documents[0],
  )
  if (roleError) return { ok: false as const, error: roleError }

  const payload = {
    organization_id: profile.organization_id,
    vertical_id: input.verticalId,
    connection_id: input.connectionId,
    law_firm_id: input.lawFirmId,
    external_template_id: externalTemplateId,
    name,
    documents: documents as unknown as Json,
    enabled: input.enabled,
    updated_at: new Date().toISOString(),
  }

  const { error } = input.id
    ? await supabase.from("signing_templates").update(payload).eq("id", input.id)
    : await supabase.from("signing_templates").insert(payload)
  if (error) {
    if (error.message.includes("signing_templates_one_signnow_template")) {
      return { ok: false as const, error: "That SignNow template is already assigned to another template." }
    }
    return { ok: false as const, error: explainError(error.message) }
  }
  revalidateSigning()
  return { ok: true as const }
}

export async function addLawFirm(verticalId: string, name: string) {
  const profile = await getProfile()
  if (!profile || !isManager(profile.role)) {
    return { ok: false as const, error: "You cannot change law firms." }
  }
  const trimmed = name.trim()
  if (!trimmed) return { ok: false as const, error: "Enter a law firm name." }
  if (trimmed.length > 120) return { ok: false as const, error: "Law firm names must be 120 characters or fewer." }

  const supabase = await createClient()
  const { data: existing } = await supabase
    .from("law_firms")
    .select("position")
    .eq("vertical_id", verticalId)
    .order("position", { ascending: false })
    .limit(1)
  const { data, error } = await supabase
    .from("law_firms")
    .insert({
      organization_id: profile.organization_id,
      vertical_id: verticalId,
      name: trimmed,
      position: (existing?.[0]?.position ?? -1) + 1,
    })
    .select("id, name")
    .single()
  if (error) {
    if (error.message.includes("duplicate key")) {
      return { ok: false as const, error: "That law firm already exists." }
    }
    return { ok: false as const, error: explainError(error.message) }
  }
  revalidateSigning()
  return { ok: true as const, data }
}

export async function deleteLawFirm(id: string, verticalId: string) {
  const profile = await getProfile()
  if (!profile || !isManager(profile.role)) {
    return { ok: false as const, error: "You cannot change law firms." }
  }
  const supabase = await createClient()
  const { data: used } = await supabase
    .from("signing_templates")
    .select("id")
    .eq("law_firm_id", id)
    .limit(1)
  if (used && used.length > 0) {
    return { ok: false as const, error: "Move this firm's templates to another firm before deleting it." }
  }
  const { error } = await supabase.from("law_firms").delete().eq("id", id).eq("vertical_id", verticalId)
  if (error) return { ok: false as const, error: explainError(error.message) }
  revalidateSigning()
  return { ok: true as const }
}

export async function addSigningField(verticalId: string, name: string) {
  const profile = await getProfile()
  if (!profile || !isManager(profile.role)) {
    return { ok: false as const, error: "You cannot change signing fields." }
  }
  const trimmed = name.trim()
  if (!trimmed) return { ok: false as const, error: "Enter a field name." }
  if (trimmed.length > 200) return { ok: false as const, error: "Field names must be 200 characters or fewer." }

  const supabase = await createClient()
  const { data: existing } = await supabase
    .from("signing_fields")
    .select("position")
    .eq("vertical_id", verticalId)
    .order("position", { ascending: false })
    .limit(1)
  const { data, error } = await supabase
    .from("signing_fields")
    .insert({
      organization_id: profile.organization_id,
      vertical_id: verticalId,
      name: trimmed,
      position: (existing?.[0]?.position ?? -1) + 1,
    })
    .select("id, name")
    .single()
  if (error) {
    if (error.message.includes("duplicate key")) {
      return { ok: false as const, error: "That signing field is already allowed." }
    }
    return { ok: false as const, error: explainError(error.message) }
  }
  revalidateSigning()
  return { ok: true as const, data }
}

export async function deleteSigningField(id: string, verticalId: string) {
  const profile = await getProfile()
  if (!profile || !isManager(profile.role)) {
    return { ok: false as const, error: "You cannot change signing fields." }
  }
  const supabase = await createClient()
  const { data: field } = await supabase
    .from("signing_fields")
    .select("name")
    .eq("id", id)
    .eq("vertical_id", verticalId)
    .maybeSingle()
  if (!field) return { ok: false as const, error: "That signing field is already gone." }

  const { data: templates } = await supabase
    .from("signing_templates")
    .select("documents")
    .eq("vertical_id", verticalId)
  const used = (templates ?? []).some((template) => {
    const documents = parseTemplateDocuments(template.documents) ?? []
    return documents.some((document) => document.mappings.some((mapping) => mapping.target === field.name))
  })
  if (used) {
    return { ok: false as const, error: "Remove this field from signing templates before deleting it." }
  }

  const { error } = await supabase.from("signing_fields").delete().eq("id", id).eq("vertical_id", verticalId)
  if (error) return { ok: false as const, error: explainError(error.message) }
  revalidateSigning()
  return { ok: true as const }
}

export async function deleteSigningTemplate(id: string) {
  const profile = await getProfile()
  if (!profile || !isManager(profile.role)) {
    return { ok: false as const, error: "You cannot change signing templates." }
  }
  const supabase = await createClient()
  const { error } = await supabase.from("signing_templates").delete().eq("id", id)
  if (error) return { ok: false as const, error: explainError(error.message) }
  revalidateSigning()
  return { ok: true as const }
}

async function routeAllowsTemplate(
  supabase: Awaited<ReturnType<typeof createClient>>,
  routeId: string | null,
  templateId: string,
) {
  if (!routeId) return true
  const { data } = await supabase
    .from("route_templates")
    .select("template_id")
    .eq("route_id", routeId)
    .eq("template_id", templateId)
    .maybeSingle()
  return Boolean(data)
}

function accountFields(account: {
  full_name: string
  phone: string
  email: string
  state: string
}): AccountSigningFields {
  return {
    name: account.full_name,
    phone: account.phone,
    email: account.email,
    state: account.state,
  }
}

export async function previewSignature(accountId: string, templateId: string) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot release an agreement." }
  }
  const supabase = await createClient()
  const { data: account } = await supabase
    .from("accounts")
    .select("id, vertical_id, full_name, email, sign_in_email, phone, state, intake, route_id")
    .eq("id", accountId)
    .maybeSingle()
  if (!account) return { ok: false as const, error: "Account not found." }

  const { data: template } = await supabase
    .from("signing_templates")
    .select("id, name, documents, enabled")
    .eq("id", templateId)
    .eq("vertical_id", account.vertical_id)
    .eq("enabled", true)
    .maybeSingle()
  if (!template) return { ok: false as const, error: "That template is not available." }
  if (!(await routeAllowsTemplate(supabase, account.route_id, templateId))) {
    return { ok: false as const, error: "That template is not on this account's route." }
  }

  const documents = parseTemplateDocuments(template.documents)
  if (!documents) return { ok: false as const, error: "This template is not configured correctly." }

  const intake = {
    ...asIntake(account.intake),
    ...addressesToIntake(await loadAccountAddresses(supabase, account.id)),
  }
  const fields = accountFields(account)
  const resolved = documents.map((document) => {
    const result = resolveMappings(document.mappings, intake, fields)
    return {
      externalTemplateId: document.externalTemplateId,
      roleName: document.roleName,
      ...result,
    }
  })
  const missing = resolved.flatMap((document) => document.missing)
  const warnings = resolved.flatMap((document) => document.warnings)
  return {
    ok: true as const,
    data: {
      templateName: template.name,
      recipientName: account.full_name,
      recipientEmail: account.sign_in_email ?? "",
      documents: resolved.map((document) => ({
        roleName: document.roleName,
        fields: document.fields,
      })),
      missing,
      warnings,
    },
  }
}

export async function sendForSignature(accountId: string, templateId: string, method: SigningMethod) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot release an agreement." }
  }
  if (method !== "portal" && method !== "email") {
    return { ok: false as const, error: "Choose an email invite or the portal." }
  }
  const signingMethod = method
  const supabase = await createClient()
  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }

  const { data: account } = await supabase
    .from("accounts")
    .select("id, organization_id, vertical_id, full_name, email, sign_in_email, phone, state, intake, route_id")
    .eq("id", accountId)
    .maybeSingle()
  if (!account) return { ok: false as const, error: "Account not found." }
  const signerEmail = account.sign_in_email?.trim() ?? ""
  if (!signerEmail) {
    return { ok: false as const, error: "Set a sign-in email before releasing this agreement." }
  }

  const { data: creating } = await supabase
    .from("signature_requests")
    .select("id")
    .eq("account_id", accountId)
    .eq("status", "creating")
    .maybeSingle()
  if (creating) {
    return {
      ok: false as const,
      error: "A signature request is already being created for this account.",
    }
  }

  const { data: template } = await supabase
    .from("signing_templates")
    .select("id, name, documents, connection_id, enabled")
    .eq("id", templateId)
    .eq("vertical_id", account.vertical_id)
    .eq("enabled", true)
    .maybeSingle()
  if (!template) return { ok: false as const, error: "That template is not available." }
  if (!(await routeAllowsTemplate(supabase, account.route_id, templateId))) {
    return { ok: false as const, error: "That template is not on this account's route." }
  }

  const documents = parseTemplateDocuments(template.documents)
  if (!documents) return { ok: false as const, error: "This template is not configured correctly." }

  const intake = {
    ...asIntake(account.intake),
    ...addressesToIntake(await loadAccountAddresses(supabase, account.id)),
  }
  const fields = accountFields(account)
  const prepared = documents.map((document) => ({
    document,
    result: resolveMappings(document.mappings, intake, fields),
  }))
  const missing = prepared.flatMap((item) => item.result.missing)
  if (missing.length > 0) {
    return { ok: false as const, error: `Missing required values: ${missing.join(", ")}` }
  }

  const { data: connection } = await admin
    .from("signing_connections")
    .select("id, provider, enabled, credentials_ciphertext")
    .eq("id", template.connection_id)
    .maybeSingle()
  if (!connection?.enabled) {
    return { ok: false as const, error: "The signing connection is not enabled." }
  }
  const opened = await openSigningClient(admin, connection)
  if (!opened.client || !opened.credentials) {
    return { ok: false as const, error: opened.error || credentialsKeyMissingMessage() }
  }

  const snapshot = {
    name: template.name,
    documents: prepared.map((item) => ({
      externalTemplateId: item.document.externalTemplateId,
      roleName: item.document.roleName,
      fields: item.result.fields,
    })),
  }

  const { data: request, error: insertError } = await supabase
    .from("signature_requests")
    .insert({
      organization_id: account.organization_id,
      account_id: account.id,
      template_id: template.id,
      connection_id: connection.id,
      provider: connection.provider,
      recipient_name: account.full_name,
      recipient_email: signerEmail,
      status: "creating",
      delivery_status: "pending",
      signing_method: signingMethod,
      archive_status: "not_ready",
      template_snapshot: snapshot as Json,
      created_by: profile.id,
    })
    .select("id")
    .single()

  if (insertError || !request) {
    const message = insertError?.message ?? "Could not start the request."
    if (message.includes("signature_requests_one_creating")) {
      return {
        ok: false as const,
        error: "A signature request is already being created for this account.",
      }
    }
    return { ok: false as const, error: explainError(message) }
  }

  const client = opened.client
  try {
    const sent = await client.send({
      groupName: `${template.name} — ${account.full_name || "Account"}`.slice(0, 120),
      recipientEmail: signerEmail,
      recipientName: account.full_name,
      clientUserId: request.id,
      mode: signingMethod,
      webhookUrl:
        opened.credentials.provider === "docusign" && appUrl().startsWith("https://")
          ? docusignWebhookUrl(connection.id, opened.credentials.webhookSecret)
          : undefined,
      documents: prepared.map((item) => ({
        externalTemplateId: item.document.externalTemplateId,
        documentName: template.name,
        roleName: item.document.roleName,
        fields: item.result.fields,
      })),
    })
    const signingUrl =
      opened.credentials.provider === "docusign" && signingMethod === "portal"
        ? `${appUrl()}/sign/${request.id}`
        : null
    const embeddedInviteId =
      "embeddedInviteId" in sent && typeof sent.embeddedInviteId === "string" ? sent.embeddedInviteId : null

    const now = new Date().toISOString()
    const pendingUpdate = {
      status: "pending",
      signing_method: signingMethod,
      external_id: sent.externalId,
      external_metadata: {
        documentIds: sent.documents.map((document) => document.externalDocumentId),
        documents: sent.documents,
        embeddedInviteId,
      } as Json,
      signing_url: signingUrl,
      delivery_status: "sent",
      last_error: null,
      sent_at: now,
      updated_at: now,
    }
    let { error: updateError } = await admin
      .from("signature_requests")
      .update(pendingUpdate)
      .eq("id", request.id)
    if (updateError) {
      const retry = await admin
        .from("signature_requests")
        .update(pendingUpdate)
        .eq("id", request.id)
      updateError = retry.error
    }
    if (updateError) {
      await admin
        .from("signature_requests")
        .update({
          last_error: explainError(updateError.message),
          updated_at: now,
        })
        .eq("id", request.id)
      revalidateSigning(account.id)
      return { ok: false as const, error: explainError(updateError.message) }
    }

    const { data: earlier } = await admin
      .from("signature_requests")
      .select("id")
      .eq("account_id", account.id)
      .eq("template_id", template.id)
      .eq("status", "pending")
      .neq("id", request.id)

    if ((earlier ?? []).length > 0) {
      await admin
        .from("signature_requests")
        .update({ status: "superseded", updated_at: now })
        .eq("account_id", account.id)
        .eq("template_id", template.id)
        .eq("status", "pending")
        .neq("id", request.id)
    }

    revalidateSigning(account.id)
    return {
      ok: true as const,
      replaced: (earlier ?? []).length > 0,
      warnings: prepared.flatMap((item) => item.result.warnings),
    }
  } catch (error) {
    const partial = error instanceof SignNowPartialError ? error : null
    await admin
      .from("signature_requests")
      .update({
        status: "failed",
        external_id: partial?.groupId ?? null,
        external_metadata: {
          documentIds: (partial?.documents ?? []).map((document) => document.externalDocumentId),
          documents: partial?.documents ?? [],
        } as Json,
        last_error: sanitizeProviderError(error),
        updated_at: new Date().toISOString(),
      })
      .eq("id", request.id)
    revalidateSigning(account.id)
    return { ok: false as const, error: sanitizeProviderError(error) }
  }
}

export async function refreshSignatures(accountId: string) {
  const profile = await getProfile()
  if (!profile) return { ok: false as const, error: "Sign in first." }
  const supabase = await createClient()
  const { data: account } = await supabase
    .from("accounts")
    .select("id")
    .eq("id", accountId)
    .maybeSingle()
  if (!account) return { ok: false as const, error: "Account not found." }

  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }
  await refreshAccountRequests(admin, accountId, true)
  revalidateSigning(accountId)
  return { ok: true as const }
}

export async function refreshSignaturesIfStale(accountId: string) {
  const profile = await getProfile()
  if (!profile) return
  const supabase = await createClient()
  const { data: account } = await supabase
    .from("accounts")
    .select("id")
    .eq("id", accountId)
    .maybeSingle()
  if (!account) return
  const admin = createAdminClient()
  if (!admin) return
  await refreshAccountRequests(admin, accountId, false)
  revalidateSigning(accountId)
}

export async function flushSignature(requestId: string, note: string) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot reset this agreement." }
  }
  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }
  const { data: request } = await admin
    .from("signature_requests")
    .select("id, account_id, status, archive_status")
    .eq("id", requestId)
    .maybeSingle()
  if (!request || request.status !== "signed") {
    return { ok: false as const, error: "Only a signed agreement can be flushed." }
  }
  if (request.archive_status !== "completed") {
    await archiveSignedRequest(admin, request.id)
  }
  const now = new Date().toISOString()
  const { error } = await admin
    .from("signature_requests")
    .update({
      status: "flushed",
      flushed_at: now,
      flush_note: note.trim().slice(0, 500) || null,
      updated_at: now,
    })
    .eq("id", request.id)
    .eq("status", "signed")
  if (error) return { ok: false as const, error: explainError(error.message) }
  revalidateSigning(request.account_id)
  return { ok: true as const }
}

export async function retrySignatureArchive(requestId: string) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot update this request." }
  }
  const supabase = await createClient()
  const { data: request } = await supabase
    .from("signature_requests")
    .select("id, account_id, status")
    .eq("id", requestId)
    .maybeSingle()
  if (!request || (request.status !== "signed" && request.status !== "flushed")) {
    return { ok: false as const, error: "This request is not signed yet." }
  }
  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }
  await archiveSignedRequest(admin, request.id)
  revalidateSigning(request.account_id)
  return { ok: true as const }
}

export async function resendSignatureEmail(requestId: string) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot send this invite." }
  }
  const supabase = await createClient()
  const { data: request } = await supabase
    .from("signature_requests")
    .select(
      "id, account_id, status, provider, external_id, external_metadata, template_snapshot, connection_id, recipient_email, signing_method",
    )
    .eq("id", requestId)
    .maybeSingle()
  if (!request || request.status !== "pending" || !request.external_id) {
    return { ok: false as const, error: "This agreement is not waiting for a signature." }
  }
  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }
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

  try {
    if (opened.client instanceof SignNowClient) {
      await opened.client.useEmailInvite({
        groupId: request.external_id,
        embeddedInviteId: embeddedInviteIdFrom(request.external_metadata),
        email: request.recipient_email,
        subject: agreementNameFrom(request.template_snapshot),
        documents: signingDocuments(request.external_metadata, request.template_snapshot),
      })
    } else if (opened.client instanceof DocuSignClient) {
      await opened.client.resendEmailInvite(request.external_id)
    } else {
      return { ok: false as const, error: "The signing connection is not available." }
    }
  } catch (error) {
    return { ok: false as const, error: sanitizeProviderError(error) }
  }

  const metadata =
    request.external_metadata &&
    typeof request.external_metadata === "object" &&
    !Array.isArray(request.external_metadata)
      ? { ...request.external_metadata, embeddedInviteId: null }
      : { embeddedInviteId: null }
  const { error } = await admin
    .from("signature_requests")
    .update({
      signing_method: "email",
      signing_url: null,
      external_metadata: metadata as Json,
      updated_at: new Date().toISOString(),
    })
    .eq("id", request.id)
    .eq("status", "pending")
  if (error) return { ok: false as const, error: explainError(error.message) }
  revalidateSigning(request.account_id)
  return { ok: true as const, replacedPortal: asSigningMethod(request.signing_method) === "portal" }
}

export type { FieldMapping }

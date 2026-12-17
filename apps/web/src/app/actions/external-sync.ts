"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { saveAccount } from "@/app/actions/accounts"
import { getProfile, canEditSales, isManager } from "@/lib/auth"
import { asIntake, asOptions, explainError } from "@/lib/crm"
import type { Json } from "@/lib/database.types"
import { credentialsKeyMissingMessage, openPayload, sealPayload } from "@/lib/signing/credentials"
import { createClient } from "@/lib/supabase/server"
import { fetchSyncJson } from "@/lib/sync/fetch"
import { applyMappings, extractValues, requestUrl, type SyncSecret, type SyncTarget } from "@/lib/sync/model"
import { profileView, secretFromPayload, type SyncProfileView } from "@/lib/sync/profile"

const pair = z.object({
  key: z.string().max(80),
  value: z.string().max(500),
})

const profileInput = z.object({
  name: z.string().trim().min(1).max(80),
  enabled: z.boolean(),
  method: z.enum(["GET", "POST", "PUT", "PATCH"]),
  urlTemplate: z.string().trim().min(1).max(2000),
  contentType: z.enum(["none", "json", "form"]),
  timeoutMs: z.number().int().min(1000).max(60000),
  headers: z.array(pair).max(20),
  query: z.array(pair).max(20),
  bodyTemplate: z.string().max(8000),
  authType: z.enum(["none", "bearer", "basic", "api-key-header", "api-key-query"]),
  authKeyName: z.string().max(80),
  authUsername: z.string().max(200),
  secret: z.string().max(2000).optional(),
  extractors: z
    .array(
      z.object({
        key: z.string().max(80),
        selector: z.string().max(200),
        fallback: z.string().max(500),
      }),
    )
    .max(40),
  mappings: z
    .array(
      z.object({
        sourceKey: z.string().max(80),
        fieldKey: z.string().max(80),
        overwrite: z.enum(["only_empty", "always"]),
        transform: z.enum(["direct", "trim", "upper", "lower"]),
      }),
    )
    .max(80),
})

export type SyncProfileInput = z.input<typeof profileInput>

const PROFILE_COLUMNS =
  "id, name, enabled, method, url_template, content_type, timeout_ms, headers, query, body_template, auth_type, auth_key_name, auth_username, credentials_ciphertext, extractors, mappings"

export async function saveSyncProfile(verticalId: string, profileId: string | null, input: SyncProfileInput) {
  const manager = await requireManager()
  if (!manager.ok) return manager
  const parsed = profileInput.safeParse(input)
  if (!parsed.success) return { ok: false as const, error: "Check the profile and try again." }
  const draft = parsed.data
  const addressError = templateError(draft.urlTemplate)
  if (addressError) return { ok: false as const, error: addressError }

  const headers = filledPairs(draft.headers)
  const query = filledPairs(draft.query)
  const extractors = draft.extractors
    .map((row) => ({ key: row.key.trim(), selector: row.selector.trim(), fallback: row.fallback.trim() }))
    .filter((row) => row.key && row.selector)
  const extractorKeys = new Set(extractors.map((row) => row.key))
  if (extractorKeys.size !== extractors.length) {
    return { ok: false as const, error: "Each extracted value needs its own name." }
  }

  const supabase = await createClient()
  const { data: fields } = await supabase
    .from("form_fields")
    .select("key, field_type, multiple")
    .eq("vertical_id", verticalId)
  const targets = new Map((fields ?? []).map((field) => [field.key, field]))
  const mappings = draft.mappings
    .map((row) => ({
      sourceKey: row.sourceKey.trim(),
      fieldKey: row.fieldKey.trim(),
      overwrite: row.overwrite,
      transform: row.transform,
    }))
    .filter((row) => row.sourceKey && row.fieldKey)
  for (const mapping of mappings) {
    if (!extractorKeys.has(mapping.sourceKey)) {
      return { ok: false as const, error: "Map a value that this profile extracts." }
    }
    const field = targets.get(mapping.fieldKey)
    if (!field || field.field_type === "address" || field.multiple) {
      return { ok: false as const, error: "Map onto a single-value field on this vertical." }
    }
  }

  const stored = profileId
    ? await supabase
        .from("external_sync_profiles")
        .select("credentials_ciphertext")
        .eq("id", profileId)
        .eq("vertical_id", verticalId)
        .maybeSingle()
    : { data: null, error: null }
  if (profileId && (stored.error || !stored.data)) {
    return { ok: false as const, error: "That profile is not on this vertical." }
  }

  const sealed = sealSecret(draft.authType, draft.secret ?? "", stored.data?.credentials_ciphertext ?? null)
  if (!sealed.ok) return sealed

  const row = {
    name: draft.name,
    enabled: draft.enabled,
    method: draft.method,
    url_template: draft.urlTemplate,
    content_type: draft.contentType,
    timeout_ms: draft.timeoutMs,
    headers: headers as unknown as Json,
    query: query as unknown as Json,
    body_template: draft.bodyTemplate,
    auth_type: draft.authType,
    auth_key_name: draft.authKeyName.trim(),
    auth_username: draft.authUsername.trim(),
    credentials_ciphertext: sealed.ciphertext,
    extractors: extractors as unknown as Json,
    mappings: mappings as unknown as Json,
  }

  const saved = profileId
    ? await supabase.from("external_sync_profiles").update(row).eq("id", profileId).eq("vertical_id", verticalId)
    : await supabase.from("external_sync_profiles").insert({
        ...row,
        organization_id: manager.organizationId,
        vertical_id: verticalId,
        position: await nextPosition(verticalId),
      })
  if (saved.error) return { ok: false as const, error: explainError(saved.error.message) }
  revalidateVertical(verticalId)
  return { ok: true as const }
}

export async function deleteSyncProfile(verticalId: string, profileId: string) {
  const manager = await requireManager()
  if (!manager.ok) return manager
  const supabase = await createClient()
  const { error } = await supabase
    .from("external_sync_profiles")
    .delete()
    .eq("id", profileId)
    .eq("vertical_id", verticalId)
  if (error) return { ok: false as const, error: explainError(error.message) }
  revalidateVertical(verticalId)
  return { ok: true as const }
}

export async function runAccountSync(accountId: string, profileId: string, externalId: string) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot edit accounts." }
  }
  const outsideId = externalId.trim()
  if (!outsideId || outsideId.length > 200) {
    return { ok: false as const, error: "Enter the outside id." }
  }

  const supabase = await createClient()
  const { data: account } = await supabase
    .from("accounts")
    .select("id, organization_id, vertical_id, intake, status_id, assignee_id")
    .eq("id", accountId)
    .maybeSingle()
  if (!account) return { ok: false as const, error: "That account is not available." }

  const { data: stored } = await supabase
    .from("external_sync_profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", profileId)
    .eq("vertical_id", account.vertical_id)
    .eq("enabled", true)
    .maybeSingle()
  if (!stored) return { ok: false as const, error: "That sync profile is not available." }

  const { data: claimed } = await supabase
    .from("external_sync_links")
    .select("account_id")
    .eq("profile_id", profileId)
    .eq("external_id", outsideId)
    .maybeSingle()
  if (claimed && claimed.account_id !== accountId) {
    return { ok: false as const, error: "That outside id is already used on another account." }
  }

  const view = profileView(stored)
  const current = asIntake(account.intake)
  const secret = view.authType === "none" ? null : openSecret(stored.credentials_ciphertext)
  if (view.authType !== "none" && !secret) {
    return { ok: false as const, error: "The saved secret could not be read." }
  }

  const fetched = await fetchSyncJson({
    method: view.method,
    urlTemplate: view.urlTemplate,
    contentType: view.contentType,
    timeoutMs: view.timeoutMs,
    headers: view.headers,
    query: view.query,
    bodyTemplate: view.bodyTemplate,
    authType: view.authType,
    authKeyName: view.authKeyName,
    authUsername: view.authUsername,
    secret,
    externalId: outsideId,
    fields: current,
  })
  if (!fetched.body) return { ok: false as const, error: fetched.error ?? "The source did not respond." }

  const { data: fields } = await supabase
    .from("form_fields")
    .select("key, label, field_type, multiple, options")
    .eq("vertical_id", account.vertical_id)
  const targets: SyncTarget[] = (fields ?? []).map((field) => ({
    key: field.key,
    label: field.label,
    fieldType: field.field_type,
    multiple: field.multiple,
    options: asOptions(field.options),
  }))
  const mapped = applyMappings({
    current,
    extracted: extractValues(fetched.body, view.extractors),
    mappings: view.mappings,
    targets,
  })

  const saved = await saveAccount({
    id: account.id,
    intake: mapped.intake,
    statusId: account.status_id,
    assigneeId: account.assignee_id,
  })
  if (!saved.ok) return saved

  const linked = await supabase.from("external_sync_links").upsert(
    {
      profile_id: profileId,
      account_id: account.id,
      organization_id: account.organization_id,
      external_id: outsideId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "profile_id,account_id" },
  )
  if (linked.error) return { ok: false as const, error: explainError(linked.error.message) }

  revalidatePath(`/accounts/${account.id}`)
  return {
    ok: true as const,
    intake: mapped.intake,
    externalId: outsideId,
    written: mapped.written.map((row) => ({ label: row.label, value: row.value })),
    skipped: mapped.skipped.map((row) => ({ label: row.label, reason: row.reason })),
  }
}

async function requireManager() {
  const profile = await getProfile()
  if (!profile?.organization_id || !isManager(profile.role)) {
    return { ok: false as const, error: "You cannot change these settings." }
  }
  return { ok: true as const, organizationId: profile.organization_id }
}

function templateError(template: string) {
  if (template.includes("{{")) {
    if (template.trim().toLowerCase().startsWith("http://")) return "Use an https address."
    return null
  }
  return requestUrl(template, "sample", {}).error
}

function filledPairs(rows: { key: string; value: string }[]) {
  return rows
    .map((row) => ({ key: row.key.trim(), value: row.value }))
    .filter((row) => row.key)
}

function sealSecret(
  authType: SyncProfileView["authType"],
  secret: string,
  existing: string | null,
): { ok: true; ciphertext: string | null } | { ok: false; error: string } {
  if (authType === "none") return { ok: true, ciphertext: null }
  const typed = secret.trim()
  if (!typed) {
    if (existing) return { ok: true, ciphertext: existing }
    return { ok: false, error: "Add the secret for this profile." }
  }
  const payload: SyncSecret = {
    token: authType === "bearer" ? typed : "",
    password: authType === "basic" ? typed : "",
    keyValue: authType === "api-key-header" || authType === "api-key-query" ? typed : "",
  }
  const ciphertext = sealPayload(payload)
  if (!ciphertext) return { ok: false, error: credentialsKeyMissingMessage() }
  return { ok: true, ciphertext }
}

function openSecret(ciphertext: string | null) {
  if (!ciphertext) return null
  return secretFromPayload(openPayload(ciphertext))
}

async function nextPosition(verticalId: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from("external_sync_profiles")
    .select("position")
    .eq("vertical_id", verticalId)
    .order("position", { ascending: false })
    .limit(1)
  return (data?.[0]?.position ?? -1) + 1
}

function revalidateVertical(verticalId: string) {
  revalidatePath(`/admin/verticals/${verticalId}`)
  revalidatePath("/configuration")
}

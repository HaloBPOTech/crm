"use server"

import { z } from "zod"
import { findApiKey } from "@/lib/api/dispatch"
import { readFormRpc, type FormAccessView } from "@/lib/api/form-access"
import { formConfirmReport, type FormConfirmReport } from "@/lib/api/form-report"
import { asIntake, asOptions, draftProblems } from "@/lib/crm"
import type { Json } from "@/lib/database.types"
import { openPayload } from "@/lib/signing/credentials"
import { fetchSyncJson } from "@/lib/sync/fetch"
import { applyMappings, extractValues, type SyncTarget } from "@/lib/sync/model"
import { profileView, secretFromPayload } from "@/lib/sync/profile"

const addressSchema = z.object({
  addressLine1: z.string(),
  addressLine2: z.string(),
  city: z.string(),
  state: z.string(),
  postalCode: z.string(),
  countryCode: z.string(),
})

const saveSchema = z.object({
  apiKey: z.string(),
  identifier: z.string(),
  accountId: z.uuid(),
  fields: z.record(z.string(), z.union([z.string(), z.boolean(), z.array(z.string()), z.null()])),
  addresses: z.record(z.string(), addressSchema),
})

const contextSchema = z.object({
  externalId: z.string().nullable(),
  profileCount: z.number(),
  profile: z
    .object({
      id: z.string(),
      name: z.string(),
      enabled: z.boolean(),
      method: z.string(),
      url_template: z.string(),
      content_type: z.string(),
      timeout_ms: z.number(),
      headers: z.unknown(),
      query: z.unknown(),
      body_template: z.string(),
      auth_type: z.string(),
      auth_key_name: z.string(),
      auth_username: z.string(),
      credentials_ciphertext: z.string().nullable(),
      extractors: z.unknown(),
      mappings: z.unknown(),
    })
    .nullable(),
  intake: z.record(z.string(), z.unknown()),
  targets: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      fieldType: z.string(),
      multiple: z.boolean(),
      options: z.array(z.string()),
    }),
  ),
})

export async function saveFormView(input: z.input<typeof saveSchema>) {
  const saved = await writeForm(input)
  if (!saved.ok) return saved
  return { ok: true as const, form: saved.form }
}

export async function confirmFormView(input: z.input<typeof saveSchema>): Promise<
  | { ok: true; form: FormAccessView; report: FormConfirmReport }
  | { ok: false; message: string; fields: { field: string; message: string }[] }
> {
  const saved = await writeForm(input)
  if (!saved.ok) return saved

  const found = saved.found
  const { data, error } = await found.admin.rpc("api_form_sync_context", {
    p_key_id: found.keyId,
    p_identifier: saved.identifier,
    p_account: saved.accountId,
  })
  if (error || data === null) {
    return { ok: false, message: "The sync could not be prepared.", fields: [] }
  }
  const contextProblem = contextFailure(data)
  if (contextProblem) return { ok: false, message: contextProblem, fields: [] }

  const context = contextSchema.safeParse(recordBody(data))
  if (!context.success) return { ok: false, message: "The sync could not be prepared.", fields: [] }

  const draft = context.data
  if (draft.profileCount !== 1 || !draft.profile) {
    const syncNote =
      draft.profileCount === 0
        ? "This vertical has no sync profile, so the sync did not run."
        : "This vertical has more than one sync profile, so the sync did not run."
    return {
      ok: true,
      form: saved.form,
      report: formConfirmReport({
        syncOk: false,
        syncNote,
        written: [],
        skipped: [],
        missing: missingFields(saved.form),
      }),
    }
  }

  const outsideId = draft.externalId?.trim() ?? ""
  if (!outsideId) {
    return {
      ok: true,
      form: saved.form,
      report: formConfirmReport({
        syncOk: false,
        syncNote: "No outside id is saved, so the sync did not run.",
        written: [],
        skipped: [],
        missing: missingFields(saved.form),
      }),
    }
  }

  const view = profileView(draft.profile)
  const sealed = draft.profile.credentials_ciphertext
  const secret =
    view.authType === "none" || !sealed ? null : secretFromPayload(openPayload(sealed))
  if (view.authType !== "none" && !secret) {
    return {
      ok: true,
      form: saved.form,
      report: formConfirmReport({
        syncOk: false,
        syncNote: "The saved secret could not be read.",
        written: [],
        skipped: [],
        missing: missingFields(saved.form),
      }),
    }
  }

  const current = asIntake(draft.intake)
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
  if (!fetched.body) {
    return {
      ok: true,
      form: saved.form,
      report: formConfirmReport({
        syncOk: false,
        syncNote: fetched.error ?? "The source did not respond.",
        written: [],
        skipped: [],
        missing: missingFields(saved.form),
      }),
    }
  }

  const targets: SyncTarget[] = draft.targets.map((field) => ({
    key: field.key,
    label: field.label,
    fieldType: field.fieldType,
    multiple: field.multiple,
    options: asOptions(field.options),
  }))
  const mapped = applyMappings({
    current,
    extracted: extractValues(fetched.body, view.extractors),
    mappings: view.mappings,
    targets,
  })

  const synced = await writeForm({
    ...input,
    fields: mapped.intake,
    addresses: input.addresses,
  })
  if (!synced.ok) return synced

  return {
    ok: true,
    form: synced.form,
    report: formConfirmReport({
      syncOk: true,
      syncNote: `Synced from ${view.name}.`,
      written: mapped.written.map((row) => ({ label: row.label, value: row.value })),
      skipped: mapped.skipped.map((row) => ({ label: row.label, reason: row.reason })),
      missing: missingFields(synced.form),
    }),
  }
}

async function writeForm(input: z.input<typeof saveSchema>) {
  const parsed = saveSchema.safeParse(input)
  if (!parsed.success) return { ok: false as const, message: "The form could not be saved.", fields: [] }
  const found = await findApiKey(parsed.data.apiKey)
  if (!found.ok) {
    return {
      ok: false as const,
      message: found.reason === "config" ? "API access is not configured." : "Invalid API key.",
      fields: [],
    }
  }

  const { data, error } = await found.admin.rpc("api_form_save", {
    p_key_id: found.keyId,
    p_identifier: parsed.data.identifier,
    p_account: parsed.data.accountId,
    p_fields: parsed.data.fields as Json,
    p_addresses: parsed.data.addresses as Json,
  })
  if (error || data === null) {
    return { ok: false as const, message: "The form could not be saved.", fields: [] }
  }
  const read = readFormRpc(data, "The form could not be saved.")
  if (!read.ok) return read
  return {
    ok: true as const,
    form: read.form,
    found,
    identifier: parsed.data.identifier,
    accountId: parsed.data.accountId,
  }
}

function missingFields(form: FormAccessView) {
  const fields = form.sections.flatMap((section) =>
    section.fields.map((field) => ({
      key: field.key,
      label: field.label,
      required: field.required,
      fieldType: field.fieldType,
    })),
  )
  return draftProblems(fields, asIntake(form.fields), form.addresses).map((problem) => ({
    key: problem.key,
    label: fields.find((field) => field.key === problem.key)?.label ?? problem.key,
    message: problem.message,
  }))
}

function recordBody(value: Json) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const body = "body" in value ? value.body : null
  return body && typeof body === "object" && !Array.isArray(body) ? body : null
}

function contextFailure(value: Json) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "The sync could not be prepared."
  if (value.status === 200) return null
  const body = value.body
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const detail = body.detail
    if (typeof detail === "string" && detail.trim()) return detail
  }
  return "The sync could not be prepared."
}

"use server"

import { revalidatePath } from "next/cache"
import { canEditSales, getProfile } from "@/lib/auth"
import {
  appUrl,
  asIntake,
  draftProblems,
  explainError,
  promotedColumns,
  type IntakeDraft,
} from "@/lib/crm"
import { asMediaKind } from "@/lib/media"
import { asChargeStatus, asPaidMethod, asPaidVia, type AccountCharge } from "@/lib/payments/money"
import { refreshProcessingCharges } from "@/lib/payments/settle"
import { organizationPaymentMethods } from "@/lib/payments/stripe"
import { createClient } from "@/lib/supabase/server"

export async function deleteAccount(id: string) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot delete accounts." }
  }

  const supabase = await createClient()
  const { data: files } = await supabase
    .from("files")
    .select("storage_path")
    .eq("account_id", id)

  if (files && files.length > 0) {
    await supabase.storage
      .from("account-files")
      .remove(files.map((file) => file.storage_path))
  }

  const { error } = await supabase.from("accounts").delete().eq("id", id)
  if (error) return { ok: false as const, error: explainError(error.message) }

  revalidatePath("/accounts")
  revalidatePath("/")
  return { ok: true as const }
}

export async function listAccounts(verticalId: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("accounts")
    .select(
      "id, full_name, phone, email, state, status_id, assignee_id, vertical_id, updated_at",
    )
    .eq("vertical_id", verticalId)
    .order("updated_at", { ascending: false })

  if (error) return { ok: false as const, error: error.message }
  return { ok: true as const, data: data ?? [] }
}

export async function startDraft(verticalId: string) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot create accounts." }
  }

  const supabase = await createClient()
  const { data: status } = await supabase
    .from("statuses")
    .select("id")
    .eq("vertical_id", verticalId)
    .order("position")
    .limit(1)
    .maybeSingle()

  const { data, error } = await supabase
    .from("account_drafts")
    .insert({
      organization_id: profile.organization_id,
      vertical_id: verticalId,
      status_id: status?.id ?? null,
      created_by: profile.id,
      intake: {},
    })
    .select("id")
    .single()

  if (error || !data) {
    return {
      ok: false as const,
      error: explainError(error?.message ?? "Could not start the draft"),
    }
  }

  return { ok: true as const, data: { id: data.id } }
}

export async function saveDraft(input: {
  id: string
  intake: IntakeDraft
  statusId: string | null
}) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot edit accounts." }
  }

  const supabase = await createClient()
  const { error } = await supabase
    .from("account_drafts")
    .update({
      intake: input.intake,
      status_id: input.statusId,
    })
    .eq("id", input.id)

  if (error) return { ok: false as const, error: explainError(error.message) }
  return { ok: true as const }
}

export async function confirmDraft(id: string) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot create accounts." }
  }

  const supabase = await createClient()
  const { data: draft } = await supabase
    .from("account_drafts")
    .select("*")
    .eq("id", id)
    .maybeSingle()

  if (!draft) return { ok: false as const, error: "That draft is gone." }

  const { data: fields } = await supabase
    .from("form_fields")
    .select("key, label, draft_required")
    .eq("vertical_id", draft.vertical_id)
    .eq("on_draft", true)

  const intake = asIntake(draft.intake)
  const problems = draftProblems(
    (fields ?? []).map((field) => ({
      key: field.key,
      label: field.label,
      required: field.draft_required,
    })),
    intake,
  )
  if (problems.length > 0) {
    return { ok: false as const, error: problems[0]?.message ?? "Fill in the required fields." }
  }

  const promoted = promotedColumns(intake)
  const { data: account, error } = await supabase
    .from("accounts")
    .insert({
      organization_id: draft.organization_id,
      vertical_id: draft.vertical_id,
      status_id: draft.status_id,
      assignee_id: draft.created_by ?? profile.id,
      created_by: draft.created_by ?? profile.id,
      intake,
      ...promoted,
    })
    .select("id")
    .single()

  if (error || !account) {
    return {
      ok: false as const,
      error: explainError(error?.message ?? "Could not create the account"),
    }
  }

  await supabase.from("account_drafts").delete().eq("id", draft.id)
  revalidatePath("/accounts")
  revalidatePath("/")
  return { ok: true as const, data: { id: account.id } }
}

export async function discardDraft(id: string) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot delete this draft." }
  }

  const supabase = await createClient()
  const { error } = await supabase.from("account_drafts").delete().eq("id", id)
  if (error) return { ok: false as const, error: explainError(error.message) }
  return { ok: true as const }
}

export async function getDraftPage(draftId: string) {
  const profile = await getProfile()
  if (!profile) return null

  const supabase = await createClient()
  const { data: draft } = await supabase
    .from("account_drafts")
    .select("*")
    .eq("id", draftId)
    .maybeSingle()

  if (!draft) return null

  const [sections, fields, statuses] = await Promise.all([
    supabase
      .from("form_sections")
      .select("*")
      .eq("vertical_id", draft.vertical_id)
      .order("position"),
    supabase
      .from("form_fields")
      .select("*")
      .eq("vertical_id", draft.vertical_id)
      .eq("on_draft", true)
      .order("position"),
    supabase
      .from("statuses")
      .select("*")
      .eq("vertical_id", draft.vertical_id)
      .order("position"),
  ])

  const draftFields = fields.data ?? []
  const sectionIds = new Set(draftFields.map((field) => field.section_id))

  return {
    canEdit: canEditSales(profile.role),
    draft: {
      ...draft,
      intake: asIntake(draft.intake),
    },
    sections: (sections.data ?? []).filter((section) => sectionIds.has(section.id)),
    fields: draftFields.map((field) => ({ ...field, required: field.draft_required })),
    statuses: statuses.data ?? [],
  }
}

export async function saveAccount(input: {
  id: string
  intake: IntakeDraft
  statusId: string | null
  assigneeId: string | null
}) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot edit accounts." }
  }

  const supabase = await createClient()
  const promoted = promotedColumns(input.intake)
  const { error } = await supabase
    .from("accounts")
    .update({
      intake: input.intake,
      status_id: input.statusId,
      assignee_id: input.assigneeId,
      ...promoted,
    })
    .eq("id", input.id)

  if (error) return { ok: false as const, error: explainError(error.message) }
  return { ok: true as const }
}

const SIGN_IN_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function saveSignInEmail(accountId: string, email: string) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot edit accounts." }
  }

  const trimmed = email.trim().toLowerCase()
  if (trimmed && !SIGN_IN_EMAIL.test(trimmed)) {
    return { ok: false as const, error: "Enter a valid email address." }
  }

  const supabase = await createClient()
  const { error } = await supabase
    .from("accounts")
    .update({ sign_in_email: trimmed || null })
    .eq("id", accountId)

  if (error) {
    if (error.message.includes("accounts_sign_in_email")) {
      return { ok: false as const, error: "Another account already uses that sign-in email." }
    }
    return { ok: false as const, error: explainError(error.message) }
  }

  revalidatePath(`/accounts/${accountId}`)
  return { ok: true as const }
}

export async function getAccountPage(accountId: string) {
  const profile = await getProfile()
  if (!profile) return null

  const supabase = await createClient()
  const { data: account } = await supabase
    .from("accounts")
    .select("*")
    .eq("id", accountId)
    .maybeSingle()

  if (!account) return null

  await refreshProcessingCharges(account.id)

  const [sections, fields, statuses, people, documentTypes, files, links, signingTemplates, signatureRequests, charges] =
    await Promise.all([
      supabase
        .from("form_sections")
        .select("*")
        .eq("vertical_id", account.vertical_id)
        .order("position"),
      supabase
        .from("form_fields")
        .select("*")
        .eq("vertical_id", account.vertical_id)
        .order("position"),
      supabase
        .from("statuses")
        .select("*")
        .eq("vertical_id", account.vertical_id)
        .order("position"),
      supabase.from("profiles").select("id, full_name, role").order("full_name"),
      supabase
        .from("document_types")
        .select("*")
        .eq("vertical_id", account.vertical_id)
        .order("position"),
      supabase
        .from("files")
        .select("*")
        .eq("account_id", account.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("upload_sessions")
        .select("id, token, recipient_email, expires_at, created_at")
        .eq("account_id", account.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("signing_templates")
        .select("id, name")
        .eq("vertical_id", account.vertical_id)
        .eq("enabled", true)
        .order("name"),
      supabase
        .from("signature_requests")
        .select(
          "id, template_id, recipient_name, recipient_email, status, delivery_status, archive_status, signing_url, created_at, signed_at, flushed_at, flush_note, last_error, template_snapshot",
        )
        .eq("account_id", account.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("account_charges")
        .select("id, label, amount_cents, status, due_on, created_at, paid_at, paid_via, paid_method, paid_note")
        .eq("account_id", account.id)
        .order("created_at", { ascending: false }),
    ])

  const fileRows = files.data ?? []
  const fileIds = fileRows.map((file) => file.id)
  const assignments = fileIds.length
    ? await supabase
        .from("file_assignments")
        .select("file_id, document_type_id")
        .in("file_id", fileIds)
    : { data: [] as { file_id: string; document_type_id: string }[] }

  const previewByIndex: (string | null)[] = []
  if (fileRows.length > 0) {
    const signed = await supabase.storage
      .from("account-files")
      .createSignedUrls(
        fileRows.map((file) => file.storage_path),
        60 * 60,
      )
    const signedRows = signed.data ?? []
    for (let index = 0; index < fileRows.length; index++) {
      previewByIndex[index] = signedRows[index]?.signedUrl || null
    }
  }

  const liveLink = (links.data ?? []).find(
    (link) => new Date(link.expires_at).getTime() > Date.now(),
  )

  return {
    canEdit: canEditSales(profile.role),
    account: {
      ...account,
      intake: asIntake(account.intake),
    },
    sections: sections.data ?? [],
    fields: fields.data ?? [],
    statuses: statuses.data ?? [],
    people: people.data ?? [],
    documentTypes: (documentTypes.data ?? []).map((type) => ({
      id: type.id,
      label: type.label,
      required: type.required,
      min_count: type.min_count,
      max_count: type.max_count,
      media_kind: asMediaKind(type.media_kind),
      position: type.position,
    })),
    files: fileRows.map((file, index) => ({
      id: file.id,
      file_name: file.file_name,
      mime_type: file.mime_type,
      size_bytes: file.size_bytes,
      created_at: file.created_at,
      purpose: file.purpose === "signature" ? ("signature" as const) : ("media" as const),
      preview_url: previewByIndex[index] ?? null,
      signature_request_id: file.signature_request_id,
    })),
    signatureRequests: (signatureRequests.data ?? []).map((request) => {
      const snapshot = request.template_snapshot
      const templateName =
        snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) && typeof snapshot.name === "string"
          ? snapshot.name
          : "Agreement"
      return {
        id: request.id,
        templateId: request.template_id,
        templateName,
        recipientName: request.recipient_name,
        recipientEmail: request.recipient_email,
        status: request.status,
        deliveryStatus: request.delivery_status,
        archiveStatus: request.archive_status,
        signingUrl: canEditSales(profile.role) ? request.signing_url : null,
        createdAt: request.created_at,
        signedAt: request.signed_at,
        flushedAt: request.flushed_at,
        flushNote: request.flush_note,
        lastError: request.last_error,
      }
    }),
    signingTemplates: signingTemplates.data ?? [],
    charges: (charges.data ?? []).map(
      (charge): AccountCharge => ({
        id: charge.id,
        label: charge.label,
        amountCents: charge.amount_cents,
        status: asChargeStatus(charge.status),
        dueOn: charge.due_on,
        createdAt: charge.created_at,
        paidAt: charge.paid_at,
        paidVia: asPaidVia(charge.paid_via),
        paidMethod: asPaidMethod(charge.paid_method),
        paidNote: charge.paid_note,
      }),
    ),
    paymentMethods: await organizationPaymentMethods(account.organization_id),
    assignments: assignments.data ?? [],
    uploadLink: liveLink ? { url: `${appUrl()}/upload/${liveLink.token}` } : null,
  }
}

export async function reportRows() {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("accounts")
    .select("id, vertical_id, status_id, assignee_id")

  if (error) return { ok: false as const, error: error.message }
  return { ok: true as const, data: data ?? [] }
}

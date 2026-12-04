"use server"

import { revalidatePath } from "next/cache"
import { canEditSales, getProfile } from "@/lib/auth"
import {
  asIntake,
  draftProblems,
  explainError,
  promotedColumns,
  type IntakeDraft,
} from "@/lib/crm"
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

  const [sections, fields, statuses, people, documentTypes, files, links] =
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
    ])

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
    documentTypes: documentTypes.data ?? [],
    files: files.data ?? [],
    links: links.data ?? [],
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

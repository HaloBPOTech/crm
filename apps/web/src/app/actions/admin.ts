"use server"

import { revalidatePath } from "next/cache"
import { randomBytes } from "crypto"
import { getProfile, isManager } from "@/lib/auth"
import {
  appUrl,
  explainError,
  fieldKeyFromLabel,
  slugify,
} from "@/lib/crm"
import type { FieldType, Json, UserRole } from "@/lib/database.types"
import { createAdminClient, serviceRoleMissingMessage } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

async function requireManager() {
  const profile = await getProfile()
  if (!profile || !isManager(profile.role)) {
    return { profile: null, error: "You cannot change these settings." }
  }
  return { profile, error: null }
}

export async function createVertical(name: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }

  const supabase = await createClient()
  const trimmed = name.trim()
  if (!trimmed) return { ok: false as const, error: "Name the vertical." }

  const { count } = await supabase
    .from("verticals")
    .select("id", { count: "exact", head: true })

  const { data: vertical, error: insertError } = await supabase
    .from("verticals")
    .insert({
      organization_id: profile.organization_id,
      name: trimmed,
      slug: slugify(trimmed),
      position: count ?? 0,
    })
    .select("id")
    .single()

  if (insertError || !vertical) {
    return {
      ok: false as const,
      error: explainError(insertError?.message ?? "Could not create the vertical"),
    }
  }

  await supabase.from("statuses").insert([
    {
      organization_id: profile.organization_id,
      vertical_id: vertical.id,
      label: "New",
      position: 0,
      is_closed: false,
    },
    {
      organization_id: profile.organization_id,
      vertical_id: vertical.id,
      label: "In progress",
      position: 1,
      is_closed: false,
    },
    {
      organization_id: profile.organization_id,
      vertical_id: vertical.id,
      label: "Closed",
      position: 2,
      is_closed: true,
    },
  ])

  const { data: section } = await supabase
    .from("form_sections")
    .insert({
      organization_id: profile.organization_id,
      vertical_id: vertical.id,
      title: "Contact",
      position: 0,
    })
    .select("id")
    .single()

  if (section) {
    await supabase.from("form_fields").insert([
      {
        organization_id: profile.organization_id,
        vertical_id: vertical.id,
        section_id: section.id,
        key: "full_name",
        label: "Full name",
        field_type: "text",
        required: true,
        on_draft: true,
        draft_required: true,
        options: [],
        position: 0,
      },
      {
        organization_id: profile.organization_id,
        vertical_id: vertical.id,
        section_id: section.id,
        key: "phone",
        label: "Phone",
        field_type: "phone",
        required: false,
        on_draft: true,
        options: [],
        position: 1,
      },
      {
        organization_id: profile.organization_id,
        vertical_id: vertical.id,
        section_id: section.id,
        key: "email",
        label: "Email",
        field_type: "email",
        required: false,
        on_draft: true,
        options: [],
        position: 2,
      },
    ])
  }

  revalidatePath("/admin")
  revalidatePath("/admin/verticals")
  return { ok: true as const, data: { id: vertical.id } }
}

export async function renameVertical(id: string, name: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const trimmed = name.trim()
  if (!trimmed) return { ok: false as const, error: "Name the vertical." }

  const supabase = await createClient()
  const { error: updateError } = await supabase
    .from("verticals")
    .update({ name: trimmed, slug: slugify(trimmed) })
    .eq("id", id)

  if (updateError) {
    return { ok: false as const, error: explainError(updateError.message) }
  }
  revalidatePath("/admin")
  revalidatePath("/admin/verticals")
  return { ok: true as const }
}

export async function addStatus(verticalId: string, label: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const trimmed = label.trim()
  if (!trimmed) return { ok: false as const, error: "Name the status." }

  const supabase = await createClient()
  const { count } = await supabase
    .from("statuses")
    .select("id", { count: "exact", head: true })
    .eq("vertical_id", verticalId)

  const { error: insertError } = await supabase.from("statuses").insert({
    organization_id: profile.organization_id,
    vertical_id: verticalId,
    label: trimmed,
    position: count ?? 0,
    is_closed: false,
  })

  if (insertError) {
    return { ok: false as const, error: explainError(insertError.message) }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const }
}

export async function updateStatus(
  id: string,
  verticalId: string,
  patch: { label?: string; isClosed?: boolean },
) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }

  const supabase = await createClient()
  const { error: updateError } = await supabase
    .from("statuses")
    .update({
      ...(patch.label !== undefined ? { label: patch.label.trim() } : {}),
      ...(patch.isClosed !== undefined ? { is_closed: patch.isClosed } : {}),
    })
    .eq("id", id)

  if (updateError) {
    return { ok: false as const, error: explainError(updateError.message) }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const }
}

export async function deleteStatus(id: string, verticalId: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: deleteError } = await supabase.from("statuses").delete().eq("id", id)
  if (deleteError) {
    return { ok: false as const, error: explainError(deleteError.message) }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const }
}

export async function reorderFields(verticalId: string, sectionId: string, orderedIds: string[]) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  for (const [position, id] of orderedIds.entries()) {
    const { error: updateError } = await supabase
      .from("form_fields")
      .update({ position })
      .eq("id", id)
      .eq("vertical_id", verticalId)
      .eq("section_id", sectionId)
    if (updateError) {
      return { ok: false as const, error: explainError(updateError.message) }
    }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const }
}

export async function reorderStatuses(verticalId: string, orderedIds: string[]) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  for (const [position, id] of orderedIds.entries()) {
    const { error: updateError } = await supabase
      .from("statuses")
      .update({ position })
      .eq("id", id)
      .eq("vertical_id", verticalId)
    if (updateError) {
      return { ok: false as const, error: explainError(updateError.message) }
    }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const }
}

export async function addSection(verticalId: string, title: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const trimmed = title.trim()
  if (!trimmed) return { ok: false as const, error: "Name the section." }

  const supabase = await createClient()
  const { count } = await supabase
    .from("form_sections")
    .select("id", { count: "exact", head: true })
    .eq("vertical_id", verticalId)

  const { data, error: insertError } = await supabase
    .from("form_sections")
    .insert({
      organization_id: profile.organization_id,
      vertical_id: verticalId,
      title: trimmed,
      position: count ?? 0,
    })
    .select("id")
    .single()
  if (insertError || !data) {
    return { ok: false as const, error: explainError(insertError?.message ?? "Could not add the section.") }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const, id: data.id }
}

export async function renameSection(id: string, verticalId: string, title: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const trimmed = title.trim()
  if (!trimmed) return { ok: false as const, error: "Name the section." }
  const supabase = await createClient()
  const { error: updateError } = await supabase
    .from("form_sections")
    .update({ title: trimmed })
    .eq("id", id)
  if (updateError) {
    return { ok: false as const, error: explainError(updateError.message) }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const }
}

export async function deleteSection(id: string, verticalId: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: deleteError } = await supabase
    .from("form_sections")
    .delete()
    .eq("id", id)
  if (deleteError) {
    return { ok: false as const, error: explainError(deleteError.message) }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const }
}

export async function addField(input: {
  verticalId: string
  sectionId: string
  label: string
  fieldType: FieldType
  required: boolean
  onDraft: boolean
  draftRequired: boolean
  multiple: boolean
  options: string[]
}) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const label = input.label.trim()
  if (!label) return { ok: false as const, error: "Name the field." }

  const supabase = await createClient()
  const { data: existing } = await supabase
    .from("form_fields")
    .select("key")
    .eq("vertical_id", input.verticalId)

  const used = new Set((existing ?? []).map((field) => field.key))
  let key = fieldKeyFromLabel(label)
  let suffix = 2
  while (used.has(key)) {
    key = `${fieldKeyFromLabel(label)}_${suffix}`
    suffix += 1
  }

  const { count } = await supabase
    .from("form_fields")
    .select("id", { count: "exact", head: true })
    .eq("section_id", input.sectionId)

  const { data, error: insertError } = await supabase
    .from("form_fields")
    .insert({
      organization_id: profile.organization_id,
      vertical_id: input.verticalId,
      section_id: input.sectionId,
      key,
      label,
      field_type: input.fieldType,
      required: input.required,
      on_draft: input.draftRequired || input.onDraft,
      draft_required: input.draftRequired,
      multiple: input.fieldType === "select" ? input.multiple : false,
      options: input.fieldType === "select" ? input.options : [],
      position: count ?? 0,
    })
    .select("id")
    .single()

  if (insertError || !data) {
    return { ok: false as const, error: explainError(insertError?.message ?? "Could not add the field.") }
  }
  revalidateVerticalEditor(input.verticalId)
  return { ok: true as const, id: data.id }
}

type RestoredField = {
  id: string
  sectionId: string
  key: string
  label: string
  fieldType: FieldType
  required: boolean
  multiple: boolean
  onDraft: boolean
  draftRequired: boolean
  options: Json
  position: number
}

export async function restoreField(verticalId: string, field: RestoredField) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: insertError } = await supabase.from("form_fields").insert({
    id: field.id,
    organization_id: profile.organization_id,
    vertical_id: verticalId,
    section_id: field.sectionId,
    key: field.key,
    label: field.label,
    field_type: field.fieldType,
    required: field.required,
    multiple: field.multiple,
    on_draft: field.onDraft,
    draft_required: field.draftRequired,
    options: field.options,
    position: field.position,
  })
  if (insertError) {
    return { ok: false as const, error: explainError(insertError.message) }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const }
}

export async function restoreSection(
  verticalId: string,
  section: { id: string; title: string; position: number },
  sectionFields: RestoredField[],
) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: insertError } = await supabase.from("form_sections").insert({
    id: section.id,
    organization_id: profile.organization_id,
    vertical_id: verticalId,
    title: section.title,
    position: section.position,
  })
  if (insertError) {
    return { ok: false as const, error: explainError(insertError.message) }
  }
  if (sectionFields.length > 0) {
    const { error: fieldsError } = await supabase.from("form_fields").insert(
      sectionFields.map((field) => ({
        id: field.id,
        organization_id: profile.organization_id,
        vertical_id: verticalId,
        section_id: field.sectionId,
        key: field.key,
        label: field.label,
        field_type: field.fieldType,
        required: field.required,
        multiple: field.multiple,
        on_draft: field.onDraft,
        draft_required: field.draftRequired,
        options: field.options,
        position: field.position,
      })),
    )
    if (fieldsError) {
      await supabase.from("form_sections").delete().eq("id", section.id)
      return { ok: false as const, error: explainError(fieldsError.message) }
    }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const }
}

export async function updateField(
  id: string,
  verticalId: string,
  patch: {
    label?: string
    required?: boolean
    onDraft?: boolean
    draftRequired?: boolean
    multiple?: boolean
    options?: string[]
    fieldType?: FieldType
  },
) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: updateError } = await supabase
    .from("form_fields")
    .update({
      ...(patch.label !== undefined ? { label: patch.label.trim() } : {}),
      ...(patch.required !== undefined ? { required: patch.required } : {}),
      ...(patch.onDraft !== undefined ? { on_draft: patch.onDraft } : {}),
      ...(patch.draftRequired !== undefined ? { draft_required: patch.draftRequired } : {}),
      ...(patch.multiple !== undefined ? { multiple: patch.multiple } : {}),
      ...(patch.options !== undefined ? { options: patch.options } : {}),
      ...(patch.fieldType !== undefined ? { field_type: patch.fieldType } : {}),
    })
    .eq("id", id)
  if (updateError) {
    return { ok: false as const, error: explainError(updateError.message) }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const }
}

export async function deleteField(id: string, verticalId: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: deleteError } = await supabase.from("form_fields").delete().eq("id", id)
  if (deleteError) {
    return { ok: false as const, error: explainError(deleteError.message) }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const }
}

export async function addDocumentType(verticalId: string, label: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const trimmed = label.trim()
  if (!trimmed) return { ok: false as const, error: "Name the document." }
  const supabase = await createClient()
  const { count } = await supabase
    .from("document_types")
    .select("id", { count: "exact", head: true })
    .eq("vertical_id", verticalId)
  const { error: insertError } = await supabase.from("document_types").insert({
    organization_id: profile.organization_id,
    vertical_id: verticalId,
    label: trimmed,
    position: count ?? 0,
    required: false,
  })
  if (insertError) {
    return { ok: false as const, error: explainError(insertError.message) }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const }
}

export async function updateDocumentType(
  id: string,
  verticalId: string,
  patch: { label?: string; required?: boolean },
) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: updateError } = await supabase
    .from("document_types")
    .update({
      ...(patch.label !== undefined ? { label: patch.label.trim() } : {}),
      ...(patch.required !== undefined ? { required: patch.required } : {}),
    })
    .eq("id", id)
  if (updateError) {
    return { ok: false as const, error: explainError(updateError.message) }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const }
}

export async function deleteDocumentType(id: string, verticalId: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: deleteError } = await supabase
    .from("document_types")
    .delete()
    .eq("id", id)
  if (deleteError) {
    return { ok: false as const, error: explainError(deleteError.message) }
  }
  revalidateVerticalEditor(verticalId)
  return { ok: true as const }
}

export async function addTier(name: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const trimmed = name.trim()
  if (!trimmed) return { ok: false as const, error: "Name the tier." }
  const supabase = await createClient()
  const { data: tiers } = await supabase
    .from("sales_tiers")
    .select("rank")
    .order("rank", { ascending: false })
    .limit(1)
  const nextRank = (tiers?.[0]?.rank ?? 0) + 1
  const { error: insertError } = await supabase.from("sales_tiers").insert({
    organization_id: profile.organization_id,
    name: trimmed,
    rank: nextRank,
  })
  if (insertError) {
    return { ok: false as const, error: explainError(insertError.message) }
  }
  revalidatePath("/admin/tiers")
  return { ok: true as const }
}

export async function renameTier(id: string, name: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const trimmed = name.trim()
  if (!trimmed) return { ok: false as const, error: "Name the tier." }
  const supabase = await createClient()
  const { error: updateError } = await supabase
    .from("sales_tiers")
    .update({ name: trimmed })
    .eq("id", id)
  if (updateError) {
    return { ok: false as const, error: explainError(updateError.message) }
  }
  revalidatePath("/admin/tiers")
  return { ok: true as const }
}

export async function deleteTier(id: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { count } = await supabase
    .from("sales_tiers")
    .select("id", { count: "exact", head: true })
  if ((count ?? 0) <= 1) {
    return { ok: false as const, error: "Keep at least one tier." }
  }
  const { error: deleteError } = await supabase.from("sales_tiers").delete().eq("id", id)
  if (deleteError) {
    return { ok: false as const, error: explainError(deleteError.message) }
  }
  revalidatePath("/admin/tiers")
  return { ok: true as const }
}

export async function reorderTiers(orderedIds: string[]) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: rpcError } = await supabase.rpc("reorder_sales_tiers", {
    ordered_ids: orderedIds,
  })
  if (rpcError) return { ok: false as const, error: explainError(rpcError.message) }
  revalidatePath("/admin/tiers")
  return { ok: true as const }
}

export async function saveTeamMember(input: {
  id?: string
  fullName: string
  email: string
  password?: string
  role: UserRole
  salesTierId: string | null
  reportsTo: string | null
  verticalIds: string[]
}) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }

  if (input.role === "super_admin" && profile.role !== "super_admin") {
    return { ok: false as const, error: "Only a super admin can assign that role." }
  }

  const fullName = input.fullName.trim()
  const email = input.email.trim().toLowerCase()
  if (!fullName || !email) {
    return { ok: false as const, error: "Name and email are required." }
  }
  if (input.role === "sales" && input.verticalIds.length === 0) {
    return { ok: false as const, error: "Give this person at least one vertical." }
  }

  const supabase = await createClient()
  let userId = input.id

  if (!userId) {
    const admin = createAdminClient()
    if (!admin) return { ok: false as const, error: serviceRoleMissingMessage() }
    if (!input.password || input.password.length < 8) {
      return { ok: false as const, error: "Use a password of at least 8 characters." }
    }
    const { data, error: createError } = await admin.auth.admin.createUser({
      email,
      password: input.password,
      email_confirm: true,
    })
    if (createError || !data.user) {
      return {
        ok: false as const,
        error: createError?.message ?? "Could not create the login.",
      }
    }
    userId = data.user.id
    const { error: insertError } = await supabase.from("profiles").insert({
      id: userId,
      organization_id: profile.organization_id,
      email,
      full_name: fullName,
      role: input.role,
      sales_tier_id: input.role === "sales" ? input.salesTierId : null,
      reports_to: input.role === "sales" ? input.reportsTo : null,
    })
    if (insertError) {
      await admin.auth.admin.deleteUser(userId)
      return { ok: false as const, error: explainError(insertError.message) }
    }
  } else {
    if (input.password) {
      const admin = createAdminClient()
      if (!admin) return { ok: false as const, error: serviceRoleMissingMessage() }
      if (input.password.length < 8) {
        return { ok: false as const, error: "Use a password of at least 8 characters." }
      }
      const { error: passwordError } = await admin.auth.admin.updateUserById(userId, {
        password: input.password,
      })
      if (passwordError) {
        return { ok: false as const, error: passwordError.message }
      }
    }

    const { error: updateError } = await supabase
      .from("profiles")
      .update({
        full_name: fullName,
        email,
        role: input.role,
        sales_tier_id: input.role === "sales" ? input.salesTierId : null,
        reports_to: input.role === "sales" ? input.reportsTo : null,
      })
      .eq("id", userId)
    if (updateError) {
      return { ok: false as const, error: explainError(updateError.message) }
    }
  }

  const { error: clearError } = await supabase
    .from("vertical_members")
    .delete()
    .eq("profile_id", userId)
  if (clearError) {
    return { ok: false as const, error: explainError(clearError.message) }
  }

  if (input.verticalIds.length > 0) {
    const { error: memberError } = await supabase.from("vertical_members").insert(
      input.verticalIds.map((verticalId) => ({
        vertical_id: verticalId,
        profile_id: userId,
      })),
    )
    if (memberError) {
      return { ok: false as const, error: explainError(memberError.message) }
    }
  }

  revalidatePath("/admin/team")
  revalidatePath("/admin/users")
  revalidatePath("/admin/users/chart")
  revalidatePath("/org-chart")
  return { ok: true as const }
}

export async function deleteTeamMember(id: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  if (id === profile.id) {
    return { ok: false as const, error: "You cannot remove yourself." }
  }

  const supabase = await createClient()
  const { error: deleteError } = await supabase.from("profiles").delete().eq("id", id)
  if (deleteError) {
    return { ok: false as const, error: explainError(deleteError.message) }
  }

  const admin = createAdminClient()
  if (admin) await admin.auth.admin.deleteUser(id)

  revalidatePath("/admin/team")
  revalidatePath("/admin/users")
  revalidatePath("/admin/users/chart")
  revalidatePath("/org-chart")
  return { ok: true as const }
}

export async function createUploadLink(accountId: string, recipientEmail: string) {
  const profile = await getProfile()
  if (!profile) return { ok: false as const, error: "Sign in first." }

  const supabase = await createClient()
  const { data: account } = await supabase
    .from("accounts")
    .select("id, organization_id, full_name")
    .eq("id", accountId)
    .maybeSingle()
  if (!account) return { ok: false as const, error: "Account not found." }

  const token = randomBytes(24).toString("hex")
  const expires = new Date()
  expires.setDate(expires.getDate() + 30)
  const email = recipientEmail.trim().toLowerCase()

  const { error } = await supabase.from("upload_sessions").insert({
    organization_id: account.organization_id,
    account_id: account.id,
    token,
    recipient_email: email || null,
    expires_at: expires.toISOString(),
    created_by: profile.id,
  })
  if (error) return { ok: false as const, error: explainError(error.message) }

  const url = `${appUrl()}/upload/${token}`
  let emailed = false
  let emailError: string | null = null

  if (email && process.env.RESEND_API_KEY) {
    const { Resend } = await import("resend")
    const resend = new Resend(process.env.RESEND_API_KEY)
    const { error: sendError } = await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL || "Solar Exit <onboarding@resend.dev>",
      to: email,
      subject: "Upload your documents",
      text: `Upload the documents for ${account.full_name || "your account"} here:\n\n${url}\n\nThis link expires in 30 days.`,
    })
    emailed = !sendError
    emailError = sendError?.message ?? null
  }

  revalidatePath(`/accounts/${accountId}`)
  return {
    ok: true as const,
    data: { url, emailed, emailError },
  }
}

function cleanHex(value: string) {
  const hex = value.trim()
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return null
  return hex.toLowerCase()
}

function revalidateVerticalEditor(verticalId: string) {
  revalidatePath(`/admin/verticals/${verticalId}`)
  revalidatePath("/configuration")
}

function revalidateVertical(verticalId: string) {
  revalidateVerticalEditor(verticalId)
  revalidatePath("/admin/tiers")
  revalidatePath("/admin/users/chart")
  revalidatePath("/org-chart")
}

export async function createVerticalColor(verticalId: string, name: string, color: string) {
  const { profile, error } = await requireManager()
  if (!profile?.organization_id) return { ok: false as const, error: error ?? "Finish setup first." }
  const trimmed = name.trim()
  const hex = cleanHex(color)
  if (!trimmed) return { ok: false as const, error: "Name the color." }
  if (!hex) return { ok: false as const, error: "Pick a color." }
  const supabase = await createClient()
  const { data: existing } = await supabase
    .from("vertical_colors")
    .select("position")
    .eq("vertical_id", verticalId)
    .order("position", { ascending: false })
    .limit(1)
  const { data, error: insertError } = await supabase
    .from("vertical_colors")
    .insert({
      organization_id: profile.organization_id,
      vertical_id: verticalId,
      name: trimmed,
      color: hex,
      position: (existing?.[0]?.position ?? -1) + 1,
    })
    .select("id")
    .single()
  if (insertError || !data) {
    return { ok: false as const, error: explainError(insertError?.message ?? "Could not save the color.") }
  }
  revalidateVertical(verticalId)
  return { ok: true as const, data: { id: data.id } }
}

export async function updateVerticalColor(id: string, verticalId: string, color: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const hex = cleanHex(color)
  if (!hex) return { ok: false as const, error: "Pick a color." }
  const supabase = await createClient()
  const { error: updateError } = await supabase
    .from("vertical_colors")
    .update({ color: hex })
    .eq("id", id)
  if (updateError) return { ok: false as const, error: explainError(updateError.message) }
  revalidateVertical(verticalId)
  return { ok: true as const }
}

export async function deleteVerticalColor(id: string, verticalId: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: deleteError } = await supabase.from("vertical_colors").delete().eq("id", id)
  if (deleteError) return { ok: false as const, error: explainError(deleteError.message) }
  revalidateVertical(verticalId)
  return { ok: true as const }
}

export async function setTierColor(tierId: string, colorId: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: updateError } = await supabase
    .from("sales_tiers")
    .update({ color_id: colorId })
    .eq("id", tierId)
  if (updateError) return { ok: false as const, error: explainError(updateError.message) }
  revalidatePath("/admin/tiers")
  revalidatePath("/admin/users/chart")
  revalidatePath("/org-chart")
  return { ok: true as const }
}

export async function createVerticalList(verticalId: string, name: string) {
  const { profile, error } = await requireManager()
  if (!profile?.organization_id) return { ok: false as const, error: error ?? "Finish setup first." }
  const trimmed = name.trim()
  if (!trimmed) return { ok: false as const, error: "Name the list." }
  const supabase = await createClient()
  const { data: existing } = await supabase
    .from("vertical_lists")
    .select("position")
    .eq("vertical_id", verticalId)
    .order("position", { ascending: false })
    .limit(1)
  const { error: insertError } = await supabase.from("vertical_lists").insert({
    organization_id: profile.organization_id,
    vertical_id: verticalId,
    name: trimmed,
    position: (existing?.[0]?.position ?? -1) + 1,
  })
  if (insertError) return { ok: false as const, error: explainError(insertError.message) }
  revalidateVertical(verticalId)
  return { ok: true as const }
}

export async function deleteVerticalList(id: string, verticalId: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: deleteError } = await supabase.from("vertical_lists").delete().eq("id", id)
  if (deleteError) return { ok: false as const, error: explainError(deleteError.message) }
  revalidateVertical(verticalId)
  return { ok: true as const }
}

export async function addListValue(listId: string, verticalId: string, value: string) {
  const { profile, error } = await requireManager()
  if (!profile?.organization_id) return { ok: false as const, error: error ?? "Finish setup first." }
  const trimmed = value.trim()
  if (!trimmed) return { ok: false as const, error: "Enter a value." }
  const supabase = await createClient()
  const { data: existing } = await supabase
    .from("vertical_list_values")
    .select("position")
    .eq("list_id", listId)
    .order("position", { ascending: false })
    .limit(1)
  const { error: insertError } = await supabase.from("vertical_list_values").insert({
    organization_id: profile.organization_id,
    vertical_id: verticalId,
    list_id: listId,
    value: trimmed,
    position: (existing?.[0]?.position ?? -1) + 1,
  })
  if (insertError) return { ok: false as const, error: explainError(insertError.message) }
  revalidateVertical(verticalId)
  return { ok: true as const }
}

export async function deleteListValue(id: string, verticalId: string) {
  const { profile, error } = await requireManager()
  if (!profile) return { ok: false as const, error }
  const supabase = await createClient()
  const { error: deleteError } = await supabase.from("vertical_list_values").delete().eq("id", id)
  if (deleteError) return { ok: false as const, error: explainError(deleteError.message) }
  revalidateVertical(verticalId)
  return { ok: true as const }
}

"use server"

import { revalidatePath } from "next/cache"
import { randomUUID } from "crypto"
import { canEditSales, getProfile } from "@/lib/auth"
import { explainError } from "@/lib/crm"
import { createAdminClient, serviceRoleMissingMessage } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

function safeName(name: string) {
  const cleaned = name.replace(/[^\w.\-]+/g, "_")
  return cleaned.slice(0, 120) || "file"
}

export async function uploadAccountFile(formData: FormData) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot add documents." }
  }

  const accountId = String(formData.get("accountId") || "")
  const documentTypeId = String(formData.get("documentTypeId") || "") || null
  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false as const, error: "Choose a file." }
  }
  if (file.size > 50 * 1024 * 1024) {
    return { ok: false as const, error: "Files need to be 50MB or smaller." }
  }

  const supabase = await createClient()
  const { data: account } = await supabase
    .from("accounts")
    .select("id, organization_id")
    .eq("id", accountId)
    .maybeSingle()
  if (!account) return { ok: false as const, error: "Account not found." }

  const path = `${account.organization_id}/${account.id}/${randomUUID()}-${safeName(file.name)}`
  const bytes = Buffer.from(await file.arrayBuffer())
  const { error: uploadError } = await supabase.storage
    .from("account-files")
    .upload(path, bytes, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
    })
  if (uploadError) return { ok: false as const, error: uploadError.message }

  const { error } = await supabase.from("files").insert({
    organization_id: account.organization_id,
    account_id: account.id,
    document_type_id: documentTypeId,
    storage_path: path,
    file_name: file.name,
    mime_type: file.type || null,
    size_bytes: file.size,
    uploaded_by: profile.id,
  })
  if (error) {
    await supabase.storage.from("account-files").remove([path])
    return { ok: false as const, error: explainError(error.message) }
  }

  revalidatePath(`/accounts/${accountId}`)
  return { ok: true as const }
}

export async function deleteAccountFile(fileId: string, accountId: string) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot remove documents." }
  }
  const supabase = await createClient()
  const { data: file } = await supabase
    .from("files")
    .select("storage_path")
    .eq("id", fileId)
    .maybeSingle()
  if (!file) return { ok: false as const, error: "File not found." }

  const { error } = await supabase.from("files").delete().eq("id", fileId)
  if (error) return { ok: false as const, error: explainError(error.message) }
  await supabase.storage.from("account-files").remove([file.storage_path])
  revalidatePath(`/accounts/${accountId}`)
  return { ok: true as const }
}

export async function fileDownloadUrl(fileId: string) {
  const supabase = await createClient()
  const { data: file } = await supabase
    .from("files")
    .select("storage_path")
    .eq("id", fileId)
    .maybeSingle()
  if (!file) return { ok: false as const, error: "File not found." }

  const { data, error } = await supabase.storage
    .from("account-files")
    .createSignedUrl(file.storage_path, 60 * 10)
  if (error || !data) {
    return { ok: false as const, error: error?.message ?? "Could not open the file." }
  }
  return { ok: true as const, data: { url: data.signedUrl } }
}

export async function uploadWithToken(formData: FormData) {
  const token = String(formData.get("token") || "")
  const documentTypeId = String(formData.get("documentTypeId") || "") || null
  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false as const, error: "Choose a file." }
  }
  if (file.size > 50 * 1024 * 1024) {
    return { ok: false as const, error: "Files need to be 50MB or smaller." }
  }

  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: serviceRoleMissingMessage() }

  const { data: session } = await admin
    .from("upload_sessions")
    .select("account_id, organization_id, expires_at")
    .eq("token", token)
    .maybeSingle()

  if (!session || new Date(session.expires_at).getTime() < Date.now()) {
    return { ok: false as const, error: "This link has expired." }
  }

  const path = `${session.organization_id}/${session.account_id}/${randomUUID()}-${safeName(file.name)}`
  const bytes = Buffer.from(await file.arrayBuffer())
  const { error: uploadError } = await admin.storage
    .from("account-files")
    .upload(path, bytes, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
    })
  if (uploadError) return { ok: false as const, error: uploadError.message }

  const { error } = await admin.from("files").insert({
    organization_id: session.organization_id,
    account_id: session.account_id,
    document_type_id: documentTypeId,
    storage_path: path,
    file_name: file.name,
    mime_type: file.type || null,
    size_bytes: file.size,
    uploaded_by: null,
  })
  if (error) {
    await admin.storage.from("account-files").remove([path])
    return { ok: false as const, error: explainError(error.message) }
  }

  return { ok: true as const }
}

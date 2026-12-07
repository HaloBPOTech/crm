"use server"

import { randomUUID } from "crypto"
import { revalidatePath } from "next/cache"
import { readAccountPortalId } from "@/lib/account-portal"
import { explainError } from "@/lib/crm"
import { asMediaKind, fileMatchesKind, mediaKindLabel } from "@/lib/media"
import { createAdminClient, secretKeyMissingMessage } from "@/lib/supabase/admin"

function safeName(name: string) {
  const cleaned = name.replace(/[^\w.\-]+/g, "_")
  return cleaned.slice(0, 120) || "file"
}

export async function uploadPortalFile(formData: FormData) {
  const accountId = await readAccountPortalId()
  if (!accountId) return { ok: false as const, error: "Sign in again to upload." }

  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false as const, error: "Choose a file." }
  }
  if (file.size > 50 * 1024 * 1024) {
    return { ok: false as const, error: "Files need to be 50MB or smaller." }
  }

  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }

  const { data: account } = await admin
    .from("accounts")
    .select("id, organization_id, vertical_id")
    .eq("id", accountId)
    .not("sign_in_email", "is", null)
    .maybeSingle()
  if (!account) return { ok: false as const, error: "Sign in again to upload." }

  const documentTypeId = String(formData.get("documentTypeId") || "")
  let documentType: { id: string; label: string; media_kind: string; max_count: number | null } | null = null
  if (documentTypeId) {
    const { data: type } = await admin
      .from("document_types")
      .select("id, label, media_kind, max_count")
      .eq("id", documentTypeId)
      .eq("vertical_id", account.vertical_id)
      .maybeSingle()
    if (!type) return { ok: false as const, error: "That document is not on your account." }
    const kind = asMediaKind(type.media_kind)
    if (!fileMatchesKind(file.type || null, kind)) {
      return {
        ok: false as const,
        error: `${type.label} only accepts ${mediaKindLabel(kind).toLowerCase()}.`,
      }
    }
    if (type.max_count != null) {
      const { data: accountFiles } = await admin.from("files").select("id").eq("account_id", account.id)
      const ids = (accountFiles ?? []).map((row) => row.id)
      const { count } = ids.length
        ? await admin
            .from("file_assignments")
            .select("file_id", { count: "exact", head: true })
            .eq("document_type_id", type.id)
            .in("file_id", ids)
        : { count: 0 }
      if ((count ?? 0) >= type.max_count) {
        return {
          ok: false as const,
          error: `${type.label} already has the maximum of ${type.max_count}.`,
        }
      }
    }
    documentType = type
  }

  const path = `${account.organization_id}/${account.id}/${randomUUID()}-${safeName(file.name)}`
  const bytes = Buffer.from(await file.arrayBuffer())
  const { error: uploadError } = await admin.storage.from("account-files").upload(path, bytes, {
    contentType: file.type || "application/octet-stream",
    upsert: false,
  })
  if (uploadError) return { ok: false as const, error: uploadError.message }

  const { data: saved, error } = await admin
    .from("files")
    .insert({
      organization_id: account.organization_id,
      account_id: account.id,
      document_type_id: null,
      storage_path: path,
      file_name: file.name,
      mime_type: file.type || null,
      size_bytes: file.size,
      uploaded_by: null,
      purpose: "media",
    })
    .select("id")
    .single()
  if (error || !saved) {
    await admin.storage.from("account-files").remove([path])
    return { ok: false as const, error: explainError(error?.message ?? "Could not save the file.") }
  }

  if (documentType) {
    const { error: assignError } = await admin.from("file_assignments").insert({
      file_id: saved.id,
      document_type_id: documentType.id,
    })
    if (assignError && assignError.code !== "23505") {
      await admin.from("files").delete().eq("id", saved.id)
      await admin.storage.from("account-files").remove([path])
      return { ok: false as const, error: explainError(assignError.message) }
    }
  }

  revalidatePath("/account")
  revalidatePath("/account/documents")
  revalidatePath(`/accounts/${account.id}`)
  return { ok: true as const }
}

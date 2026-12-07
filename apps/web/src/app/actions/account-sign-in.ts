"use server"

import { credentialsKeyMissingMessage } from "@/lib/signing/credentials"
import { createAdminClient, secretKeyMissingMessage } from "@/lib/supabase/admin"
import { clearAccountPortal, writeAccountPortal } from "@/lib/account-portal"

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function enterAccount(email: string) {
  const trimmed = email.trim().toLowerCase()
  if (!EMAIL.test(trimmed)) {
    return { ok: false as const, error: "Enter a valid email address." }
  }

  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }

  const { data, error } = await admin
    .from("accounts")
    .select("id, sign_in_email")
    .eq("sign_in_email", trimmed)
    .maybeSingle()

  if (error) return { ok: false as const, error: "Could not look up that email." }
  if (!data?.sign_in_email) {
    return { ok: false as const, error: "No account uses that email." }
  }

  const saved = await writeAccountPortal(data.id)
  if (!saved) return { ok: false as const, error: credentialsKeyMissingMessage() }
  return { ok: true as const }
}

export async function leaveAccount() {
  await clearAccountPortal()
  return { ok: true as const }
}

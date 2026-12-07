"use server"

import { revalidatePath } from "next/cache"
import { getProfile, isManager } from "@/lib/auth"
import { explainError } from "@/lib/crm"
import { asClientPaymentMethods } from "@/lib/payments/money"
import {
  credentialsKeyMissingMessage,
  openCredentials,
  sealCredentials,
  type StripeCredentials,
} from "@/lib/signing/credentials"
import { createAdminClient, secretKeyMissingMessage } from "@/lib/supabase/admin"

function refresh() {
  revalidatePath("/admin/integrations")
  revalidatePath("/admin/integrations/payments")
  revalidatePath("/account")
  revalidatePath("/account/payments")
  revalidatePath("/accounts", "layout")
}

export async function savePaymentConnection(input: {
  name: string
  secretKey: string
  webhookSecret: string
  enabled: boolean
  clientMethods: string
}) {
  const profile = await getProfile()
  if (!profile?.organization_id || !isManager(profile.role)) {
    return { ok: false as const, error: "You cannot change payment settings." }
  }
  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }

  const { data: existing } = await admin
    .from("payment_connections")
    .select("id, credentials_ciphertext")
    .eq("organization_id", profile.organization_id)
    .maybeSingle()
  const current = existing ? openCredentials(existing.credentials_ciphertext) : null
  const saved = current?.provider === "stripe" ? current : null
  const secretKey = input.secretKey.trim() || saved?.secretKey || ""
  if (!secretKey.startsWith("sk_") && !secretKey.startsWith("rk_")) {
    return { ok: false as const, error: "Enter the Stripe secret key. It starts with sk_." }
  }
  const next: StripeCredentials = {
    provider: "stripe",
    secretKey,
    webhookSecret: input.webhookSecret.trim() || saved?.webhookSecret || "",
  }
  const sealed = sealCredentials(next)
  if (!sealed) return { ok: false as const, error: credentialsKeyMissingMessage() }

  const name = input.name.trim() || "Stripe"
  const clientMethods = asClientPaymentMethods(input.clientMethods)
  if (existing) {
    const { error } = await admin
      .from("payment_connections")
      .update({
        name,
        credentials_ciphertext: sealed,
        enabled: input.enabled,
        client_methods: clientMethods,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
    if (error) return { ok: false as const, error: explainError(error.message) }
  } else {
    const { error } = await admin.from("payment_connections").insert({
      organization_id: profile.organization_id,
      name,
      credentials_ciphertext: sealed,
      enabled: input.enabled,
      client_methods: clientMethods,
    })
    if (error) return { ok: false as const, error: explainError(error.message) }
  }

  refresh()
  return { ok: true as const }
}

export async function setPaymentConnectionEnabled(enabled: boolean) {
  const profile = await getProfile()
  if (!profile?.organization_id || !isManager(profile.role)) {
    return { ok: false as const, error: "You cannot change payment settings." }
  }
  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }
  const { error } = await admin
    .from("payment_connections")
    .update({ enabled, updated_at: new Date().toISOString() })
    .eq("organization_id", profile.organization_id)
  if (error) return { ok: false as const, error: explainError(error.message) }
  refresh()
  return { ok: true as const }
}

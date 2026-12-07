"use server"

import { readAccountPortalId } from "@/lib/account-portal"
import { applyCheckoutSession } from "@/lib/payments/settle"
import { createCheckoutSession, retrieveCheckoutSession } from "@/lib/payments/stripe"
import { createAdminClient } from "@/lib/supabase/admin"

export async function startAccountPayment(chargeId: string) {
  const accountId = await readAccountPortalId()
  if (!accountId) return { ok: false as const, error: "Sign in again." }
  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: "Payments cannot be started right now." }

  const { data: charge } = await admin
    .from("account_charges")
    .select("id, account_id, label, amount_cents, status")
    .eq("id", chargeId)
    .eq("account_id", accountId)
    .maybeSingle()
  if (!charge || charge.status !== "due") return { ok: false as const, error: "This payment is not due." }

  const { data: account } = await admin.from("accounts").select("sign_in_email").eq("id", accountId).maybeSingle()
  if (!account?.sign_in_email) return { ok: false as const, error: "Sign in again." }

  const session = await createCheckoutSession({
    chargeId: charge.id,
    accountId,
    label: charge.label,
    amountCents: charge.amount_cents,
    email: account.sign_in_email,
  })
  if (!session.ok) return session

  await admin
    .from("account_charges")
    .update({ stripe_session_id: session.session.id, updated_at: new Date().toISOString() })
    .eq("id", charge.id)
    .eq("status", "due")

  return { ok: true as const, url: session.session.url }
}

export async function confirmAccountPayment(sessionId: string) {
  const accountId = await readAccountPortalId()
  if (!accountId) return
  const session = await retrieveCheckoutSession(sessionId, accountId)
  if (!session || session.metadata?.account_id !== accountId) return
  await applyCheckoutSession(session)
}

import { revalidatePath } from "next/cache"
import { retrieveCheckoutSession, type CheckoutSession } from "@/lib/payments/stripe"
import { createAdminClient } from "@/lib/supabase/admin"

function refresh(accountId: string, revalidate: boolean) {
  if (!revalidate) return
  revalidatePath(`/accounts/${accountId}`)
  revalidatePath("/account")
  revalidatePath("/account/payments")
}

export async function applyCheckoutSession(
  session: CheckoutSession,
  options?: { revalidate?: boolean },
) {
  const chargeId = session.metadata?.charge_id
  const accountId = session.metadata?.account_id
  if (!chargeId || !accountId) return { ok: false as const, error: "Payment is missing its charge." }

  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: "Payments cannot be recorded right now." }

  const { data: charge } = await admin
    .from("account_charges")
    .select("id, account_id, amount_cents, status")
    .eq("id", chargeId)
    .maybeSingle()
  if (!charge || charge.account_id !== accountId) return { ok: false as const, error: "Charge not found." }
  if (charge.status === "paid" || charge.status === "void") return { ok: true as const }

  const paid = session.payment_status === "paid" || session.paymentIntentStatus === "succeeded"
  const failed = session.paymentIntentStatus === "canceled" || session.paymentIntentStatus === "requires_payment_method"
  const pending =
    session.paymentIntentStatus === "processing" ||
    session.paymentIntentStatus === "requires_action" ||
    (session.status === "complete" && session.payment_status === "unpaid" && !failed)

  if (paid) {
    if (charge.status !== "due" && charge.status !== "processing") {
      return { ok: false as const, error: "This charge is not due." }
    }
    if (session.amount_total !== charge.amount_cents) {
      return { ok: false as const, error: "The paid amount does not match the charge." }
    }
    const { error } = await admin
      .from("account_charges")
      .update({
        status: "paid",
        paid_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        stripe_session_id: session.id,
        paid_via: "stripe",
        paid_method: charge.status === "processing" ? "bank" : "card",
      })
      .eq("id", charge.id)
      .in("status", ["due", "processing"])
    if (error) return { ok: false as const, error: "The payment could not be recorded." }
    refresh(accountId, options?.revalidate === true)
    return { ok: true as const }
  }

  if (failed && charge.status === "processing") {
    const { error } = await admin
      .from("account_charges")
      .update({
        status: "due",
        stripe_session_id: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", charge.id)
      .eq("status", "processing")
    if (error) return { ok: false as const, error: "The payment could not be recorded." }
    refresh(accountId, options?.revalidate === true)
    return { ok: true as const }
  }

  if (pending && charge.status === "due") {
    const { error } = await admin
      .from("account_charges")
      .update({
        status: "processing",
        stripe_session_id: session.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", charge.id)
      .eq("status", "due")
    if (error) return { ok: false as const, error: "The payment could not be recorded." }
    refresh(accountId, options?.revalidate === true)
  }

  return { ok: true as const }
}

export async function failCheckoutSession(
  session: CheckoutSession,
  options?: { revalidate?: boolean },
) {
  const chargeId = session.metadata?.charge_id
  const accountId = session.metadata?.account_id
  if (!chargeId || !accountId) return
  const admin = createAdminClient()
  if (!admin) return
  const { error } = await admin
    .from("account_charges")
    .update({
      status: "due",
      stripe_session_id: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", chargeId)
    .eq("account_id", accountId)
    .eq("status", "processing")
  if (!error) refresh(accountId, options?.revalidate === true)
}

export async function handleStripeCheckoutEvent(type: string, session: CheckoutSession) {
  if (type === "checkout.session.async_payment_failed") {
    await failCheckoutSession(session, { revalidate: true })
    return
  }
  if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
    await applyCheckoutSession(session, { revalidate: true })
  }
}

export async function refreshProcessingCharges(accountId: string) {
  const admin = createAdminClient()
  if (!admin) return
  const { data } = await admin
    .from("account_charges")
    .select("stripe_session_id")
    .eq("account_id", accountId)
    .eq("status", "processing")
  for (const charge of data ?? []) {
    if (!charge.stripe_session_id) continue
    const session = await retrieveCheckoutSession(charge.stripe_session_id, accountId)
    if (session) await applyCheckoutSession(session)
  }
}

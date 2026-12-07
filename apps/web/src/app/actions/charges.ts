"use server"

import { revalidatePath } from "next/cache"
import { canEditSales, getProfile } from "@/lib/auth"
import { explainError } from "@/lib/crm"
import { asManualMethod, dollarsToCents, parseDueOn } from "@/lib/payments/money"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

function refresh(accountId: string) {
  revalidatePath(`/accounts/${accountId}`)
  revalidatePath("/account")
  revalidatePath("/account/payments")
}

async function editableAccount(accountId: string) {
  const profile = await getProfile()
  if (!profile || !canEditSales(profile.role)) {
    return { ok: false as const, error: "You cannot change charges on this account." }
  }
  const supabase = await createClient()
  const { data: account } = await supabase
    .from("accounts")
    .select("id, organization_id")
    .eq("id", accountId)
    .maybeSingle()
  if (!account) return { ok: false as const, error: "Account not found." }
  return { ok: true as const, profile, supabase, account }
}

export async function createAccountCharge(accountId: string, label: string, amount: string, dueOn: string) {
  const access = await editableAccount(accountId)
  if (!access.ok) return access
  const trimmed = label.trim()
  if (!trimmed) return { ok: false as const, error: "Add a short description." }
  const cents = dollarsToCents(amount)
  if (cents == null) return { ok: false as const, error: "Enter an amount like 1500 or 1500.50." }
  const due = parseDueOn(dueOn)
  if (!due) return { ok: false as const, error: "Choose the date it is due by." }

  const { error } = await access.supabase.from("account_charges").insert({
    organization_id: access.account.organization_id,
    account_id: access.account.id,
    label: trimmed,
    amount_cents: cents,
    due_on: due,
    created_by: access.profile.id,
  })
  if (error) return { ok: false as const, error: explainError(error.message) }
  refresh(accountId)
  return { ok: true as const }
}

export async function releaseAccountCharge(accountId: string, chargeId: string) {
  const access = await editableAccount(accountId)
  if (!access.ok) return access
  const { error } = await access.supabase
    .from("account_charges")
    .update({
      status: "due",
      released_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", chargeId)
    .eq("account_id", accountId)
    .eq("status", "draft")
  if (error) return { ok: false as const, error: explainError(error.message) }
  refresh(accountId)
  return { ok: true as const }
}

export async function removeAccountCharge(accountId: string, chargeId: string) {
  const access = await editableAccount(accountId)
  if (!access.ok) return access
  const { data: charge } = await access.supabase
    .from("account_charges")
    .select("id, status")
    .eq("id", chargeId)
    .eq("account_id", accountId)
    .maybeSingle()
  if (!charge) return { ok: false as const, error: "Charge not found." }
  if (charge.status === "paid") return { ok: false as const, error: "A paid charge stays on the account." }
  if (charge.status === "processing") return { ok: false as const, error: "A bank payment is still processing." }

  if (charge.status === "draft") {
    const { error } = await access.supabase.from("account_charges").delete().eq("id", chargeId).eq("status", "draft")
    if (error) return { ok: false as const, error: explainError(error.message) }
  } else {
    const { error } = await access.supabase
      .from("account_charges")
      .update({ status: "void", updated_at: new Date().toISOString() })
      .eq("id", chargeId)
      .eq("account_id", accountId)
      .in("status", ["draft", "due"])
    if (error) return { ok: false as const, error: explainError(error.message) }
  }

  refresh(accountId)
  return { ok: true as const }
}

export async function markAccountChargePaid(accountId: string, chargeId: string, method: string, note: string) {
  const access = await editableAccount(accountId)
  if (!access.ok) return access
  const paidMethod = asManualMethod(method)
  if (!paidMethod) return { ok: false as const, error: "Choose how it was paid." }
  const paidNote = note.trim()
  if (paidNote.length > 200) return { ok: false as const, error: "Keep the note under 200 characters." }
  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: "Payments cannot be recorded right now." }

  const { data, error } = await admin
    .from("account_charges")
    .update({
      status: "paid",
      paid_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      paid_via: "manual",
      paid_method: paidMethod,
      paid_note: paidNote || null,
    })
    .eq("id", chargeId)
    .eq("account_id", accountId)
    .eq("status", "due")
    .select("id")
    .maybeSingle()
  if (error) return { ok: false as const, error: explainError(error.message) }
  if (!data) return { ok: false as const, error: "This charge is no longer due." }
  refresh(accountId)
  return { ok: true as const }
}

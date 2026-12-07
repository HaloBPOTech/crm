import { createHmac, timingSafeEqual } from "node:crypto"
import { appUrl } from "@/lib/crm"
import { asClientPaymentMethods, type ClientPaymentMethods } from "@/lib/payments/money"
import { openCredentials } from "@/lib/signing/credentials"
import { createAdminClient } from "@/lib/supabase/admin"

async function paymentSettings(accountId: string) {
  const fallback = process.env.STRIPE_SECRET_KEY?.trim() || null
  const disconnected = { key: null as string | null, methods: "none" as ClientPaymentMethods }
  const admin = createAdminClient()
  if (!admin) return fallback ? { key: fallback, methods: "both" as const } : disconnected
  const { data: account } = await admin.from("accounts").select("organization_id").eq("id", accountId).maybeSingle()
  if (!account) return fallback ? { key: fallback, methods: "both" as const } : disconnected
  const { data: connection } = await admin
    .from("payment_connections")
    .select("enabled, client_methods, credentials_ciphertext")
    .eq("organization_id", account.organization_id)
    .maybeSingle()
  if (!connection) return fallback ? { key: fallback, methods: "both" as const } : disconnected
  if (!connection.enabled) return disconnected
  const opened = openCredentials(connection.credentials_ciphertext)
  const key = opened?.provider === "stripe" && opened.secretKey ? opened.secretKey : null
  return { key, methods: asClientPaymentMethods(connection.client_methods) }
}

export async function organizationPaymentMethods(organizationId: string): Promise<ClientPaymentMethods> {
  const admin = createAdminClient()
  if (!admin) return process.env.STRIPE_SECRET_KEY?.trim() ? "both" : "none"
  const { data } = await admin
    .from("payment_connections")
    .select("enabled, client_methods")
    .eq("organization_id", organizationId)
    .maybeSingle()
  if (!data) return process.env.STRIPE_SECRET_KEY?.trim() ? "both" : "none"
  if (!data.enabled) return "none"
  return asClientPaymentMethods(data.client_methods)
}

export type CheckoutSession = {
  id: string
  url: string | null
  status: string | null
  payment_status: string | null
  paymentIntentStatus: string | null
  amount_total: number | null
  metadata: { charge_id?: string; account_id?: string } | null
}

type StripeSessionPayload = {
  id?: string
  url?: string | null
  status?: string | null
  payment_status?: string | null
  amount_total?: number | null
  metadata?: { charge_id?: string; account_id?: string } | null
  payment_intent?: string | { status?: string } | null
  error?: { message?: string }
}

function asCheckoutSession(payload: StripeSessionPayload): CheckoutSession | null {
  if (!payload.id) return null
  const intent = payload.payment_intent
  return {
    id: payload.id,
    url: payload.url ?? null,
    status: payload.status ?? null,
    payment_status: payload.payment_status ?? null,
    paymentIntentStatus: intent && typeof intent === "object" ? intent.status ?? null : null,
    amount_total: payload.amount_total ?? null,
    metadata: payload.metadata ?? null,
  }
}

export async function createCheckoutSession(input: {
  chargeId: string
  accountId: string
  label: string
  amountCents: number
  email: string
}) {
  const settings = await paymentSettings(input.accountId)
  if (!settings.key || settings.methods === "none") {
    return { ok: false as const, error: "Online payment is off." }
  }
  const key = settings.key

  const body = new URLSearchParams()
  body.set("mode", "payment")
  body.set("success_url", `${appUrl()}/account/payments?session_id={CHECKOUT_SESSION_ID}`)
  body.set("cancel_url", `${appUrl()}/account/payments`)
  body.set("client_reference_id", input.chargeId)
  body.set("customer_email", input.email)
  body.set("metadata[charge_id]", input.chargeId)
  body.set("metadata[account_id]", input.accountId)
  if (settings.methods === "card" || settings.methods === "both") body.append("allowed_payment_method_types[]", "card")
  if (settings.methods === "bank" || settings.methods === "both") {
    body.append("allowed_payment_method_types[]", "us_bank_account")
  }
  body.set("line_items[0][quantity]", "1")
  body.set("line_items[0][price_data][currency]", "usd")
  body.set("line_items[0][price_data][unit_amount]", String(input.amountCents))
  body.set("line_items[0][price_data][product_data][name]", input.label.slice(0, 120))

  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  })
  const payload = (await response.json()) as StripeSessionPayload
  if (!response.ok || !payload.id || !payload.url) {
    return { ok: false as const, error: payload.error?.message || "Stripe could not start the payment." }
  }
  return { ok: true as const, session: { id: payload.id, url: payload.url } }
}

export async function retrieveCheckoutSession(sessionId: string, accountId: string): Promise<CheckoutSession | null> {
  const settings = await paymentSettings(accountId)
  if (!settings.key || !sessionId.startsWith("cs_")) return null
  const key = settings.key
  const response = await fetch(
    `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=payment_intent`,
    { headers: { Authorization: `Bearer ${key}` } },
  )
  if (!response.ok) return null
  return asCheckoutSession((await response.json()) as StripeSessionPayload)
}

export function readStripeEvent(payload: string, header: string, secret: string) {
  const fields = header.split(",").map((part) => part.split("="))
  const timestamp = fields.find((part) => part[0] === "t")?.[1]
  const signatures = fields.filter((part) => part[0] === "v1").map((part) => part[1] ?? "")
  if (!timestamp || signatures.length === 0) return null
  const age = Math.abs(Date.now() / 1000 - Number(timestamp))
  if (!Number.isFinite(age) || age > 300) return null
  const expected = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex")
  const expectedBuffer = Buffer.from(expected)
  const match = signatures.some((signature) => {
    const given = Buffer.from(signature)
    return given.length === expectedBuffer.length && timingSafeEqual(given, expectedBuffer)
  })
  if (!match) return null
  const event = JSON.parse(payload) as {
    type?: string
    data?: { object?: StripeSessionPayload }
  }
  const session = event.data?.object ? asCheckoutSession(event.data.object) : null
  if (!event.type || !session) return null
  return { type: event.type, session }
}

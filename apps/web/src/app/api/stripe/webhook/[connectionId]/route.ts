import { handleStripeCheckoutEvent } from "@/lib/payments/settle"
import { readStripeEvent } from "@/lib/payments/stripe"
import { openCredentials } from "@/lib/signing/credentials"
import { createAdminClient } from "@/lib/supabase/admin"

export async function POST(
  request: Request,
  { params }: { params: Promise<{ connectionId: string }> },
) {
  const { connectionId } = await params
  const admin = createAdminClient()
  if (!admin) return new Response("Webhook is not configured", { status: 500 })
  const { data } = await admin
    .from("payment_connections")
    .select("credentials_ciphertext")
    .eq("id", connectionId)
    .maybeSingle()
  const opened = data ? openCredentials(data.credentials_ciphertext) : null
  if (!opened || opened.provider !== "stripe" || !opened.webhookSecret) {
    return new Response("Webhook is not configured", { status: 500 })
  }

  const header = request.headers.get("stripe-signature")
  if (!header) return new Response("Missing signature", { status: 400 })
  let event: ReturnType<typeof readStripeEvent>
  try {
    event = readStripeEvent(await request.text(), header, opened.webhookSecret)
  } catch {
    return new Response("Invalid payload", { status: 400 })
  }
  if (!event) return new Response("Invalid signature", { status: 400 })
  await handleStripeCheckoutEvent(event.type, event.session)
  return new Response("ok")
}

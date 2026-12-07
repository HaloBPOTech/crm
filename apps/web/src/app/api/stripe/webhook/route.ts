import { handleStripeCheckoutEvent } from "@/lib/payments/settle"
import { readStripeEvent } from "@/lib/payments/stripe"

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim()
  if (!secret) return new Response("Webhook is not configured", { status: 500 })
  const header = request.headers.get("stripe-signature")
  if (!header) return new Response("Missing signature", { status: 400 })

  let event: ReturnType<typeof readStripeEvent>
  try {
    event = readStripeEvent(await request.text(), header, secret)
  } catch {
    return new Response("Invalid payload", { status: 400 })
  }
  if (!event) return new Response("Invalid signature", { status: 400 })
  await handleStripeCheckoutEvent(event.type, event.session)
  return new Response("ok")
}

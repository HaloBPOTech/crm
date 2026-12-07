import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { redirect } from "next/navigation"
import { StripeConnectionForm } from "@/components/admin/stripe-connection-form"
import { InfoNote } from "@/components/info-note"
import { isManager, requireProfile } from "@/lib/auth"
import { appUrl } from "@/lib/crm"
import { asClientPaymentMethods } from "@/lib/payments/money"
import { openCredentials } from "@/lib/signing/credentials"
import { createAdminClient } from "@/lib/supabase/admin"

export default async function PaymentsIntegrationPage() {
  const profile = await requireProfile()
  if (!isManager(profile.role)) redirect("/")
  if (!profile.organization_id) redirect("/setup")

  const admin = createAdminClient()
  const { data: row } = admin
    ? await admin
        .from("payment_connections")
        .select("id, name, enabled, client_methods, credentials_ciphertext")
        .eq("organization_id", profile.organization_id)
        .maybeSingle()
    : { data: null }
  const credentials = row ? openCredentials(row.credentials_ciphertext) : null
  const stripe = credentials?.provider === "stripe" ? credentials : null
  const key = process.env.SIGNING_CREDENTIALS_KEY?.trim()
  const keyReady = Boolean(key && Buffer.from(key, "base64").length === 32)

  return (
    <div className="space-y-6">
      <Link
        href="/admin/integrations"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3" />
        Integrations
      </Link>
      <div className="space-y-2">
        <h1 className="flex items-center gap-1.5 text-lg font-medium">
          Payments
          <InfoNote>
            One Stripe account for the company. Verticals use it. A law firm can later be tied to a connected account under this same Stripe account.
          </InfoNote>
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Client charges are collected here. This is separate from the company plan on Billing. Each vertical does not get its own secret key.
        </p>
      </div>
      <StripeConnectionForm
        keyReady={keyReady}
        connection={
          row && stripe
            ? {
                id: row.id,
                name: row.name,
                enabled: row.enabled,
                clientMethods: asClientPaymentMethods(row.client_methods),
                hasSecret: Boolean(stripe.secretKey),
                webhookUrl: `${appUrl()}/api/stripe/webhook/${row.id}`,
              }
            : null
        }
      />
    </div>
  )
}

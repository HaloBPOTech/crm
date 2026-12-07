import Link from "next/link"
import { redirect } from "next/navigation"
import { InfoNote } from "@/components/info-note"
import { buttonVariants } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { isManager, requireProfile } from "@/lib/auth"
import { asClientPaymentMethods, clientPaymentMethodsLabel } from "@/lib/payments/money"
import { openCredentials } from "@/lib/signing/credentials"
import { createAdminClient } from "@/lib/supabase/admin"

type CatalogItem = {
  name: string
  kind: string
  status: string
  href: string
  added: boolean
}

export default async function IntegrationsPage() {
  const profile = await requireProfile()
  if (!isManager(profile.role)) redirect("/")
  if (!profile.organization_id) redirect("/setup")

  const admin = createAdminClient()
  const [signing, payments] = admin
    ? await Promise.all([
        admin
          .from("signing_connections")
          .select("id, provider, name, enabled, credentials_ciphertext")
          .eq("organization_id", profile.organization_id)
          .in("provider", ["signnow", "docusign"]),
        admin
          .from("payment_connections")
          .select("id, name, enabled, client_methods, credentials_ciphertext")
          .eq("organization_id", profile.organization_id)
          .maybeSingle(),
      ])
    : [{ data: [] }, { data: null }]

  const rows = signing.data ?? []
  const signNow = rows.find((row) => row.provider === "signnow") ?? null
  const docusign = rows.find((row) => row.provider === "docusign") ?? null
  const docusignCredentials = docusign ? openCredentials(docusign.credentials_ciphertext) : null
  const stripe = payments.data
  const stripeCredentials = stripe ? openCredentials(stripe.credentials_ciphertext) : null

  const items: CatalogItem[] = [
    {
      name: signNow?.name || "SignNow",
      kind: "Signing",
      status: !signNow ? "Not added" : signNow.enabled ? "Enabled" : "Saved, off",
      href: "/admin/integrations/signing#signnow",
      added: Boolean(signNow),
    },
    {
      name: docusign?.name || "DocuSign",
      kind: "Signing",
      status: !docusign
        ? "Not added"
        : docusignCredentials?.provider === "docusign" && docusignCredentials.accountId
          ? docusign.enabled
            ? "Enabled"
            : "Connected, off"
          : "Needs login",
      href: "/admin/integrations/signing#docusign",
      added: Boolean(docusign),
    },
    {
      name: stripe?.name || "Stripe",
      kind: "Payments",
      status:
        !stripe || stripeCredentials?.provider !== "stripe"
          ? "Not added"
          : stripe.enabled
            ? clientPaymentMethodsLabel(asClientPaymentMethods(stripe.client_methods))
            : "Saved, off",
      href: "/admin/integrations/payments",
      added: Boolean(stripe && stripeCredentials?.provider === "stripe"),
    },
  ]
  const active = items.filter((item) => item.added)
  const available = items.filter((item) => !item.added)

  return (
    <div className="space-y-6">
      <h1 className="flex items-center gap-1.5 text-lg font-medium">
        Integrations
        <InfoNote>Connections for this company. Verticals use them. They do not each get their own account.</InfoNote>
      </h1>
      <section className="space-y-3">
        <h2 className="text-sm font-medium">Active</h2>
        <div className="overflow-hidden rounded-xl border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Integration</TableHead>
                <TableHead>Used for</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-28" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {active.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-muted-foreground">
                    No integrations yet.
                  </TableCell>
                </TableRow>
              ) : (
                active.map((item) => (
                  <TableRow key={item.href}>
                    <TableCell className="font-medium">{item.name}</TableCell>
                    <TableCell>{item.kind}</TableCell>
                    <TableCell>{item.status}</TableCell>
                    <TableCell>
                      <Link href={item.href} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                        Configure
                      </Link>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </section>
      {available.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-sm font-medium">Add</h2>
          <div className="flex flex-wrap gap-2">
            {available.map((item) => (
              <Link key={item.href} href={item.href} className={buttonVariants({ variant: "outline" })}>
                Add {item.name}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}

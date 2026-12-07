"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { savePaymentConnection, setPaymentConnectionEnabled } from "@/app/actions/payments"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { ClientPaymentMethods } from "@/lib/payments/money"

export function StripeConnectionForm({
  connection,
  keyReady,
}: {
  connection: {
    id: string
    name: string
    enabled: boolean
    clientMethods: ClientPaymentMethods
    webhookUrl: string
    hasSecret: boolean
  } | null
  keyReady: boolean
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [enabled, setEnabled] = useState(connection?.enabled ?? false)
  const [clientMethods, setClientMethods] = useState<ClientPaymentMethods>(connection?.clientMethods ?? "both")

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setSaving(true)
    const result = await savePaymentConnection({
      name: String(data.get("name") ?? ""),
      secretKey: String(data.get("secretKey") ?? ""),
      webhookSecret: String(data.get("webhookSecret") ?? ""),
      enabled,
      clientMethods,
    })
    setSaving(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    form.reset()
    toast.success("Stripe connection saved")
    router.refresh()
  }

  async function onToggle(next: boolean) {
    setEnabled(next)
    if (!connection) return
    const result = await setPaymentConnectionEnabled(next)
    if (!result.ok) {
      setEnabled(!next)
      toast.error(result.error)
      return
    }
    router.refresh()
  }

  async function copyWebhook() {
    if (!connection) return
    await navigator.clipboard.writeText(connection.webhookUrl)
    toast.success("Webhook URL copied")
  }

  return (
    <section className="rounded-xl border bg-card">
      <div className="border-b px-4 py-3">
        <h2 className="flex items-center gap-1.5 text-lg font-medium">
          Stripe
          <InfoNote>One Stripe account for this company. The secret key is saved on the server and is not shown again.</InfoNote>
        </h2>
      </div>
      <form className="space-y-4 p-4" onSubmit={onSubmit}>
        {!keyReady ? (
          <p className="text-sm text-destructive">
            Add SIGNING_CREDENTIALS_KEY before saving a Stripe key. It is the same key that locks the other integration secrets.
          </p>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="stripe-name">Name</Label>
            <Input id="stripe-name" name="name" defaultValue={connection?.name ?? "Stripe"} />
          </div>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={enabled} onChange={(event) => void onToggle(event.target.checked)} />
            Enabled
          </label>
        </div>
        <div className="space-y-1">
          <Label htmlFor="stripe-methods">Client payments</Label>
          <select
            id="stripe-methods"
            className="h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm sm:w-64"
            value={clientMethods}
            onChange={(event) => setClientMethods(event.target.value as ClientPaymentMethods)}
          >
            <option value="both">Card and bank</option>
            <option value="card">Card only</option>
            <option value="bank">Bank only</option>
            <option value="none">None</option>
          </select>
          <p className="text-sm text-muted-foreground">
            None turns online payment off. A charge can still be marked paid when the money arrives another way.
          </p>
        </div>
        <div className="space-y-1">
          <Label htmlFor="stripe-secret">Secret key</Label>
          <Input
            id="stripe-secret"
            name="secretKey"
            type="password"
            autoComplete="off"
            placeholder={connection?.hasSecret ? "Saved. Leave blank to keep it." : "sk_live_..."}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="stripe-webhook-secret">Webhook secret</Label>
          <Input
            id="stripe-webhook-secret"
            name="webhookSecret"
            type="password"
            autoComplete="off"
            placeholder={connection ? "Saved. Leave blank to keep it." : "whsec_..."}
          />
        </div>
        {connection ? (
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">Webhook URL</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input readOnly value={connection.webhookUrl} />
              <Button type="button" variant="outline" onClick={() => void copyWebhook()}>
                Copy
              </Button>
            </div>
          </div>
        ) : null}
        <Button type="submit" disabled={saving || !keyReady}>
          {saving ? "Saving" : connection ? "Update" : "Add Stripe"}
        </Button>
      </form>
    </section>
  )
}

"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  saveSigningConnection,
  setSigningConnectionEnabled,
} from "@/app/actions/signing"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export function SigningConnectionForm({
  connection,
  keyReady,
}: {
  connection: {
    id: string
    name: string
    enabled: boolean
    webhookUrl: string
  } | null
  keyReady: boolean
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [enabled, setEnabled] = useState(connection?.enabled ?? false)

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setSaving(true)
    const result = await saveSigningConnection({
      name: String(data.get("name") ?? ""),
      basicAuthToken: String(data.get("basicAuthToken") ?? ""),
      username: String(data.get("username") ?? ""),
      password: String(data.get("password") ?? ""),
      webhookSecret: String(data.get("webhookSecret") ?? ""),
      enabled,
    })
    setSaving(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    form.reset()
    toast.success("SignNow connection saved")
    router.refresh()
  }

  async function onToggle(next: boolean) {
    setEnabled(next)
    if (!connection) return
    const result = await setSigningConnectionEnabled("signnow", next)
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
    <section id="signnow" className="rounded-xl border bg-card">
      <div className="border-b px-4 py-3">
        <h2 className="flex items-center gap-1.5 text-lg font-medium">
          SignNow
          <InfoNote>One SignNow account for this organization. Secrets stay on the server and are not shown again.</InfoNote>
        </h2>
      </div>
      <form className="space-y-4 p-4" onSubmit={onSubmit}>
        {keyReady ? null : (
          <p className="text-sm text-destructive">
            Add SIGNING_CREDENTIALS_KEY on the server before saving credentials.
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="signing-name">Name</Label>
          <Input id="signing-name" name="name" defaultValue={connection?.name ?? "SignNow"} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="signing-token">App token</Label>
          <Input
            id="signing-token"
            name="basicAuthToken"
            type="password"
            autoComplete="off"
            placeholder={connection ? "Saved. Enter a new token to replace it." : ""}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="signing-username">Username</Label>
            <Input
              id="signing-username"
              name="username"
              autoComplete="off"
              placeholder={connection ? "Saved" : ""}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="signing-password">Password</Label>
            <Input
              id="signing-password"
              name="password"
              type="password"
              autoComplete="off"
              placeholder={connection ? "Saved" : ""}
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="signing-secret">Webhook secret</Label>
          <Input
            id="signing-secret"
            name="webhookSecret"
            type="password"
            autoComplete="off"
            placeholder={connection ? "Saved" : ""}
          />
          <p className="text-xs text-muted-foreground">
            SignNow should send this value as x-api-key or Authorization Bearer.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => void onToggle(event.target.checked)}
          />
          Enabled
        </label>
        {connection ? (
          <div className="space-y-2">
            <Label>Webhook URL</Label>
            <div className="flex gap-2">
              <Input readOnly value={connection.webhookUrl} />
              <Button type="button" variant="outline" onClick={() => void copyWebhook()}>
                Copy
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              In SignNow, point a webhook at this URL. This app does not register it for you.
            </p>
          </div>
        ) : null}
        <Button type="submit" disabled={saving || !keyReady}>
          {saving ? "Saving" : "Save connection"}
        </Button>
      </form>
    </section>
  )
}

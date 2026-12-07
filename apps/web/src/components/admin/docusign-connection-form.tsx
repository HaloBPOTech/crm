"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  saveDocuSignConnection,
  setSigningConnectionEnabled,
  startDocuSignOAuth,
} from "@/app/actions/signing"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export function DocuSignConnectionForm({
  connection,
  keyReady,
  redirectUri,
  notice,
}: {
  connection: {
    id: string
    name: string
    enabled: boolean
    connected: boolean
    environment: "demo" | "production"
  } | null
  keyReady: boolean
  redirectUri: string
  notice: { tone: "ok" | "error"; text: string } | null
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [enabled, setEnabled] = useState(connection?.enabled ?? false)
  const [environment, setEnvironment] = useState<"demo" | "production">(connection?.environment ?? "demo")

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setSaving(true)
    const result = await saveDocuSignConnection({
      name: String(data.get("name") ?? ""),
      integrationKey: String(data.get("integrationKey") ?? ""),
      secretKey: String(data.get("secretKey") ?? ""),
      webhookSecret: String(data.get("webhookSecret") ?? ""),
      environment,
      enabled,
    })
    setSaving(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    form.reset()
    setEnabled(result.needsConnect ? false : enabled)
    toast.success(result.needsConnect ? "Saved. Click Connect DocuSign next." : "DocuSign connection saved")
    router.refresh()
  }

  async function onToggle(next: boolean) {
    setEnabled(next)
    if (!connection) return
    const result = await setSigningConnectionEnabled("docusign", next)
    if (!result.ok) {
      setEnabled(!next)
      toast.error(result.error)
      return
    }
    router.refresh()
  }

  async function connect() {
    setConnecting(true)
    const result = await startDocuSignOAuth()
    setConnecting(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    window.location.href = result.url
  }

  async function copyRedirect() {
    await navigator.clipboard.writeText(redirectUri)
    toast.success("Redirect URI copied")
  }

  return (
    <section id="docusign" className="rounded-xl border bg-card">
      <div className="border-b px-4 py-3">
        <h2 className="flex items-center gap-1.5 text-lg font-medium">
          DocuSign
          <InfoNote>
            A developer account uses the demo environment. Add the redirect URI to the DocuSign app, save the keys, then connect.
          </InfoNote>
        </h2>
      </div>
      <form className="space-y-4 p-4" onSubmit={onSubmit}>
        {notice ? (
          <p className={notice.tone === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
            {notice.text}
          </p>
        ) : null}
        {keyReady ? null : (
          <p className="text-sm text-destructive">
            Add SIGNING_CREDENTIALS_KEY on the server before saving credentials.
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="docusign-name">Name</Label>
          <Input id="docusign-name" name="name" defaultValue={connection?.name ?? "DocuSign"} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="docusign-environment">Environment</Label>
          <select
            id="docusign-environment"
            value={environment}
            className="flex h-10 w-full rounded-lg border bg-background px-2"
            onChange={(event) => setEnvironment(event.target.value === "production" ? "production" : "demo")}
          >
            <option value="demo">Demo (developer account)</option>
            <option value="production">Production</option>
          </select>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="docusign-key">Integration key</Label>
            <Input
              id="docusign-key"
              name="integrationKey"
              type="password"
              autoComplete="off"
              placeholder={connection ? "Saved. Enter a new key to replace it." : ""}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="docusign-secret">Secret key</Label>
            <Input
              id="docusign-secret"
              name="secretKey"
              type="password"
              autoComplete="off"
              placeholder={connection ? "Saved" : ""}
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="docusign-webhook">Webhook secret</Label>
          <Input
            id="docusign-webhook"
            name="webhookSecret"
            type="password"
            autoComplete="off"
            placeholder={connection ? "Saved" : ""}
          />
          <p className="text-xs text-muted-foreground">
            Completed envelopes call back with this secret. That call is attached when this app has an https address.
          </p>
        </div>
        <div className="space-y-2">
          <Label>Redirect URI</Label>
          <div className="flex gap-2">
            <Input readOnly value={redirectUri} />
            <Button type="button" variant="outline" onClick={() => void copyRedirect()}>
              Copy
            </Button>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={enabled && Boolean(connection?.connected)}
            disabled={!connection?.connected}
            onChange={(event) => void onToggle(event.target.checked)}
          />
          Enabled
        </label>
        <p className="text-sm text-muted-foreground">
          {connection?.connected
            ? "Connected to DocuSign."
            : "Not connected yet. Save the keys, then click Connect DocuSign. Enable it after that login succeeds."}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={saving || !keyReady}>
            {saving ? "Saving" : "Save connection"}
          </Button>
          <Button type="button" variant="outline" disabled={!connection || connecting} onClick={() => void connect()}>
            {connecting ? "Connecting" : "Connect DocuSign"}
          </Button>
        </div>
      </form>
    </section>
  )
}

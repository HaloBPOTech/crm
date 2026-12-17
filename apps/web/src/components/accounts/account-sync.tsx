"use client"

import { useState } from "react"
import { toast } from "sonner"
import { runAccountSync } from "@/app/actions/external-sync"
import { ChoiceSelect } from "@/components/choice-select"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { IntakeDraft } from "@/lib/crm"

export type AccountSyncProfile = {
  id: string
  name: string
  externalId: string | null
}

export function AccountSync({
  accountId,
  profiles,
  onApplied,
}: {
  accountId: string
  profiles: AccountSyncProfile[]
  onApplied: (intake: IntakeDraft) => void
}) {
  const [open, setOpen] = useState(false)
  const [profileId, setProfileId] = useState(profiles[0]?.id ?? "")
  const [externalId, setExternalId] = useState(profiles[0]?.externalId ?? "")
  const [pending, setPending] = useState(false)
  const [written, setWritten] = useState<{ label: string; value: string }[]>([])
  const [skipped, setSkipped] = useState<{ label: string; reason: string }[]>([])
  const selected = profiles.find((profile) => profile.id === profileId) ?? profiles[0]

  function choose(id: string) {
    const profile = profiles.find((row) => row.id === id)
    setProfileId(id)
    setExternalId(profile?.externalId ?? "")
    setWritten([])
    setSkipped([])
  }

  async function run() {
    if (!selected) return
    setPending(true)
    const result = await runAccountSync(
      accountId,
      selected.id,
      externalId.trim() || selected.externalId || "",
    )
    setPending(false)
    if (!result.ok) {
      toast.error(result.error ?? "Could not sync.")
      return
    }
    setWritten(result.written)
    setSkipped(result.skipped)
    setExternalId(result.externalId)
    onApplied(result.intake)
    toast.success(result.written.length ? "Synced." : "Nothing was written.")
  }

  if (profiles.length === 0) return null

  const again = Boolean(selected?.externalId || written.length || skipped.length)

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Sync
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex! max-h-[calc(100dvh-2rem)] flex-col overflow-hidden sm:max-w-lg!">
          <DialogHeader className="pr-8">
            <DialogTitle>Sync</DialogTitle>
            <DialogDescription>
              {selected?.externalId
                ? `${selected.name} already has outside id ${selected.externalId}.`
                : "Enter the outside id the first time this profile runs on this account."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {profiles.length > 1 ? (
              <div className="space-y-2">
                <Label>Profile</Label>
                <ChoiceSelect
                  value={selected?.id ?? null}
                  onChange={choose}
                  placeholder="Profile"
                  options={profiles.map((profile) => ({ value: profile.id, label: profile.name }))}
                />
              </div>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="sync-external-id">Outside id</Label>
              <Input
                id="sync-external-id"
                value={externalId}
                placeholder={selected?.externalId ?? "Outside id"}
                onChange={(event) => setExternalId(event.target.value)}
              />
            </div>
            <Button
              type="button"
              className="w-full"
              disabled={pending || !selected}
              onClick={() => void run()}
            >
              {pending ? "Running…" : again ? "Run again" : "Run"}
            </Button>
          </div>
          {written.length || skipped.length ? (
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1 text-sm">
              {written.length ? (
                <section className="space-y-1">
                  <h3 className="font-medium">Written ({written.length})</h3>
                  {written.map((row) => (
                    <p key={row.label} className="break-words">
                      <span className="text-muted-foreground">{row.label}: </span>
                      {row.value}
                    </p>
                  ))}
                </section>
              ) : null}
              {skipped.length ? (
                <section className="space-y-1">
                  <h3 className="font-medium">Skipped ({skipped.length})</h3>
                  {skipped.map((row) => (
                    <p key={`${row.label}-${row.reason}`} className="break-words text-muted-foreground">
                      {row.label} {row.reason}.
                    </p>
                  ))}
                </section>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}

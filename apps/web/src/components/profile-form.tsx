"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { updateMyName } from "@/app/actions/profile"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ROLE_LABELS } from "@/lib/crm"
import type { UserRole } from "@/lib/database.types"
import { createClient } from "@/lib/supabase/client"
import { beltsFor, toolLabel } from "@/lib/tool-belt"
import { cn } from "@/lib/utils"

export function ProfileForm({
  fullName,
  email,
  role,
  tierName,
  beltItems,
  impersonating,
}: {
  fullName: string
  email: string
  role: UserRole
  tierName: string | null
  beltItems: { id: string; role: UserRole; toolKey: string }[]
  impersonating: boolean
}) {
  const router = useRouter()
  const choices = beltsFor(role)
  const [name, setName] = useState(fullName)
  const [savingName, setSavingName] = useState(false)
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [savingPassword, setSavingPassword] = useState(false)
  const [beltRole, setBeltRole] = useState<UserRole>(role)
  const tools = beltItems.filter((item) => item.role === beltRole)

  async function onName(event: React.FormEvent) {
    event.preventDefault()
    setSavingName(true)
    const result = await updateMyName(name)
    setSavingName(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    toast.success("Name saved")
    router.refresh()
  }

  async function onPassword(event: React.FormEvent) {
    event.preventDefault()
    if (password.length < 8) {
      toast.error("Use at least 8 characters.")
      return
    }
    if (password !== confirm) {
      toast.error("Those passwords do not match.")
      return
    }
    setSavingPassword(true)
    const supabase = createClient()
    const { error } = await supabase.auth.updateUser({ password })
    setSavingPassword(false)
    if (error) {
      toast.error(error.message)
      return
    }
    setPassword("")
    setConfirm("")
    toast.success("Password updated")
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
          Profile
          <InfoNote>Your sign-in details and the tools on your belt.</InfoNote>
        </h1>
      </div>

      <section className="space-y-6 rounded-xl border bg-background p-5">
        <h2 className="text-base font-medium">Basic info</h2>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={onName}>
          <div className="space-y-2">
            <Label htmlFor="profile-name">Name</Label>
            <Input
              id="profile-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="h-10"
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="profile-email">Email</Label>
            <Input id="profile-email" value={email} className="h-10" readOnly />
          </div>
          <div className="space-y-2">
            <Label>Role</Label>
            <Input value={ROLE_LABELS[role]} className="h-10" readOnly />
          </div>
          {role === "sales" ? (
            <div className="space-y-2">
              <Label>Sales tier</Label>
              <Input value={tierName ?? "No tier"} className="h-10" readOnly />
            </div>
          ) : null}
          <div className="sm:col-span-2">
            <Button type="submit" disabled={savingName || name.trim() === fullName}>
              {savingName ? "Saving…" : "Save name"}
            </Button>
          </div>
        </form>

        {impersonating ? (
          <p className="border-t pt-6 text-sm text-muted-foreground">
            Password changes stay on the account you signed in with. Return to that account first.
          </p>
        ) : (
        <form className="grid gap-4 border-t pt-6 sm:grid-cols-2" onSubmit={onPassword}>
          <div className="space-y-2">
            <Label htmlFor="profile-password">New password</Label>
            <Input
              id="profile-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              className="h-10"
              required
              minLength={8}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="profile-confirm">Confirm password</Label>
            <Input
              id="profile-confirm"
              type="password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              autoComplete="new-password"
              className="h-10"
              required
              minLength={8}
            />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" variant="outline" disabled={savingPassword}>
              {savingPassword ? "Updating…" : "Update password"}
            </Button>
          </div>
        </form>
        )}
      </section>

      <section className="space-y-4 rounded-xl border bg-background p-5">
        <div>
          <h2 className="flex items-center gap-1.5 text-base font-medium">
            Tool belt
            <InfoNote>{`Tools on the ${ROLE_LABELS[beltRole]} belt show for everyone with that role.`}</InfoNote>
          </h2>
        </div>
        {choices.length > 1 ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {choices.map((choice) => (
              <li key={choice}>
                <button
                  type="button"
                  onClick={() => setBeltRole(choice)}
                  className={cn(
                    "flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm hover:bg-muted",
                    choice === beltRole && "border-foreground bg-muted",
                  )}
                >
                  <span className="font-medium">{ROLE_LABELS[choice]}</span>
                  {choice === role ? (
                    <span className="text-xs text-muted-foreground">Yours</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {tools.length === 0 ? (
          <div className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            No tools on the {ROLE_LABELS[beltRole]} belt yet.
          </div>
        ) : (
          <ul className="divide-y rounded-xl border">
            {tools.map((tool) => (
              <li key={tool.id} className="px-4 py-3 text-sm">
                {toolLabel(tool.toolKey)}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

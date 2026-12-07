"use client"

import { useState } from "react"
import { toast } from "sonner"
import { saveSignInEmail } from "@/app/actions/accounts"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export function SignInPanel({
  accountId,
  email,
  canEdit,
}: {
  accountId: string
  email: string | null
  canEdit: boolean
}) {
  const [value, setValue] = useState(email ?? "")
  const [pending, setPending] = useState(false)

  async function save() {
    setPending(true)
    const result = await saveSignInEmail(accountId, value)
    setPending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    toast.success(value.trim() ? "Sign-in email saved" : "Sign-in email removed")
  }

  return (
    <section className="max-w-md space-y-4 rounded-xl border bg-card p-4">
      <div>
        <h2 className="flex items-center gap-1.5 font-medium">
          Sign in
          <InfoNote>The customer enters this email at /account/login. A code or password is not checked yet.</InfoNote>
        </h2>
      </div>
      <div className="space-y-2">
        <Label htmlFor="sign-in-email">Email</Label>
        <Input
          id="sign-in-email"
          type="email"
          autoComplete="off"
          value={value}
          placeholder="name@email.com"
          disabled={!canEdit || pending}
          onChange={(event) => setValue(event.target.value)}
        />
      </div>
      {canEdit ? (
        <Button type="button" disabled={pending} onClick={() => void save()}>
          {pending ? "Saving" : "Save"}
        </Button>
      ) : null}
    </section>
  )
}

"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { enterAccount } from "@/app/actions/account-sign-in"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export function AccountLoginForm() {
  const router = useRouter()
  const [email, setEmail] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    setError(null)
    const result = await enterAccount(email)
    if (!result.ok) {
      setPending(false)
      setError(result.error)
      return
    }
    router.push("/account")
    router.refresh()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">
          Sign in
          <InfoNote>Enter the email on your account.</InfoNote>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(event) => void onSubmit(event)}>
          <div className="space-y-2">
            <Label htmlFor="account-login-email">Email</Label>
            <Input
              id="account-login-email"
              type="email"
              autoComplete="email"
              value={email}
              required
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Checking" : "Continue"}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

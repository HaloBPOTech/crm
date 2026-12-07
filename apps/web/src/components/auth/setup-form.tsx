"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { claimSuperAdmin } from "@/app/actions/auth"
import { createClient } from "@/lib/supabase/client"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

export function SetupForm({ signedIn = false }: { signedIn?: boolean }) {
  const router = useRouter()
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    setError(null)

    if (signedIn) {
      const claimed = await claimSuperAdmin(fullName)
      setPending(false)
      if (!claimed.ok) {
        setError(claimed.error)
        return
      }
      router.push("/")
      router.refresh()
      return
    }

    const supabase = createClient()
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
    })
    if (signUpError) {
      setPending(false)
      setError(signUpError.message)
      return
    }
    if (!data.session) {
      setPending(false)
      setError(
        "Confirm the email, then sign in. Setup finishes the first time you sign in.",
      )
      return
    }

    const claimed = await claimSuperAdmin(fullName)
    setPending(false)
    if (!claimed.ok) {
      setError(claimed.error)
      return
    }
    router.push("/")
    router.refresh()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">
          Create the owner login
          <InfoNote>
            This first person is the super admin for Solar Exit. They can invite the rest of the team after signing in.
          </InfoNote>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="name">Your name</Label>
            <Input
              id="name"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              required
              className="h-10"
            />
          </div>
          {signedIn ? null : (
            <>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  className="h-10"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  className="h-10"
                />
              </div>
            </>
          )}
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Creating…" : signedIn ? "Finish setup" : "Create login"}
          </Button>
          {signedIn ? null : (
            <p className="text-center text-sm text-muted-foreground">
              <Link href="/login" className="underline underline-offset-4">
                Already created your login? Sign in
              </Link>
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  )
}

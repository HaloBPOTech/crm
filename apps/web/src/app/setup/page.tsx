import { redirect } from "next/navigation"
import { SetupForm } from "@/components/auth/setup-form"
import { ThemeToggle } from "@/components/theme-toggle"
import { getProfile } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

export default async function SetupPage() {
  const profile = await getProfile()
  if (profile) redirect("/")

  const supabase = await createClient()
  const { data: needsSetup } = await supabase.rpc("needs_setup")
  if (!needsSetup) redirect("/login")
  const {
    data: { user },
  } = await supabase.auth.getUser()

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-muted/40 px-4">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md space-y-4">
        <div className="text-center">
          <p className="text-sm font-semibold">yourCRM</p>
          <p className="text-sm text-muted-foreground">First-time setup</p>
        </div>
        <SetupForm signedIn={Boolean(user)} />
      </div>
    </div>
  )
}

import { redirect } from "next/navigation"
import { LoginForm } from "@/components/auth/login-form"
import { ThemeToggle } from "@/components/theme-toggle"
import { getProfile, getUser } from "@/lib/auth"

export default async function LoginPage() {
  const user = await getUser()
  if (user) {
    const profile = await getProfile()
    if (profile) redirect("/")
    redirect("/setup")
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-muted/40 px-4">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md space-y-4">
        <div className="text-center">
          <p className="text-sm font-semibold">yourCRM</p>
          <p className="text-sm text-muted-foreground">Solar Exit</p>
        </div>
        <LoginForm />
      </div>
    </div>
  )
}

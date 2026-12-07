import { redirect } from "next/navigation"
import { AccountLoginForm } from "@/components/account/account-login-form"
import { ThemeToggle } from "@/components/theme-toggle"
import { readAccountPortalId } from "@/lib/account-portal"
import { createAdminClient } from "@/lib/supabase/admin"

async function clientBrandName() {
  const admin = createAdminClient()
  if (!admin) return "yourCRM"
  const { data } = await admin.from("verticals").select("brand_name").not("brand_name", "is", null)
  const names = [
    ...new Set((data ?? []).map((row) => row.brand_name?.trim()).filter((name): name is string => Boolean(name))),
  ]
  return names.length === 1 ? names[0] : "yourCRM"
}

export default async function AccountLoginPage() {
  if (await readAccountPortalId()) redirect("/account")
  const brandName = await clientBrandName()

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-muted/40 px-4">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md space-y-4">
        <div className="text-center">
          <p className="text-sm font-semibold">{brandName}</p>
          <p className="text-sm text-muted-foreground">Account</p>
        </div>
        <AccountLoginForm />
      </div>
    </div>
  )
}

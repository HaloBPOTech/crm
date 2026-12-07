import { InfoNote } from "@/components/info-note"
import { redirect } from "next/navigation"
import { isManager, requireProfile } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

export default async function BillingPage() {
  const profile = await requireProfile()
  if (!isManager(profile.role)) redirect("/")
  if (!profile.organization_id) redirect("/setup")
  const supabase = await createClient()
  const { data: organization } = await supabase
    .from("organizations")
    .select("name, slug")
    .eq("id", profile.organization_id)
    .maybeSingle()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
          Billing
          <InfoNote>The company account. This is separate from any one vertical.</InfoNote>
        </h1>
      </div>
      <dl className="max-w-lg divide-y rounded-xl border bg-background">
        <div className="px-4 py-3">
          <dt className="text-sm text-muted-foreground">Company</dt>
          <dd className="mt-1 font-medium">{organization?.name ?? "This company"}</dd>
        </div>
        <div className="px-4 py-3">
          <dt className="text-sm text-muted-foreground">Plan</dt>
          <dd className="mt-1 font-medium">No plan yet</dd>
        </div>
        <div className="px-4 py-3">
          <dt className="text-sm text-muted-foreground">Payment method</dt>
          <dd className="mt-1 font-medium">None on file</dd>
        </div>
      </dl>
    </div>
  )
}

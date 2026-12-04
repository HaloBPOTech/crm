import { AccountList } from "@/components/accounts/account-list"
import { canEditSales } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import { requireWorkspace } from "@/lib/workspace"

export default async function AccountsPage() {
  const { profile, vertical } = await requireWorkspace("/accounts")
  const supabase = await createClient()

  const [statuses, people] = await Promise.all([
    supabase
      .from("statuses")
      .select("id, vertical_id, label")
      .eq("vertical_id", vertical.id)
      .order("position"),
    supabase.from("profiles").select("id, full_name").order("full_name"),
  ])

  return (
    <AccountList
      canEdit={canEditSales(profile.role)}
      verticalId={vertical.id}
      statuses={statuses.data ?? []}
      people={people.data ?? []}
    />
  )
}

import { InfoNote } from "@/components/info-note"
import { redirect } from "next/navigation"
import { isManager, requireProfile } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

export default async function AdminReportsPage() {
  const profile = await requireProfile()
  if (!isManager(profile.role)) redirect("/")
  const supabase = await createClient()

  const [verticals, statuses, accounts, members] = await Promise.all([
    supabase.from("verticals").select("id, name").order("position"),
    supabase.from("statuses").select("id, vertical_id, is_closed"),
    supabase.from("accounts").select("id, vertical_id, status_id"),
    supabase.from("vertical_members").select("vertical_id"),
  ])

  const closed = new Set(
    (statuses.data ?? []).filter((status) => status.is_closed).map((status) => status.id),
  )
  const rows = (verticals.data ?? []).map((vertical) => {
    const owned = (accounts.data ?? []).filter((account) => account.vertical_id === vertical.id)
    const closedCount = owned.filter(
      (account) => account.status_id && closed.has(account.status_id),
    ).length
    return {
      id: vertical.id,
      name: vertical.name,
      open: owned.length - closedCount,
      closed: closedCount,
      total: owned.length,
      people: (members.data ?? []).filter((member) => member.vertical_id === vertical.id).length,
    }
  })

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
          Admin Reports
          <InfoNote>Counts across every vertical. Open a vertical for the status breakdown.</InfoNote>
        </h1>
      </div>
      <div className="overflow-hidden rounded-xl border bg-background">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="px-4 py-3 font-medium">Vertical</th>
              <th className="px-4 py-3 font-medium">Open</th>
              <th className="px-4 py-3 font-medium">Closed</th>
              <th className="px-4 py-3 font-medium">Accounts</th>
              <th className="px-4 py-3 font-medium">People</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td className="px-4 py-3 text-muted-foreground" colSpan={5}>
                  There are no verticals yet.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-t first:border-t-0">
                  <td className="px-4 py-3 font-medium">{row.name}</td>
                  <td className="px-4 py-3">{row.open}</td>
                  <td className="px-4 py-3">{row.closed}</td>
                  <td className="px-4 py-3">{row.total}</td>
                  <td className="px-4 py-3">{row.people}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

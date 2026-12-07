import { InfoNote } from "@/components/info-note"
import { createClient } from "@/lib/supabase/server"
import { requireWorkspace } from "@/lib/workspace"

export default async function HomePage() {
  const { vertical } = await requireWorkspace("/")
  const supabase = await createClient()
  const [statuses, people, accounts] = await Promise.all([
    supabase
      .from("statuses")
      .select("id, label, is_closed, position")
      .eq("vertical_id", vertical.id)
      .order("position"),
    supabase.from("profiles").select("id, full_name"),
    supabase
      .from("accounts")
      .select("id, status_id, assignee_id")
      .eq("vertical_id", vertical.id),
  ])

  const names = new Map((people.data ?? []).map((person) => [person.id, person.full_name]))
  const rows = accounts.data ?? []
  const verticalStatuses = statuses.data ?? []
  const byAssignee = new Map<string, number>()
  for (const row of rows) {
    if (!row.assignee_id) continue
    const status = verticalStatuses.find((item) => item.id === row.status_id)
    if (status?.is_closed) continue
    byAssignee.set(row.assignee_id, (byAssignee.get(row.assignee_id) ?? 0) + 1)
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
          Home
          <InfoNote>Counts follow what you are allowed to see.</InfoNote>
        </h1>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {verticalStatuses.map((status) => {
          const count = rows.filter((row) => row.status_id === status.id).length
          return (
            <div key={status.id} className="rounded-xl border bg-background p-4">
              <p className="text-sm text-muted-foreground">{status.label}</p>
              <p className="mt-1 text-3xl font-semibold">{count}</p>
            </div>
          )
        })}
      </div>
      <div className="rounded-xl border bg-background">
        <div className="border-b px-4 py-3 text-sm font-medium">Open accounts by person</div>
        <ul>
          {[...byAssignee.entries()].length === 0 ? (
            <li className="px-4 py-3 text-sm text-muted-foreground">No open accounts.</li>
          ) : (
            [...byAssignee.entries()]
              .sort((a, b) => b[1] - a[1])
              .map(([id, count]) => (
                <li
                  key={id}
                  className="flex items-center justify-between border-t px-4 py-3 text-sm first:border-t-0"
                >
                  <span>{names.get(id) ?? "Unknown"}</span>
                  <span>{count}</span>
                </li>
              ))
          )}
        </ul>
      </div>
    </div>
  )
}

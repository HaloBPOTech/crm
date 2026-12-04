import { redirect } from "next/navigation"
import { AppShell } from "@/components/app-shell"
import { requireProfile } from "@/lib/auth"
import { loadImpersonation } from "@/lib/impersonation"
import { createClient } from "@/lib/supabase/server"
import { readWorkspace } from "@/lib/workspace"

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const profile = await requireProfile()
  if (!profile.organization_id) redirect("/setup")

  const { allowed, vertical } = await readWorkspace()
  const canSwitch = profile.role !== "sales" || allowed.length > 1
  const supabase = await createClient()
  const [{ data: beltItems }, impersonation] = await Promise.all([
    supabase
      .from("tool_belt_items")
      .select("id, tool_key, position")
      .eq("role", profile.role)
      .order("position"),
    loadImpersonation(),
  ])

  return (
    <AppShell
      fullName={profile.full_name}
      role={profile.role}
      tools={(beltItems ?? []).map((item) => ({ id: item.id, toolKey: item.tool_key }))}
      vertical={vertical}
      verticals={allowed}
      canSwitch={canSwitch}
      impersonation={impersonation}
    >
      {children}
    </AppShell>
  )
}

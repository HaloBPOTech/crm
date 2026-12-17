import { redirect } from "next/navigation"
import { MyTeam } from "@/components/team/my-team"
import { teamModel } from "@/lib/team-model"
import { createClient } from "@/lib/supabase/server"
import { requireWorkspace } from "@/lib/workspace"

export default async function MyTeamPage() {
  const { profile } = await requireWorkspace("/my-team")
  if (profile.role !== "sales" || !profile.team_lead) redirect("/")
  const supabase = await createClient()
  const { data: company } = await supabase
    .from("organizations")
    .select("team_model")
    .eq("id", profile.organization_id)
    .maybeSingle()
  if (teamModel(company?.team_model) !== "teams") redirect("/")

  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, email, team_lead, reports_to, role")
    .eq("role", "sales")
    .order("full_name")

  return (
    <MyTeam
      viewerId={profile.id}
      people={(data ?? []).map((person) => ({
        id: person.id,
        fullName: person.full_name,
        email: person.email,
        teamLead: person.team_lead,
        reportsTo: person.reports_to,
      }))}
    />
  )
}

import { redirect } from "next/navigation"
import { TeamManager } from "@/components/admin/team-manager"
import { isManager, requireProfile } from "@/lib/auth"
import { teamModel } from "@/lib/team-model"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

export default async function UsersPage() {
  const profile = await requireProfile()
  if (!isManager(profile.role)) redirect("/")
  const supabase = await createClient()

  const [people, tiers, verticals, members, company] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email, role, sales_tier_id, reports_to, team_lead")
      .order("full_name"),
    supabase.from("sales_tiers").select("id, name, rank").order("rank"),
    supabase.from("verticals").select("id, name").order("position"),
    supabase.from("vertical_members").select("profile_id, vertical_id"),
    supabase.from("organizations").select("team_model").eq("id", profile.organization_id).maybeSingle(),
  ])

  const memberships = new Map<string, string[]>()
  for (const member of members.data ?? []) {
    const list = memberships.get(member.profile_id) ?? []
    list.push(member.vertical_id)
    memberships.set(member.profile_id, list)
  }

  return (
    <TeamManager
      heading="Users"
      lede={
        teamModel(company.data?.team_model) === "teams"
          ? "Each person, the verticals they belong to, and whether they lead a team."
          : "Each person, the verticals they belong to, and the sales tier they hold there."
      }
      variant="roster"
      actorRole={profile.role}
      serviceRoleReady={Boolean(createAdminClient())}
      tiers={tiers.data ?? []}
      verticals={verticals.data ?? []}
      activeVerticalId={null}
      teamModel={teamModel(company.data?.team_model)}
      people={(people.data ?? []).map((person) => ({
        ...person,
        verticalIds: memberships.get(person.id) ?? [],
      }))}
    />
  )
}

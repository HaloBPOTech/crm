import { redirect } from "next/navigation"
import { TeamManager } from "@/components/admin/team-manager"
import { isManager } from "@/lib/auth"
import { teamModel } from "@/lib/team-model"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import { requireWorkspace } from "@/lib/workspace"

export default async function TeamPage() {
  const { profile, vertical } = await requireWorkspace("/admin/team")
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

  const model = teamModel(company.data?.team_model)

  return (
    <TeamManager
      heading="Users"
      actorRole={profile.role}
      serviceRoleReady={Boolean(createAdminClient())}
      tiers={tiers.data ?? []}
      verticals={verticals.data ?? []}
      activeVerticalId={vertical.id}
      teamModel={model}
      lede={
        model === "teams"
          ? "Roles decide what someone can open. A team lead sees the accounts under them."
          : undefined
      }
      people={(people.data ?? [])
        .map((person) => ({
          ...person,
          verticalIds: memberships.get(person.id) ?? [],
        }))
        .filter((person) => person.verticalIds.includes(vertical.id))}
    />
  )
}

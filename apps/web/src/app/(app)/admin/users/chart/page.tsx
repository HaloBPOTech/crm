import { redirect } from "next/navigation"
import { OrgChart } from "@/components/admin/org-chart"
import { isManager, requireProfile } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

export default async function OrgChartPage() {
  const profile = await requireProfile()
  if (!isManager(profile.role)) redirect("/")
  const supabase = await createClient()

  const [people, tiers, colors, verticals, members] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email, role, sales_tier_id, reports_to")
      .eq("role", "sales")
      .order("full_name"),
    supabase.from("sales_tiers").select("id, name, rank, color_id").order("rank"),
    supabase.from("vertical_colors").select("id, color"),
    supabase.from("verticals").select("id, name").order("position"),
    supabase.from("vertical_members").select("profile_id, vertical_id"),
  ])

  const memberships = new Map<string, string[]>()
  for (const member of members.data ?? []) {
    const list = memberships.get(member.profile_id) ?? []
    list.push(member.vertical_id)
    memberships.set(member.profile_id, list)
  }

  const colorById = new Map((colors.data ?? []).map((color) => [color.id, color.color]))

  return (
    <OrgChart
      verticals={verticals.data ?? []}
      tiers={(tiers.data ?? []).map((tier) => ({
        id: tier.id,
        name: tier.name,
        rank: tier.rank,
        color: (tier.color_id && colorById.get(tier.color_id)) || "#64748b",
      }))}
      people={(people.data ?? []).map((person) => ({
        id: person.id,
        fullName: person.full_name,
        email: person.email,
        salesTierId: person.sales_tier_id,
        reportsTo: person.reports_to,
        verticalIds: memberships.get(person.id) ?? [],
      }))}
    />
  )
}

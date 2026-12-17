import { redirect } from "next/navigation"
import { OrgChart } from "@/components/admin/org-chart"
import { isManager } from "@/lib/auth"
import { teamModel } from "@/lib/team-model"
import { createClient } from "@/lib/supabase/server"
import { requireWorkspace } from "@/lib/workspace"

export default async function VerticalOrgChartPage() {
  const { profile, vertical } = await requireWorkspace("/org-chart")
  if (profile.role !== "sales" && !isManager(profile.role)) redirect("/")
  const supabase = await createClient()
  const { data: company } = await supabase
    .from("organizations")
    .select("team_model")
    .eq("id", profile.organization_id)
    .maybeSingle()
  if (profile.role === "sales" && teamModel(company?.team_model) === "teams") {
    redirect(profile.team_lead ? "/my-team" : "/")
  }

  const [tiers, colors, members] = await Promise.all([
    supabase.from("sales_tiers").select("id, name, rank, color_id").order("rank"),
    supabase.from("vertical_colors").select("id, color").eq("vertical_id", vertical.id),
    profile.role === "sales"
      ? Promise.resolve({ data: null })
      : supabase.from("vertical_members").select("profile_id").eq("vertical_id", vertical.id),
  ])

  const colorById = new Map((colors.data ?? []).map((color) => [color.id, color.color]))
  const chartTiers = (tiers.data ?? []).map((tier) => ({
    id: tier.id,
    name: tier.name,
    rank: tier.rank,
    color: (tier.color_id && colorById.get(tier.color_id)) || "#64748b",
  }))

  const people =
    profile.role === "sales"
      ? await salesSlice(supabase, vertical.id)
      : await verticalSales(supabase, vertical.id, new Set((members.data ?? []).map((member) => member.profile_id)))

  return (
    <OrgChart
      lockedVerticalId={vertical.id}
      description={
        profile.role === "sales"
          ? "Your manager, you, and everyone under you."
          : undefined
      }
      verticals={[{ id: vertical.id, name: vertical.name }]}
      tiers={chartTiers}
      people={people}
    />
  )
}

async function salesSlice(
  supabase: Awaited<ReturnType<typeof createClient>>,
  verticalId: string,
) {
  const { data } = await supabase.rpc("org_chart_slice", { p_vertical: verticalId })
  return (data ?? []).map((person) => ({
    id: person.id,
    fullName: person.full_name,
    email: person.email,
    salesTierId: person.sales_tier_id,
    reportsTo: person.reports_to,
    verticalIds: [verticalId],
  }))
}

async function verticalSales(
  supabase: Awaited<ReturnType<typeof createClient>>,
  verticalId: string,
  memberIds: Set<string>,
) {
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, sales_tier_id, reports_to")
    .eq("role", "sales")
    .order("full_name")

  return (data ?? [])
    .filter((person) => memberIds.has(person.id))
    .map((person) => ({
      id: person.id,
      fullName: person.full_name,
      email: person.email,
      salesTierId: person.sales_tier_id,
      reportsTo: person.reports_to,
      verticalIds: [verticalId],
    }))
}

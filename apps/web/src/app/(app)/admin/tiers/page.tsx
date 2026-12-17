import { redirect } from "next/navigation"
import { TiersManager } from "@/components/admin/tiers-manager"
import { isManager } from "@/lib/auth"
import { teamModel } from "@/lib/team-model"
import { createClient } from "@/lib/supabase/server"
import { requireWorkspace } from "@/lib/workspace"

export default async function TiersPage() {
  const { profile, vertical } = await requireWorkspace("/admin/tiers")
  if (!isManager(profile.role)) redirect("/")
  const supabase = await createClient()
  const { data: company } = await supabase
    .from("organizations")
    .select("team_model")
    .eq("id", profile.organization_id)
    .maybeSingle()
  if (teamModel(company?.team_model) === "teams") redirect("/configuration")
  const [tiers, colors] = await Promise.all([
    supabase.from("sales_tiers").select("id, name, rank, color_id").order("rank"),
    supabase
      .from("vertical_colors")
      .select("id, name, color")
      .eq("vertical_id", vertical.id)
      .order("position"),
  ])

  return (
    <TiersManager
      verticalId={vertical.id}
      colors={colors.data ?? []}
      tiers={(tiers.data ?? []).map((tier) => ({
        id: tier.id,
        name: tier.name,
        rank: tier.rank,
        colorId: tier.color_id,
      }))}
    />
  )
}

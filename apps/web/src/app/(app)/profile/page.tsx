import { ProfileForm } from "@/components/profile-form"
import { requireProfile } from "@/lib/auth"
import { loadImpersonation } from "@/lib/impersonation"
import { createClient } from "@/lib/supabase/server"

export default async function ProfilePage() {
  const profile = await requireProfile()
  const supabase = await createClient()
  const [tier, beltItems, impersonation] = await Promise.all([
    profile.sales_tier_id
      ? supabase.from("sales_tiers").select("name").eq("id", profile.sales_tier_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("tool_belt_items").select("id, role, tool_key, position").order("position"),
    loadImpersonation(),
  ])

  return (
    <ProfileForm
      fullName={profile.full_name}
      email={profile.email}
      role={profile.role}
      tierName={tier.data?.name ?? null}
      beltItems={(beltItems.data ?? []).map((item) => ({
        id: item.id,
        role: item.role,
        toolKey: item.tool_key,
      }))}
      impersonating={impersonation !== null}
    />
  )
}

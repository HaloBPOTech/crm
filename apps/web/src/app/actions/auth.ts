"use server"

import { createClient } from "@/lib/supabase/server"

export async function claimSuperAdmin(fullName: string) {
  const supabase = await createClient()
  const { error } = await supabase.rpc("claim_super_admin", {
    p_full_name: fullName.trim() || "Owner",
  })
  if (error) return { ok: false as const, error: error.message }
  return { ok: true as const }
}

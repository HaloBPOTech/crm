import { redirect } from "next/navigation"
import type { UserRole } from "@/lib/database.types"
import { createClient } from "@/lib/supabase/server"

export async function getUser() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return user
}

export async function getProfile() {
  const user = await getUser()
  if (!user) return null

  const supabase = await createClient()
  const { data: effectiveId } = await supabase.rpc("effective_uid")
  const { data } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", effectiveId ?? user.id)
    .maybeSingle()

  return data
}

export async function requireProfile() {
  const user = await getUser()
  if (!user) redirect("/login")
  const profile = await getProfile()
  if (!profile) redirect("/setup")
  return profile
}

export function isManager(role: UserRole) {
  return role === "super_admin" || role === "admin"
}

export function canEditSales(role: UserRole) {
  return role === "super_admin" || role === "admin" || role === "sales"
}

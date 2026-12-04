"use server"

import { revalidatePath } from "next/cache"
import { cookies } from "next/headers"
import { requireProfile } from "@/lib/auth"
import type { UserRole } from "@/lib/database.types"
import { createClient } from "@/lib/supabase/server"
import { ROLE_LABELS } from "@/lib/crm"
import { VERTICAL_COOKIE, verticalCookieOptions } from "@/lib/workspace"

export type ImpersonationPerson = {
  id: string
  fullName: string
  email: string
  role: UserRole
  roleLabel: string
  tierName: string | null
}

export async function listImpersonationTargets() {
  const profile = await requireProfile()
  if (profile.role !== "super_admin") {
    return { ok: false as const, error: "Only a super admin can log in as someone." }
  }

  const supabase = await createClient()
  const [{ data: people, error }, { data: tiers }] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email, role, sales_tier_id")
      .order("full_name"),
    supabase.from("sales_tiers").select("id, name"),
  ])
  if (error) return { ok: false as const, error: error.message }

  const tierNames = new Map((tiers ?? []).map((tier) => [tier.id, tier.name]))
  return {
    ok: true as const,
    people: (people ?? [])
      .filter((person) => person.id !== profile.id)
      .map((person) => ({
        id: person.id,
        fullName: person.full_name,
        email: person.email,
        role: person.role,
        roleLabel: ROLE_LABELS[person.role],
        tierName: person.sales_tier_id ? (tierNames.get(person.sales_tier_id) ?? null) : null,
      })),
  }
}

export async function startImpersonation(targetId: string) {
  const profile = await requireProfile()
  if (profile.role !== "super_admin") {
    return { ok: false as const, error: "Only a super admin can log in as someone." }
  }

  const supabase = await createClient()
  const { error } = await supabase.rpc("start_impersonation", { p_target: targetId })
  if (error) return { ok: false as const, error: error.message }

  const { data: effectiveId } = await supabase.rpc("effective_uid")
  if (effectiveId) {
    const { data: target } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", effectiveId)
      .maybeSingle()
    if (target?.role === "sales") {
      const { data: memberships } = await supabase
        .from("vertical_members")
        .select("vertical_id")
        .eq("profile_id", effectiveId)
      const ids = (memberships ?? []).map((row) => row.vertical_id)
      const store = await cookies()
      const current = store.get(VERTICAL_COOKIE)?.value
      if (ids.length > 0 && !ids.includes(current ?? "")) {
        store.set(VERTICAL_COOKIE, ids[0], verticalCookieOptions)
      }
    }
  }

  revalidatePath("/", "layout")
  return { ok: true as const }
}

export async function stopImpersonation() {
  const supabase = await createClient()
  const { error } = await supabase.rpc("stop_impersonation")
  if (error) return { ok: false as const, error: error.message }
  revalidatePath("/", "layout")
  return { ok: true as const }
}

export async function clearImpersonation() {
  const supabase = await createClient()
  await supabase.rpc("stop_impersonation")
}

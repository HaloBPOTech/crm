import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { requireProfile } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import type { UserRole } from "@/lib/database.types"

export const VERTICAL_COOKIE = "cmr_vertical"

export const verticalCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure: process.env.NODE_ENV === "production",
  maxAge: 60 * 60 * 24 * 365,
}

export type AllowedVertical = { id: string; name: string; position: number; brandName: string | null }

export function safeNext(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/"
  }
  return value
}

export async function listAllowedVerticals(profile: { id: string; role: UserRole }) {
  const supabase = await createClient()
  if (profile.role === "sales") {
    const { data: memberships } = await supabase
      .from("vertical_members")
      .select("vertical_id")
      .eq("profile_id", profile.id)
    const ids = (memberships ?? []).map((row) => row.vertical_id)
    if (ids.length === 0) return []
    const { data } = await supabase
      .from("verticals")
      .select("id, name, position, brand_name")
      .in("id", ids)
      .order("position")
    return (data ?? []).map((vertical) => ({
      id: vertical.id,
      name: vertical.name,
      position: vertical.position,
      brandName: vertical.brand_name,
    }))
  }

  const { data } = await supabase
    .from("verticals")
    .select("id, name, position, brand_name")
    .order("position")
  return (data ?? []).map((vertical) => ({
    id: vertical.id,
    name: vertical.name,
    position: vertical.position,
    brandName: vertical.brand_name,
  }))
}

export async function readWorkspace() {
  const profile = await requireProfile()
  const allowed = await listAllowedVerticals(profile)
  const store = await cookies()
  const selectedId = store.get(VERTICAL_COOKIE)?.value
  const vertical =
    allowed.find((item) => item.id === selectedId) ??
    (allowed.length === 1 ? allowed[0] : null)
  return { profile, allowed, vertical }
}

export async function requireWorkspace(nextPath: string) {
  const workspace = await readWorkspace()
  if (!workspace.vertical) {
    if (workspace.profile.role === "sales" && workspace.allowed.length === 1) {
      redirect(`/enter/use?next=${encodeURIComponent(nextPath)}`)
    }
    redirect("/enter")
  }
  return { ...workspace, vertical: workspace.vertical }
}

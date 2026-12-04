import type { Json } from "@/lib/database.types"
import { createClient } from "@/lib/supabase/server"

export type Impersonation = {
  actorName: string
  targetName: string
}

export function readImpersonation(value: Json | null): Impersonation | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const actorName = value.actorName
  const targetName = value.targetName
  if (typeof actorName !== "string" || typeof targetName !== "string") return null
  return { actorName, targetName }
}

export async function loadImpersonation() {
  const supabase = await createClient()
  const { data } = await supabase.rpc("current_impersonation")
  return readImpersonation(data)
}

"use server"

import { revalidatePath } from "next/cache"
import { requireProfile } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

export async function updateMyName(fullName: string) {
  const profile = await requireProfile()
  const trimmed = fullName.trim()
  if (!trimmed) return { ok: false as const, error: "Enter your name." }
  const supabase = await createClient()
  const { error } = await supabase
    .from("profiles")
    .update({ full_name: trimmed })
    .eq("id", profile.id)
  if (error) return { ok: false as const, error: error.message }
  revalidatePath("/profile")
  revalidatePath("/", "layout")
  return { ok: true as const }
}

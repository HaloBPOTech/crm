"use server"

import { revalidatePath } from "next/cache"
import { getProfile } from "@/lib/auth"
import { explainError } from "@/lib/crm"
import { teamModel } from "@/lib/team-model"
import { createAdminClient, secretKeyMissingMessage } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import { readWorkspace } from "@/lib/workspace"

export async function createDirectReport(input: {
  fullName: string
  email: string
  password: string
  teamLead: boolean
}) {
  const profile = await getProfile()
  if (!profile || profile.role !== "sales" || !profile.team_lead) {
    return { ok: false as const, error: "You cannot add someone to this team." }
  }

  const fullName = input.fullName.trim()
  const email = input.email.trim().toLowerCase()
  if (!fullName || !email) return { ok: false as const, error: "Name and email are required." }
  if (input.password.length < 8) {
    return { ok: false as const, error: "Use a password of at least 8 characters." }
  }

  const supabase = await createClient()
  const { data: company } = await supabase
    .from("organizations")
    .select("team_model")
    .eq("id", profile.organization_id)
    .maybeSingle()
  if (teamModel(company?.team_model) !== "teams") {
    return { ok: false as const, error: "This company is not using teams." }
  }

  const { vertical } = await readWorkspace()
  if (!vertical) return { ok: false as const, error: "Choose a vertical first." }
  const { data: membership } = await supabase
    .from("vertical_members")
    .select("profile_id")
    .eq("vertical_id", vertical.id)
    .eq("profile_id", profile.id)
    .maybeSingle()
  if (!membership) return { ok: false as const, error: "You are not on this vertical." }

  const admin = createAdminClient()
  if (!admin) return { ok: false as const, error: secretKeyMissingMessage() }
  const { data, error: createError } = await admin.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
  })
  if (createError || !data.user) {
    return { ok: false as const, error: createError?.message ?? "Could not create the login." }
  }

  const userId = data.user.id
  const { error: insertError } = await supabase.from("profiles").insert({
    id: userId,
    organization_id: profile.organization_id,
    email,
    full_name: fullName,
    role: "sales",
    reports_to: profile.id,
    team_lead: input.teamLead,
  })
  if (insertError) {
    await admin.auth.admin.deleteUser(userId)
    return { ok: false as const, error: explainError(insertError.message) }
  }

  const { error: memberError } = await supabase.from("vertical_members").insert({
    vertical_id: vertical.id,
    profile_id: userId,
  })
  if (memberError) {
    await supabase.from("profiles").delete().eq("id", userId)
    await admin.auth.admin.deleteUser(userId)
    return { ok: false as const, error: explainError(memberError.message) }
  }

  revalidatePath("/my-team")
  return { ok: true as const }
}

export async function setDirectTeamLead(personId: string, teamLead: boolean) {
  const profile = await getProfile()
  if (!profile || profile.role !== "sales" || !profile.team_lead) {
    return { ok: false as const, error: "You cannot change this team." }
  }
  const supabase = await createClient()
  const { data: company } = await supabase
    .from("organizations")
    .select("team_model")
    .eq("id", profile.organization_id)
    .maybeSingle()
  if (teamModel(company?.team_model) !== "teams") {
    return { ok: false as const, error: "This company is not using teams." }
  }

  const { data, error } = await supabase
    .from("profiles")
    .update({ team_lead: teamLead })
    .eq("id", personId)
    .eq("reports_to", profile.id)
    .select("id")
  if (error) return { ok: false as const, error: explainError(error.message) }
  if (!data?.length) return { ok: false as const, error: "You can only change a direct report." }
  revalidatePath("/my-team")
  return { ok: true as const }
}

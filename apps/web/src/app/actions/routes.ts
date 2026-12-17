"use server"

import { revalidatePath } from "next/cache"
import { getProfile, isManager } from "@/lib/auth"
import { explainError } from "@/lib/crm"
import { matchMode, ruleKeyError, ruleValue, type MatchMode, type RuleKind } from "@/lib/routes/model"
import { createClient } from "@/lib/supabase/server"

function refresh(verticalId: string) {
  revalidatePath("/configuration")
  revalidatePath(`/admin/verticals/${verticalId}`)
}

async function manager() {
  const profile = await getProfile()
  if (!profile || !isManager(profile.role)) return null
  return profile
}

function priorityError(priority: number) {
  if (!Number.isInteger(priority) || priority < -10000 || priority > 10000) {
    return "Priority must be a whole number from -10000 to 10000."
  }
  return null
}

async function routeOnVertical(verticalId: string, routeId: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from("routes")
    .select("id, organization_id")
    .eq("id", routeId)
    .eq("vertical_id", verticalId)
    .maybeSingle()
  return data
}

export async function saveRoute(input: {
  verticalId: string
  id?: string
  name: string
  priority: number
  matchMode: MatchMode
  enabled: boolean
}) {
  const profile = await manager()
  if (!profile) return { ok: false as const, error: "You cannot change routes." }
  const name = input.name.trim()
  if (!name || name.length > 80) return { ok: false as const, error: "Route names must be 1 to 80 characters." }
  const priority = priorityError(input.priority)
  if (priority) return { ok: false as const, error: priority }
  const mode = matchMode(input.matchMode)

  const supabase = await createClient()
  const { data: vertical } = await supabase
    .from("verticals")
    .select("id, organization_id")
    .eq("id", input.verticalId)
    .maybeSingle()
  if (!vertical || vertical.organization_id !== profile.organization_id) {
    return { ok: false as const, error: "That vertical is not available." }
  }

  const payload = {
    name,
    priority: input.priority,
    match_mode: mode,
    enabled: input.enabled,
  }
  const result = input.id
    ? await supabase
        .from("routes")
        .update(payload)
        .eq("id", input.id)
        .eq("vertical_id", input.verticalId)
        .select("id")
        .maybeSingle()
    : await supabase
        .from("routes")
        .insert({
          ...payload,
          organization_id: profile.organization_id,
          vertical_id: input.verticalId,
        })
        .select("id")
        .maybeSingle()
  if (result.error) {
    if (result.error.message.includes("routes_vertical_id_name")) {
      return { ok: false as const, error: "A route with that name already exists." }
    }
    return { ok: false as const, error: explainError(result.error.message) }
  }
  if (!result.data) return { ok: false as const, error: "That route is not available." }
  refresh(input.verticalId)
  return { ok: true as const, id: result.data.id }
}

export async function deleteRoute(verticalId: string, routeId: string) {
  const profile = await manager()
  if (!profile) return { ok: false as const, error: "You cannot change routes." }
  const supabase = await createClient()
  const { error } = await supabase.from("routes").delete().eq("id", routeId).eq("vertical_id", verticalId)
  if (error) return { ok: false as const, error: explainError(error.message) }
  refresh(verticalId)
  return { ok: true as const }
}

export async function addRoutingRule(input: {
  verticalId: string
  routeId: string
  templateId?: string
  key: string
  kind: RuleKind
  raw: string
}) {
  const profile = await manager()
  if (!profile) return { ok: false as const, error: "You cannot change routes." }
  const keyError = ruleKeyError(input.key)
  if (keyError) return { ok: false as const, error: keyError }
  const parsed = ruleValue(input.kind, input.raw)
  if (!parsed.ok) return parsed
  const route = await routeOnVertical(input.verticalId, input.routeId)
  if (!route) return { ok: false as const, error: "That route is not available." }

  const supabase = await createClient()
  if (input.templateId) {
    const { data: member } = await supabase
      .from("route_templates")
      .select("template_id")
      .eq("route_id", input.routeId)
      .eq("template_id", input.templateId)
      .maybeSingle()
    if (!member) return { ok: false as const, error: "That template is not on this route." }
    const { error } = await supabase.from("route_template_rules").insert({
      organization_id: route.organization_id,
      route_id: input.routeId,
      template_id: input.templateId,
      key: input.key.trim(),
      value: parsed.value,
    })
    if (error) return { ok: false as const, error: explainError(error.message) }
  } else {
    const { error } = await supabase.from("route_rules").insert({
      organization_id: route.organization_id,
      route_id: input.routeId,
      key: input.key.trim(),
      value: parsed.value,
    })
    if (error) return { ok: false as const, error: explainError(error.message) }
  }
  refresh(input.verticalId)
  return { ok: true as const }
}

export async function deleteRoutingRule(input: {
  verticalId: string
  routeId: string
  ruleId: string
  templateId?: string
}) {
  const profile = await manager()
  if (!profile) return { ok: false as const, error: "You cannot change routes." }
  const route = await routeOnVertical(input.verticalId, input.routeId)
  if (!route) return { ok: false as const, error: "That route is not available." }
  const supabase = await createClient()
  const { error } = input.templateId
    ? await supabase
        .from("route_template_rules")
        .delete()
        .eq("id", input.ruleId)
        .eq("route_id", input.routeId)
        .eq("template_id", input.templateId)
    : await supabase.from("route_rules").delete().eq("id", input.ruleId).eq("route_id", input.routeId)
  if (error) return { ok: false as const, error: explainError(error.message) }
  refresh(input.verticalId)
  return { ok: true as const }
}

export async function saveRouteTemplate(input: {
  verticalId: string
  routeId: string
  templateId: string
  priority: number
  matchMode: MatchMode
}) {
  const profile = await manager()
  if (!profile) return { ok: false as const, error: "You cannot change routes." }
  const priority = priorityError(input.priority)
  if (priority) return { ok: false as const, error: priority }
  const route = await routeOnVertical(input.verticalId, input.routeId)
  if (!route) return { ok: false as const, error: "That route is not available." }

  const supabase = await createClient()
  const { data: template } = await supabase
    .from("signing_templates")
    .select("id")
    .eq("id", input.templateId)
    .eq("vertical_id", input.verticalId)
    .maybeSingle()
  if (!template) return { ok: false as const, error: "That template is not on this vertical." }

  const { error } = await supabase.from("route_templates").upsert(
    {
      route_id: input.routeId,
      template_id: input.templateId,
      organization_id: route.organization_id,
      priority: input.priority,
      match_mode: matchMode(input.matchMode),
    },
    { onConflict: "route_id,template_id" },
  )
  if (error) return { ok: false as const, error: explainError(error.message) }
  refresh(input.verticalId)
  return { ok: true as const }
}

export async function removeRouteTemplate(verticalId: string, routeId: string, templateId: string) {
  const profile = await manager()
  if (!profile) return { ok: false as const, error: "You cannot change routes." }
  const route = await routeOnVertical(verticalId, routeId)
  if (!route) return { ok: false as const, error: "That route is not available." }
  const supabase = await createClient()
  const { error } = await supabase
    .from("route_templates")
    .delete()
    .eq("route_id", routeId)
    .eq("template_id", templateId)
  if (error) return { ok: false as const, error: explainError(error.message) }
  refresh(verticalId)
  return { ok: true as const }
}

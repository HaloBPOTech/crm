import { ensureVerticalIdentifiers } from "@/app/actions/api-access"
import type { ApiKeyRow, ApiPerson } from "@/components/admin/api-access-editor"
import { ROLE_LABELS } from "@/lib/crm"
import { assembleRoutes } from "@/lib/routes/model"
import { parseTemplateDocuments } from "@/lib/signing/mapping"
import { profileView } from "@/lib/sync/profile"
import { teamModel } from "@/lib/team-model"
import { createClient } from "@/lib/supabase/server"

export async function loadVerticalConfig(id: string) {
  await ensureVerticalIdentifiers(id)
  const supabase = await createClient()
  const [vertical, statuses, sections, fields, documentTypes, colors, lists, listValues, connections, templates, signingFields, lawFirms, relationships, members, profiles, identifiersResult, keys, syncProfiles, routes] =
    await Promise.all([
      supabase.from("verticals").select("id, name, brand_name, relationship_label, organization_id").eq("id", id).maybeSingle(),
      supabase.from("statuses").select("*").eq("vertical_id", id).order("position"),
      supabase.from("form_sections").select("*").eq("vertical_id", id).order("position"),
      supabase.from("form_fields").select("*").eq("vertical_id", id).order("position"),
      supabase.from("document_types").select("*").eq("vertical_id", id).order("position"),
      supabase.from("vertical_colors").select("id, name, color").eq("vertical_id", id).order("position"),
      supabase.from("vertical_lists").select("id, name").eq("vertical_id", id).order("position"),
      supabase
        .from("vertical_list_values")
        .select("id, list_id, value")
        .eq("vertical_id", id)
        .order("position"),
      supabase
        .from("signing_connections")
        .select("id, name, provider, enabled")
        .order("created_at", { ascending: true }),
      supabase
        .from("signing_templates")
        .select("id, name, connection_id, law_firm_id, enabled, documents")
        .eq("vertical_id", id)
        .order("name"),
      supabase.from("signing_fields").select("id, name").eq("vertical_id", id).order("position"),
      supabase.from("law_firms").select("id, name").eq("vertical_id", id).order("position"),
      supabase
        .from("account_relationships")
        .select("id, label, role, position")
        .eq("vertical_id", id)
        .order("position"),
      supabase.from("vertical_members").select("profile_id").eq("vertical_id", id),
      supabase.from("profiles").select("id, full_name, email, role"),
      supabase
        .from("profile_identifiers")
        .select("id, profile_id, value, kind")
        .eq("vertical_id", id)
        .order("created_at"),
      supabase
        .from("api_keys")
        .select("id, name, key_prefix, master, scopes, created_at")
        .eq("vertical_id", id)
        .order("created_at", { ascending: false }),
      supabase
        .from("external_sync_profiles")
        .select(
          "id, name, enabled, method, url_template, content_type, timeout_ms, headers, query, body_template, auth_type, auth_key_name, auth_username, credentials_ciphertext, extractors, mappings",
        )
        .eq("vertical_id", id)
        .order("position"),
      supabase
        .from("routes")
        .select("id, name, priority, match_mode, enabled")
        .eq("vertical_id", id)
        .order("priority", { ascending: false })
        .order("name"),
    ])

  if (!vertical.data) return null

  const { data: company } = await supabase
    .from("organizations")
    .select("team_model")
    .eq("id", vertical.data.organization_id)
    .maybeSingle()

  const routeIds = (routes.data ?? []).map((route) => route.id)
  const [routeRules, routeTemplates, routeTemplateRules] = routeIds.length
    ? await Promise.all([
        supabase
          .from("route_rules")
          .select("id, route_id, key, value, position")
          .in("route_id", routeIds)
          .order("position"),
        supabase
          .from("route_templates")
          .select("route_id, template_id, priority, match_mode")
          .in("route_id", routeIds),
        supabase
          .from("route_template_rules")
          .select("id, route_id, template_id, key, value, position")
          .in("route_id", routeIds)
          .order("position"),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }]

  const relationshipIds = (relationships.data ?? []).map((entry) => entry.id)
  const used = relationshipIds.length
    ? await supabase
        .from("account_group_members")
        .select("relationship_id")
        .in("relationship_id", relationshipIds)
    : { data: [] as { relationship_id: string | null }[] }
  const usedIds = new Set((used.data ?? []).map((row) => row.relationship_id).filter(Boolean))

  const memberIds = new Set((members.data ?? []).map((row) => row.profile_id))
  const identifiers = identifiersResult.data ?? []
  const apiPeople: ApiPerson[] = (profiles.data ?? [])
    .filter(
      (person) =>
        memberIds.has(person.id) || person.role === "admin" || person.role === "super_admin",
    )
    .filter((person): person is typeof person & { role: keyof typeof ROLE_LABELS } =>
      person.role in ROLE_LABELS,
    )
    .map((person) => ({
      id: person.id,
      fullName: person.full_name?.trim() || person.email,
      email: person.email,
      role: person.role,
      internalIdentifier:
        identifiers.find((row) => row.profile_id === person.id && row.kind === "internal")?.value ??
        null,
      externalIdentifiers: identifiers
        .filter((row) => row.profile_id === person.id && row.kind === "external")
        .map((row) => ({ id: row.id, value: row.value })),
    }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName))

  const keyIds = (keys.data ?? []).map((key) => key.id)
  const keyPeople = keyIds.length
    ? await supabase.from("api_key_profiles").select("key_id, profile_id").in("key_id", keyIds)
    : { data: [] as { key_id: string; profile_id: string }[] }
  const apiKeys: ApiKeyRow[] = (keys.data ?? []).map((key) => ({
    id: key.id,
    name: key.name,
    prefix: key.key_prefix,
    master: key.master,
    scopes: key.scopes ?? [],
    createdAt: key.created_at,
    profileIds: (keyPeople.data ?? [])
      .filter((row) => row.key_id === key.id)
      .map((row) => row.profile_id),
  }))

  return {
    vertical: {
      id: vertical.data.id,
      name: vertical.data.name,
      brandName: vertical.data.brand_name ?? "",
      relationshipLabel: vertical.data.relationship_label || "Relationship",
    },
    teamModel: teamModel(company?.team_model),
    statuses: statuses.data ?? [],
    sections: sections.data ?? [],
    fields: fields.data ?? [],
    documentTypes: documentTypes.data ?? [],
    colors: colors.data ?? [],
    lists: lists.data ?? [],
    listValues: (listValues.data ?? []).map((value) => ({
      id: value.id,
      listId: value.list_id,
      value: value.value,
    })),
    signingFields: signingFields.data ?? [],
    lawFirms: lawFirms.data ?? [],
    relationships: (relationships.data ?? []).map((entry) => ({
      id: entry.id,
      label: entry.label,
      role: entry.role === "sub" ? ("sub" as const) : ("co_primary" as const),
      position: entry.position,
      used: usedIds.has(entry.id),
    })),
    signingConnections: connections.data ?? [],
    signingTemplates: (templates.data ?? []).map((template) => ({
      id: template.id,
      name: template.name,
      connectionId: template.connection_id,
      lawFirmId: template.law_firm_id ?? "",
      enabled: template.enabled,
      documents: parseTemplateDocuments(template.documents) ?? [],
    })),
    apiPeople,
    apiKeys,
    syncProfiles: (syncProfiles.data ?? []).map((row) => profileView(row)),
    routes: assembleRoutes({
      routes: routes.data ?? [],
      rules: routeRules.data ?? [],
      templates: routeTemplates.data ?? [],
      templateRules: routeTemplateRules.data ?? [],
    }),
  }
}

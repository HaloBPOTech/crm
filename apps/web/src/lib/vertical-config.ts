import { parseTemplateDocuments } from "@/lib/signing/mapping"
import { createClient } from "@/lib/supabase/server"

export async function loadVerticalConfig(id: string) {
  const supabase = await createClient()
  const [vertical, statuses, sections, fields, documentTypes, colors, lists, listValues, connections, templates, signingFields, lawFirms] =
    await Promise.all([
      supabase.from("verticals").select("id, name, brand_name").eq("id", id).maybeSingle(),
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
    ])

  if (!vertical.data) return null

  return {
    vertical: {
      id: vertical.data.id,
      name: vertical.data.name,
      brandName: vertical.data.brand_name ?? "",
    },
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
    signingConnections: connections.data ?? [],
    signingTemplates: (templates.data ?? []).map((template) => ({
      id: template.id,
      name: template.name,
      connectionId: template.connection_id,
      lawFirmId: template.law_firm_id ?? "",
      enabled: template.enabled,
      documents: parseTemplateDocuments(template.documents) ?? [],
    })),
  }
}

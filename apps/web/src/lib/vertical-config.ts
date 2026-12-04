import { createClient } from "@/lib/supabase/server"

export async function loadVerticalConfig(id: string) {
  const supabase = await createClient()
  const [vertical, statuses, sections, fields, documentTypes, colors, lists, listValues] =
    await Promise.all([
      supabase.from("verticals").select("id, name").eq("id", id).maybeSingle(),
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
    ])

  if (!vertical.data) return null

  return {
    vertical: vertical.data,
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
  }
}

import { redirect } from "next/navigation"
import { VerticalsManager } from "@/components/admin/verticals-manager"
import { isManager, requireProfile } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

export default async function AdminPage() {
  const profile = await requireProfile()
  if (!isManager(profile.role)) redirect("/")
  const supabase = await createClient()
  const [verticals, statuses, fields, documents, members] = await Promise.all([
    supabase.from("verticals").select("id, name").order("position"),
    supabase.from("statuses").select("vertical_id"),
    supabase.from("form_fields").select("vertical_id"),
    supabase.from("document_types").select("vertical_id"),
    supabase.from("vertical_members").select("vertical_id"),
  ])

  function count(rows: { vertical_id: string }[] | null, id: string) {
    return (rows ?? []).filter((row) => row.vertical_id === id).length
  }

  return (
    <VerticalsManager
      verticals={(verticals.data ?? []).map((vertical) => ({
        id: vertical.id,
        name: vertical.name,
        statuses: count(statuses.data, vertical.id),
        fields: count(fields.data, vertical.id),
        documents: count(documents.data, vertical.id),
        people: count(members.data, vertical.id),
      }))}
    />
  )
}

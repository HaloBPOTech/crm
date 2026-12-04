import { notFound, redirect } from "next/navigation"
import { VerticalEditor } from "@/components/admin/vertical-editor"
import { isManager, requireProfile } from "@/lib/auth"
import { loadVerticalConfig } from "@/lib/vertical-config"

export default async function VerticalPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const profile = await requireProfile()
  if (!isManager(profile.role)) redirect("/")
  const { id } = await params
  const config = await loadVerticalConfig(id)
  if (!config) notFound()

  return <VerticalEditor {...config} back={{ href: "/admin", label: "Verticals" }} />
}

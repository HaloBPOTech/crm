import { redirect } from "next/navigation"
import { VerticalEditor } from "@/components/admin/vertical-editor"
import { isManager } from "@/lib/auth"
import { loadVerticalConfig } from "@/lib/vertical-config"
import { requireWorkspace } from "@/lib/workspace"

export default async function ConfigurationPage() {
  const { profile, vertical } = await requireWorkspace("/configuration")
  if (!isManager(profile.role)) redirect("/")
  const config = await loadVerticalConfig(vertical.id)
  if (!config) redirect("/enter")

  return <VerticalEditor {...config} />
}

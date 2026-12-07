export type SignNowFolderRef = {
  id: string
  name: string
  teamName: string
}

export type SignNowTemplateOption = {
  id: string
  name: string
  folderName: string
}

const SKIP_FOLDERS = new Set(["Documents", "Archive", "Trash Bin", "Root Folder", "Root"])

type SignNowFolder = {
  id?: string
  name?: string
  team_id?: string
  team_name?: string
  template_count?: string | number
  sub_folders?: SignNowFolder[]
  folders?: SignNowFolder[]
}

export function signNowFolderLabel(folder: { name: string; teamName: string }) {
  return folder.teamName ? `${folder.teamName} / ${folder.name}` : folder.name
}

function asFolder(item: unknown, inheritedTeam = ""): SignNowFolderRef | null {
  if (!item || typeof item !== "object") return null
  const folder = item as SignNowFolder
  const name = folder.name?.trim() || ""
  const teamName = folder.team_name?.trim() || inheritedTeam
  if (!folder.id) return null
  if (SKIP_FOLDERS.has(name) && !teamName) return null
  const count = Number(folder.template_count ?? 0)
  const teamFolder = Boolean(folder.team_id || folder.team_name || inheritedTeam)
  if (!teamFolder && name !== "Templates" && name !== "Team Templates" && count <= 0) return null
  return { id: folder.id, name: name || "Folder", teamName }
}

export function signNowTemplateFolders(value: unknown): SignNowFolderRef[] {
  const found: SignNowFolderRef[] = []
  const seen = new Set<string>()
  const walk = (rows: unknown, inheritedTeam = "") => {
    if (!Array.isArray(rows)) return
    for (const item of rows) {
      const folder = asFolder(item, inheritedTeam)
      if (folder && !seen.has(folder.id)) {
        seen.add(folder.id)
        found.push(folder)
      }
      if (item && typeof item === "object") {
        const row = item as SignNowFolder
        const team = row.team_name?.trim() || inheritedTeam
        walk(row.sub_folders, team)
        walk(row.folders, team)
      }
    }
  }
  walk(value)
  return found
}

export function signNowTeamSeeds(value: unknown): SignNowFolderRef[] {
  if (!value || typeof value !== "object") return []
  const teams = (value as { teams?: unknown }).teams
  if (!Array.isArray(teams)) return []
  const found: SignNowFolderRef[] = []
  const seen = new Set<string>()
  for (const team of teams) {
    if (!team || typeof team !== "object") continue
    const row = team as {
      name?: string
      team_options?: { team_default_document_folder?: string }
    }
    const id = row.team_options?.team_default_document_folder?.trim() || ""
    if (!id || seen.has(id)) continue
    seen.add(id)
    found.push({
      id,
      name: "Team Documents",
      teamName: row.name?.trim() || "",
    })
  }
  return found
}

export function signNowSearchFolderIds(value: unknown): string[] {
  if (!value || typeof value !== "object") return []
  const data = (value as { data?: unknown }).data
  if (!Array.isArray(data)) return []
  const ids: string[] = []
  const seen = new Set<string>()
  for (const item of data) {
    if (!item || typeof item !== "object") continue
    const row = item as { entity_type?: string; folder_id?: string }
    if (row.entity_type !== "template" && row.entity_type !== "dgt") continue
    const id = row.folder_id?.trim() || ""
    if (!id || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  return ids
}

export function signNowSearchPageCount(value: unknown): number {
  if (!value || typeof value !== "object") return 1
  const total = (value as { meta?: { pagination?: { total_pages?: number } } }).meta?.pagination
    ?.total_pages
  if (typeof total !== "number" || !Number.isFinite(total) || total < 1) return 1
  return Math.min(Math.floor(total), 20)
}

export function signNowChildFolders(value: unknown, inheritedTeam = ""): SignNowFolderRef[] {
  if (!Array.isArray(value)) return []
  const found: SignNowFolderRef[] = []
  for (const item of value) {
    if (!item || typeof item !== "object") continue
    const folder = item as SignNowFolder
    const name = folder.name?.trim() || ""
    const teamName = folder.team_name?.trim() || inheritedTeam
    if (!folder.id || (SKIP_FOLDERS.has(name) && !teamName)) continue
    found.push({ id: folder.id, name: name || "Folder", teamName })
  }
  return found
}

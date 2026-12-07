export type DocuSignPrefillField = {
  name: string
  required: boolean
}

const OTHER_RECIPIENTS = [
  "carbonCopies",
  "certifiedDeliveries",
  "agents",
  "editors",
  "intermediaries",
  "witnesses",
  "notaries",
] as const

export function docusignTemplateFields(template: unknown): {
  fields: DocuSignPrefillField[]
  roleName: string
  roleNames: string[]
  extraRoles: string[]
} {
  const recipients =
    template && typeof template === "object"
      ? (template as { recipients?: unknown }).recipients
      : null
  const signers = recipientRows(recipients, "signers")
  const roleNames = unique(signers.map((row) => row.roleName))
  const extraRoles = unique(
    OTHER_RECIPIENTS.flatMap((key) => recipientRows(recipients, key).map((row) => row.roleName)),
  )
  const byName = new Map<string, DocuSignPrefillField>()
  for (const signer of signers) {
    for (const tab of signer.textTabs) {
      const existing = byName.get(tab.name)
      if (existing) existing.required = existing.required || tab.required
      else byName.set(tab.name, { ...tab })
    }
  }
  const fields = [...byName.values()].sort(
    (left, right) => Number(right.required) - Number(left.required) || left.name.localeCompare(right.name),
  )
  return {
    fields,
    roleName: roleNames.find((name) => name.toLowerCase() === "recipient 1") ?? roleNames[0] ?? "",
    roleNames,
    extraRoles,
  }
}

export function docusignSingleSignerError(roleNames: readonly string[], extraRoles: readonly string[]) {
  if (roleNames.length === 1 && extraRoles.length === 0) return null
  return "Use a DocuSign template with one signer and no other recipients."
}

function recipientRows(recipients: unknown, key: string) {
  if (!recipients || typeof recipients !== "object") return []
  const rows = (recipients as Record<string, unknown>)[key]
  if (!Array.isArray(rows)) return []
  return rows.flatMap((item) => {
    if (!item || typeof item !== "object") return []
    const row = item as { roleName?: unknown; tabs?: unknown }
    const roleName = typeof row.roleName === "string" ? row.roleName.trim() : ""
    if (!roleName) return []
    return [{ roleName, textTabs: textTabs(row.tabs) }]
  })
}

function textTabs(value: unknown): DocuSignPrefillField[] {
  if (!value || typeof value !== "object") return []
  const tabs = (value as { textTabs?: unknown }).textTabs
  if (!Array.isArray(tabs)) return []
  const fields: DocuSignPrefillField[] = []
  for (const item of tabs) {
    if (!item || typeof item !== "object") continue
    const tab = item as { tabLabel?: unknown; required?: unknown }
    const name = typeof tab.tabLabel === "string" ? tab.tabLabel.trim() : ""
    if (!name) continue
    fields.push({ name, required: tab.required === true || tab.required === "true" })
  }
  return fields
}

function unique(names: string[]) {
  const seen = new Set<string>()
  const result: string[] = []
  for (const name of names) {
    if (seen.has(name)) continue
    seen.add(name)
    result.push(name)
  }
  return result
}

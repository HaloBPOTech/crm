export type SignNowPrefillField = {
  name: string
  required: boolean
}

const PREFILL_TYPES = new Set(["text"])

export function signNowPrefillFields(document: unknown): {
  fields: SignNowPrefillField[]
  roleName: string
  roleNames: string[]
  extraRoles: string[]
} {
  if (!document || typeof document !== "object") {
    return { fields: [], roleName: "Recipient 1", roleNames: ["Recipient 1"], extraRoles: [] }
  }
  const record = document as { fields?: unknown; roles?: unknown }
  const byName = new Map<string, SignNowPrefillField>()
  if (Array.isArray(record.fields)) {
    for (const item of record.fields) {
      if (!item || typeof item !== "object") continue
      const field = item as { type?: unknown; json_attributes?: unknown }
      const type = typeof field.type === "string" ? field.type.toLowerCase() : ""
      if (!PREFILL_TYPES.has(type)) continue
      const attributes =
        field.json_attributes && typeof field.json_attributes === "object"
          ? (field.json_attributes as { name?: unknown; required?: unknown })
          : null
      const name = typeof attributes?.name === "string" ? attributes.name.trim() : ""
      if (!name) continue
      const required = isRequired(attributes?.required)
      const existing = byName.get(name)
      if (existing) existing.required = existing.required || required
      else byName.set(name, { name, required })
    }
  }
  const fields = [...byName.values()].sort(
    (left, right) => Number(right.required) - Number(left.required) || left.name.localeCompare(right.name),
  )
  const roleNames = signNowRoleNames(record.roles, record.fields)
  return { fields, roleName: preferredRoleName(roleNames), roleNames, extraRoles: [] as string[] }
}

function signNowRoleNames(roles: unknown, fields: unknown) {
  const fromRoles = namedValues(roles, "name")
  if (fromRoles.length > 0) return fromRoles
  const fromFields = namedValues(fields, "role")
  return fromFields.length > 0 ? fromFields : ["Recipient 1"]
}

function preferredRoleName(names: readonly string[]) {
  return names.find((name) => name.toLowerCase() === "recipient 1") ?? names[0] ?? "Recipient 1"
}

function namedValues(value: unknown, key: "name" | "role") {
  if (!Array.isArray(value)) return []
  const names: string[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (!item || typeof item !== "object") continue
    const raw = (item as { name?: unknown; role?: unknown })[key]
    if (typeof raw !== "string") continue
    const name = raw.trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    names.push(name)
  }
  return names
}

function isRequired(value: unknown) {
  return value === true || value === 1 || value === "1" || value === "true"
}

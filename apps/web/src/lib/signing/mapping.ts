export type IntakeValue = string | boolean | string[]
export type IntakeDraft = Record<string, IntakeValue>

export type AccountFieldKey = "name" | "phone" | "email" | "state"

export type FieldMappingSource =
  | { type: "intake"; key: string }
  | { type: "account"; key: AccountFieldKey }
  | { type: "static"; value: string }
  | { type: "template"; value: string }
  | { type: "unset" }

export type FieldMapping = {
  target: string
  source: FieldMappingSource
  required: boolean
}

export type SigningTemplateDocument = {
  externalTemplateId: string
  roleName: string
  mappings: FieldMapping[]
}

export type AccountSigningFields = {
  name: string
  phone: string
  email: string
  state: string
}

export type ResolvedField = {
  field_name: string
  prefilled_text: string
}

export type MappingResult = {
  fields: ResolvedField[]
  missing: string[]
  warnings: string[]
}

const ACCOUNT_KEYS = new Set<AccountFieldKey>(["name", "phone", "email", "state"])

export function isSigningTemplateDocument(value: unknown): value is SigningTemplateDocument {
  if (!value || typeof value !== "object") return false
  const row = value as Partial<SigningTemplateDocument>
  return (
    typeof row.externalTemplateId === "string" &&
    row.externalTemplateId.trim().length > 0 &&
    typeof row.roleName === "string" &&
    Array.isArray(row.mappings)
  )
}

export function parseTemplateDocuments(value: unknown): SigningTemplateDocument[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const documents: SigningTemplateDocument[] = []
  for (const item of value) {
    if (!isSigningTemplateDocument(item)) return null
    const mappings: FieldMapping[] = []
    for (const mapping of item.mappings) {
      const parsed = parseMapping(mapping)
      if (!parsed) return null
      mappings.push(parsed)
    }
    documents.push({
      externalTemplateId: item.externalTemplateId.trim(),
      roleName: item.roleName.trim() || "Recipient 1",
      mappings,
    })
  }
  return documents
}

function parseMapping(value: unknown): FieldMapping | null {
  if (!value || typeof value !== "object") return null
  const row = value as Partial<FieldMapping>
  if (typeof row.target !== "string" || !row.target.trim()) return null
  if (typeof row.required !== "boolean") return null
  const source = row.source
  if (!source || typeof source !== "object") return null
  if (source.type === "intake" && typeof source.key === "string" && source.key.trim()) {
    return {
      target: row.target.trim(),
      required: row.required,
      source: { type: "intake", key: source.key.trim() },
    }
  }
  if (source.type === "account" && ACCOUNT_KEYS.has(source.key as AccountFieldKey)) {
    return {
      target: row.target.trim(),
      required: row.required,
      source: { type: "account", key: source.key as AccountFieldKey },
    }
  }
  if (source.type === "static" && typeof source.value === "string") {
    return {
      target: row.target.trim(),
      required: row.required,
      source: { type: "static", value: source.value },
    }
  }
  if (source.type === "template" && typeof source.value === "string") {
    return {
      target: row.target.trim(),
      required: row.required,
      source: { type: "template", value: source.value },
    }
  }
  if (source.type === "unset") {
    return { target: row.target.trim(), required: row.required, source: { type: "unset" } }
  }
  return null
}

export function mappingsFromPrefillFields(
  fields: { name: string; required: boolean }[],
  existing: FieldMapping[] = [],
): FieldMapping[] {
  return fields.map((field) => {
    const previous = existing.find((item) => item.target === field.name)
    return {
      target: field.name,
      required: previous?.required ?? field.required,
      source: previous?.source ?? { type: "unset" },
    }
  })
}

export function mappingSourceText(source: FieldMappingSource) {
  if (source.type === "template") return source.value
  if (source.type === "intake" || source.type === "account") return `{${source.key}}`
  if (source.type === "static") return source.value
  return ""
}

export function formatIntakeValue(value: IntakeDraft[string] | undefined) {
  if (typeof value === "string") return value.trim()
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (Array.isArray(value)) return value.map((item) => item.trim()).filter(Boolean).join(", ")
  return ""
}

export function resolveMappings(
  mappings: FieldMapping[],
  intake: IntakeDraft,
  account: AccountSigningFields,
): MappingResult {
  const fields: ResolvedField[] = []
  const missing: string[] = []
  const warnings: string[] = []

  for (const mapping of mappings) {
    const value = readSource(mapping.source, intake, account)
    if (!value) {
      if (mapping.required) missing.push(mapping.target)
      else warnings.push(`${mapping.target} was left blank`)
      continue
    }
    fields.push({ field_name: mapping.target, prefilled_text: value })
  }

  return { fields, missing, warnings }
}

export function mismatchedRoleName(roleName: string, roleNames: readonly string[]) {
  const trimmed = roleName.trim()
  if (roleNames.includes(trimmed)) return null
  if (roleNames.length === 0) return "This template has no signer role."
  if (roleNames.length === 1) return `Role name must be ${roleNames[0]}.`
  return `Role name must be one of: ${roleNames.join(", ")}.`
}

export function disallowedSigningFields(names: readonly string[], allowed: readonly string[]) {
  const allowedNames = new Set(allowed)
  const unknown: string[] = []
  const seen = new Set<string>()
  for (const name of names) {
    const trimmed = name.trim()
    if (!trimmed || allowedNames.has(trimmed) || seen.has(trimmed)) continue
    seen.add(trimmed)
    unknown.push(trimmed)
  }
  return unknown
}

function readSource(
  source: FieldMappingSource,
  intake: IntakeDraft,
  account: AccountSigningFields,
) {
  if (source.type === "unset") return ""
  if (source.type === "static") return source.value.trim()
  if (source.type === "template") return resolveTemplate(source.value, intake, account)
  if (source.type === "account") return account[source.key].trim()
  return formatIntakeValue(intake[source.key])
}

function resolveTemplate(template: string, intake: IntakeDraft, account: AccountSigningFields) {
  const filled = template.replace(/\{([A-Za-z0-9_]+)\}/g, (_match, key: string) =>
    tokenValue(key, intake, account),
  )
  return filled.replace(/[ \t]{2,}/g, " ").trim()
}

function tokenValue(key: string, intake: IntakeDraft, account: AccountSigningFields) {
  if (Object.prototype.hasOwnProperty.call(intake, key)) {
    const value = formatIntakeValue(intake[key])
    if (value) return value
  }
  if (ACCOUNT_KEYS.has(key as AccountFieldKey)) return account[key as AccountFieldKey].trim()
  return ""
}

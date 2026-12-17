import type { Json } from "@/lib/database.types"

function record(value: Json) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

export function embeddedInviteIdFrom(metadata: Json) {
  const id = record(metadata).embeddedInviteId
  return typeof id === "string" && id ? id : null
}

export function agreementNameFrom(snapshot: Json) {
  const name = record(snapshot).name
  return typeof name === "string" && name.trim() ? name.trim() : "Agreement"
}

export function signingDocuments(metadata: Json, snapshot: Json) {
  const roles = new Map<string, string>()
  const snapDocs = record(snapshot).documents
  if (Array.isArray(snapDocs)) {
    for (const item of snapDocs) {
      if (!item || typeof item !== "object") continue
      const row = item as { externalTemplateId?: unknown; roleName?: unknown }
      if (typeof row.externalTemplateId !== "string") continue
      roles.set(
        row.externalTemplateId,
        typeof row.roleName === "string" && row.roleName ? row.roleName : "Recipient 1",
      )
    }
  }
  const docs = record(metadata).documents
  if (!Array.isArray(docs)) return []
  return docs.flatMap((item) => {
    if (!item || typeof item !== "object") return []
    const row = item as { externalDocumentId?: unknown; externalTemplateId?: unknown }
    if (typeof row.externalDocumentId !== "string" || !row.externalDocumentId) return []
    const templateId = typeof row.externalTemplateId === "string" ? row.externalTemplateId : ""
    return [{ id: row.externalDocumentId, role: roles.get(templateId) || "Recipient 1" }]
  })
}

const HANDLED_SUFFIXES = [".signed", ".complete", ".signer.complete"] as const

export function isSignatureEvent(event: string | null) {
  if (!event) return false
  return HANDLED_SUFFIXES.some((suffix) => event.endsWith(suffix))
}

export function isSignedState(state: string | null | undefined) {
  return state === "completed" || state === "fulfilled"
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function asString(value: unknown) {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed || null
}

export function readWebhookIds(body: unknown, searchParams: URLSearchParams) {
  const root = asRecord(body)
  const meta = asRecord(root?.meta)
  const content = asRecord(root?.content)
  return {
    event: asString(meta?.event) ?? asString(root?.event),
    documentId:
      asString(content?.document_id) ??
      asString(root?.document_id) ??
      asString(searchParams.get("document_id")) ??
      asString(searchParams.get("docId")),
    documentGroupId:
      asString(content?.document_group_id) ??
      asString(root?.document_group_id) ??
      asString(searchParams.get("document_group_id")),
  }
}

export function webhookKey(headers: Headers) {
  const headerKey = headers.get("x-api-key")?.trim()
  if (headerKey) return headerKey
  const auth = headers.get("authorization")?.trim()
  if (!auth) return null
  const match = /^Bearer\s+(.+)$/i.exec(auth)
  return match?.[1]?.trim() || null
}

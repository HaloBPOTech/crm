import {
  SYNC_AUTH_TYPES,
  SYNC_CONTENT_TYPES,
  SYNC_METHODS,
  SYNC_OVERWRITES,
  SYNC_TRANSFORMS,
  type SyncAuthType,
  type SyncContentType,
  type SyncExtractor,
  type SyncMapping,
  type SyncMethod,
  type SyncOverwrite,
  type SyncPair,
  type SyncSecret,
  type SyncTransform,
} from "./model"

export type SyncProfileView = {
  id: string
  name: string
  enabled: boolean
  method: SyncMethod
  urlTemplate: string
  contentType: SyncContentType
  timeoutMs: number
  headers: SyncPair[]
  query: SyncPair[]
  bodyTemplate: string
  authType: SyncAuthType
  authKeyName: string
  authUsername: string
  hasSecret: boolean
  extractors: SyncExtractor[]
  mappings: SyncMapping[]
}

export function profileView(row: {
  id: string
  name: string
  enabled: boolean
  method: string
  url_template: string
  content_type: string
  timeout_ms: number
  headers: unknown
  query: unknown
  body_template: string
  auth_type: string
  auth_key_name: string
  auth_username: string
  credentials_ciphertext: string | null
  extractors: unknown
  mappings: unknown
}): SyncProfileView {
  return {
    id: row.id,
    name: row.name,
    enabled: row.enabled,
    method: oneOf(row.method, SYNC_METHODS, "GET"),
    urlTemplate: row.url_template,
    contentType: oneOf(row.content_type, SYNC_CONTENT_TYPES, "none"),
    timeoutMs: row.timeout_ms,
    headers: pairs(row.headers),
    query: pairs(row.query),
    bodyTemplate: row.body_template,
    authType: oneOf(row.auth_type, SYNC_AUTH_TYPES, "none"),
    authKeyName: row.auth_key_name,
    authUsername: row.auth_username,
    hasSecret: Boolean(row.credentials_ciphertext),
    extractors: extractors(row.extractors),
    mappings: mappings(row.mappings),
  }
}

export function secretFromPayload(value: unknown): SyncSecret | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  return {
    token: text(record.token),
    password: text(record.password),
    keyValue: text(record.keyValue),
  }
}

function pairs(value: unknown): SyncPair[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return []
    const record = item as Record<string, unknown>
    return [{ key: text(record.key), value: text(record.value) }]
  })
}

function extractors(value: unknown): SyncExtractor[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return []
    const record = item as Record<string, unknown>
    return [{ key: text(record.key), selector: text(record.selector), fallback: text(record.fallback) }]
  })
}

function mappings(value: unknown): SyncMapping[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return []
    const record = item as Record<string, unknown>
    return [
      {
        sourceKey: text(record.sourceKey),
        fieldKey: text(record.fieldKey),
        overwrite: oneOf(text(record.overwrite), SYNC_OVERWRITES, "only_empty"),
        transform: oneOf(text(record.transform), SYNC_TRANSFORMS, "direct"),
      },
    ]
  })
}

function text(value: unknown) {
  return typeof value === "string" ? value : ""
}

function oneOf<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback
}

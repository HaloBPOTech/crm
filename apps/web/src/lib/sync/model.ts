import { isIP } from "node:net"

export const SYNC_METHODS = ["GET", "POST", "PUT", "PATCH"] as const
export const SYNC_CONTENT_TYPES = ["none", "json", "form"] as const
export const SYNC_AUTH_TYPES = ["none", "bearer", "basic", "api-key-header", "api-key-query"] as const
export const SYNC_OVERWRITES = ["only_empty", "always"] as const
export const SYNC_TRANSFORMS = ["direct", "trim", "upper", "lower"] as const

export type SyncMethod = (typeof SYNC_METHODS)[number]
export type SyncContentType = (typeof SYNC_CONTENT_TYPES)[number]
export type SyncAuthType = (typeof SYNC_AUTH_TYPES)[number]
export type SyncOverwrite = (typeof SYNC_OVERWRITES)[number]
export type SyncTransform = (typeof SYNC_TRANSFORMS)[number]

export type SyncPair = { key: string; value: string }
export type SyncExtractor = { key: string; selector: string; fallback: string }
export type SyncMapping = {
  sourceKey: string
  fieldKey: string
  overwrite: SyncOverwrite
  transform: SyncTransform
}
export type SyncSecret = { token: string; password: string; keyValue: string }

export type SyncTarget = {
  key: string
  label: string
  fieldType: string
  multiple: boolean
  options: string[]
}

export type IntakeValue = string | boolean | string[]

const RESPONSE_LIMIT = 1_000_000

export function responseLimit() {
  return RESPONSE_LIMIT
}

export function fillTemplate(template: string, externalId: string, fields: Record<string, IntakeValue | undefined>) {
  return template.replace(/\{\{\s*([a-z0-9_]+)\s*(?::\s*([a-z0-9_]+))?\s*\}\}/gi, (match, kind, key) => {
    const token = String(kind).toLowerCase()
    if (token === "external_id") return externalId
    if (token === "field" && key) return scalar(fields[String(key)])
    return match
  })
}

function scalar(value: IntakeValue | undefined) {
  if (typeof value === "string") return value
  if (typeof value === "boolean") return value ? "true" : "false"
  if (Array.isArray(value)) return value.join(", ")
  return ""
}

export function valueAtPath(source: unknown, path: string): unknown {
  const parts = path
    .split(".")
    .map((part) => part.trim())
    .filter(Boolean)
  let current = source
  for (const part of parts) {
    if (Array.isArray(current)) {
      const index = Number(part)
      current = Number.isInteger(index) ? current[index] : undefined
      continue
    }
    if (!current || typeof current !== "object") return undefined
    current = (current as Record<string, unknown>)[part]
  }
  return current
}

export function extractValues(body: unknown, extractors: SyncExtractor[]) {
  const values: Record<string, string> = {}
  for (const extractor of extractors) {
    const key = extractor.key.trim()
    if (!key) continue
    const found = valueAtPath(body, extractor.selector)
    const text = found == null || found === "" ? extractor.fallback : stringify(found)
    values[key] = text.trim()
  }
  return values
}

function stringify(value: unknown) {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

export function transformValue(value: string, transform: SyncTransform) {
  if (transform === "trim") return value.trim()
  if (transform === "upper") return value.trim().toUpperCase()
  if (transform === "lower") return value.trim().toLowerCase()
  return value
}

export function blockedHostname(hostname: string) {
  const host = hostname.toLowerCase().replace(/\.$/, "")
  if (!host) return true
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true
  if (host === "metadata.google.internal" || host === "metadata.google") return true
  if (isIP(host)) return privateAddress(host)
  return false
}

export function privateAddress(address: string) {
  const version = isIP(address)
  if (version === 4) return privateIpv4(address)
  if (version === 6) return privateIpv6(address)
  return true
}

function privateIpv4(address: string) {
  const parts = address.split(".").map((part) => Number(part))
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return true
  const [a, b] = parts
  if (a === 10 || a === 127 || a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  return false
}

function privateIpv6(address: string) {
  const host = address.toLowerCase()
  if (host === "::1" || host === "::") return true
  if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) return true
  const mapped = host.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (mapped?.[1]) return privateIpv4(mapped[1])
  return false
}

export function requestUrl(template: string, externalId: string, fields: Record<string, IntakeValue | undefined>) {
  const filled = fillTemplate(template, externalId, fields).trim()
  let url: URL
  try {
    url = new URL(filled)
  } catch {
    return { url: null, error: "The address is not a valid URL." }
  }
  if (url.protocol !== "https:") return { url: null, error: "Use an https address." }
  if (url.username || url.password) return { url: null, error: "The address cannot include a password." }
  if (blockedHostname(url.hostname)) return { url: null, error: "That address is not allowed." }
  return { url, error: null }
}

export type SyncChange = { key: string; label: string; value: string }
export type SyncSkip = { key: string; label: string; reason: string }

export function applyMappings(input: {
  current: Record<string, IntakeValue | undefined>
  extracted: Record<string, string>
  mappings: SyncMapping[]
  targets: SyncTarget[]
}) {
  const next: Record<string, IntakeValue> = {}
  for (const [key, value] of Object.entries(input.current)) {
    if (value !== undefined) next[key] = value
  }
  const written: SyncChange[] = []
  const skipped: SyncSkip[] = []
  const targets = new Map(input.targets.map((field) => [field.key, field]))

  for (const mapping of input.mappings) {
    const field = targets.get(mapping.fieldKey)
    if (!field) {
      skipped.push({ key: mapping.fieldKey, label: mapping.fieldKey, reason: "is not a field on this vertical" })
      continue
    }
    if (field.fieldType === "address" || field.multiple) {
      skipped.push({ key: field.key, label: field.label, reason: "is not a single value" })
      continue
    }
    const raw = input.extracted[mapping.sourceKey] ?? ""
    const value = transformValue(raw, mapping.transform)
    if (!value.trim()) {
      skipped.push({ key: field.key, label: field.label, reason: "was empty" })
      continue
    }
    if (mapping.overwrite === "only_empty" && occupied(next[field.key])) {
      skipped.push({ key: field.key, label: field.label, reason: "already has a value" })
      continue
    }
    const legal = legalValue(field, value)
    if (!legal.ok) {
      skipped.push({ key: field.key, label: field.label, reason: legal.reason })
      continue
    }
    next[field.key] = legal.value
    written.push({ key: field.key, label: field.label, value: display(legal.value) })
  }

  return { intake: next, written, skipped }
}

function occupied(value: IntakeValue | undefined) {
  if (value == null) return false
  if (typeof value === "boolean") return true
  if (Array.isArray(value)) return value.length > 0
  return value.trim() !== ""
}

function display(value: IntakeValue) {
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (Array.isArray(value)) return value.join(", ")
  return value
}

function legalValue(field: SyncTarget, value: string): { ok: true; value: IntakeValue } | { ok: false; reason: string } {
  if (field.fieldType === "number") {
    const parsed = Number(value)
    if (!Number.isFinite(parsed)) return { ok: false, reason: "is not a number" }
    return { ok: true, value: String(parsed) }
  }
  if (field.fieldType === "boolean") {
    const normalized = value.trim().toLowerCase()
    if (["true", "yes", "y", "1"].includes(normalized)) return { ok: true, value: true }
    if (["false", "no", "n", "0"].includes(normalized)) return { ok: true, value: false }
    return { ok: false, reason: "is not yes or no" }
  }
  if (field.fieldType === "select") {
    if (!field.options.includes(value)) return { ok: false, reason: "is not one of the choices" }
    return { ok: true, value }
  }
  if (field.fieldType === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return { ok: false, reason: "is not an email" }
  }
  return { ok: true, value }
}

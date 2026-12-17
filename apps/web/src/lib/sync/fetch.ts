import { lookup } from "node:dns/promises"
import {
  fillTemplate,
  privateAddress,
  requestUrl,
  responseLimit,
  type IntakeValue,
  type SyncAuthType,
  type SyncContentType,
  type SyncMethod,
  type SyncPair,
  type SyncSecret,
} from "./model"

export async function fetchSyncJson(input: {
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
  secret: SyncSecret | null
  externalId: string
  fields: Record<string, IntakeValue | undefined>
}) {
  const located = requestUrl(input.urlTemplate, input.externalId, input.fields)
  if (!located.url) return { body: null, error: located.error ?? "The address is not allowed." }
  const hostError = await publicHost(located.url.hostname)
  if (hostError) return { body: null, error: hostError }

  const url = located.url
  for (const pair of input.query) {
    const key = pair.key.trim()
    if (!key) continue
    url.searchParams.set(key, fillTemplate(pair.value, input.externalId, input.fields))
  }

  const headers = new Headers()
  for (const pair of input.headers) {
    const key = pair.key.trim()
    if (!key || blockedHeader(key)) continue
    headers.set(key, fillTemplate(pair.value, input.externalId, input.fields))
  }

  const authError = applyAuth(url, headers, input)
  if (authError) return { body: null, error: authError }

  const method = input.method
  const body = requestBody(input, method)
  if (body && !headers.has("content-type")) headers.set("content-type", body.contentType)

  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body?.text,
      redirect: "manual",
      signal: AbortSignal.timeout(input.timeoutMs),
    })
  } catch {
    return { body: null, error: "The source did not respond." }
  }

  if (response.status >= 300 && response.status < 400) {
    return { body: null, error: "The source redirected, which is not followed." }
  }
  if (!response.ok) return { body: null, error: `The source returned ${response.status}.` }

  const declared = Number(response.headers.get("content-length"))
  if (Number.isFinite(declared) && declared > responseLimit()) {
    return { body: null, error: "The response was too large." }
  }

  const text = await readCapped(response)
  if (text.error) return { body: null, error: text.error }
  try {
    return { body: JSON.parse(text.value) as unknown, error: null }
  } catch {
    return { body: null, error: "The response was not JSON." }
  }
}

async function publicHost(hostname: string) {
  try {
    const records = await lookup(hostname, { all: true, verbatim: true })
    if (records.length === 0 || records.some((record) => privateAddress(record.address))) {
      return "That address is not allowed."
    }
    return null
  } catch {
    return "The source could not be found."
  }
}

function blockedHeader(name: string) {
  const key = name.toLowerCase()
  return key === "host" || key === "connection" || key === "content-length" || key === "transfer-encoding"
}

function applyAuth(
  url: URL,
  headers: Headers,
  input: {
    authType: SyncAuthType
    authKeyName: string
    authUsername: string
    secret: SyncSecret | null
  },
) {
  if (input.authType === "none") return null
  const secret = input.secret
  if (!secret) return "Add the secret for this profile."
  if (input.authType === "bearer") {
    if (!secret.token) return "Add the secret for this profile."
    headers.set("authorization", `Bearer ${secret.token}`)
    return null
  }
  if (input.authType === "basic") {
    if (!secret.password) return "Add the secret for this profile."
    const encoded = Buffer.from(`${input.authUsername}:${secret.password}`).toString("base64")
    headers.set("authorization", `Basic ${encoded}`)
    return null
  }
  const name = input.authKeyName.trim()
  if (!name || !secret.keyValue) return "Add the secret for this profile."
  if (input.authType === "api-key-header") {
    if (blockedHeader(name)) return "That header name is not allowed."
    headers.set(name, secret.keyValue)
    return null
  }
  url.searchParams.set(name, secret.keyValue)
  return null
}

function requestBody(
  input: {
    contentType: SyncContentType
    bodyTemplate: string
    externalId: string
    fields: Record<string, IntakeValue | undefined>
  },
  method: SyncMethod,
) {
  if (method === "GET" || input.contentType === "none") return null
  const text = fillTemplate(input.bodyTemplate, input.externalId, input.fields)
  if (input.contentType === "json") {
    return { text, contentType: "application/json" }
  }
  return { text, contentType: "application/x-www-form-urlencoded" }
}

async function readCapped(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) return { value: "", error: null }
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const next = await reader.read()
    if (next.done) break
    size += next.value.byteLength
    if (size > responseLimit()) {
      await reader.cancel()
      return { value: "", error: "The response was too large." }
    }
    chunks.push(next.value)
  }
  return { value: Buffer.concat(chunks).toString("utf8"), error: null }
}

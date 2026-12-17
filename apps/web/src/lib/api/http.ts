export const JSON_BODY_LIMIT = 256 * 1024

export type ApiProblem = {
  type: string
  title: string
  status: number
  detail: string
  errors: { field: string; code: string; message: string }[]
}

export function problem(
  status: number,
  code: string,
  title: string,
  detail: string,
  errors: ApiProblem["errors"] = [],
): ApiProblem {
  return {
    type: `urn:yourcrm:error:${code}`,
    title,
    status,
    detail,
    errors,
  }
}

export function requestId(request: Request) {
  const given = request.headers.get("x-request-id")?.trim() ?? ""
  if (given.length > 0 && given.length <= 200 && /^[\w.-]+$/.test(given)) return given
  return crypto.randomUUID()
}

export function apiHeaders(request: Request) {
  const headers = new Headers()
  headers.set("cache-control", "no-store")
  headers.set("x-request-id", requestId(request))
  return headers
}

export function problemResponse(request: Request, body: ApiProblem) {
  const headers = apiHeaders(request)
  headers.set("content-type", "application/problem+json")
  return new Response(JSON.stringify(body), { status: body.status, headers })
}

export function jsonResponse(
  request: Request,
  body: unknown,
  init: { status?: number; etag?: string | null } = {},
) {
  const headers = apiHeaders(request)
  headers.set("content-type", "application/json")
  if (init.etag) headers.set("etag", quotedEtag(init.etag))
  return new Response(JSON.stringify(body), { status: init.status ?? 200, headers })
}

export function quotedEtag(value: string) {
  return `"${value.trim().replace(/^W\//, "").replaceAll('"', "")}"`
}

export function ifMatch(request: Request) {
  const raw = request.headers.get("if-match")
  if (raw === null) return null
  const trimmed = raw.trim()
  if (trimmed === "" || trimmed === "*") return trimmed
  return trimmed.replace(/^W\//, "").replace(/^"/, "").replace(/"$/, "")
}

const CURSOR_TEXT =
  /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6})\|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function readCursor(value: string | null) {
  if (value === null || value.trim() === "") return null
  const trimmed = value.trim()
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) return "invalid" as const
  let decoded = ""
  try {
    decoded = Buffer.from(trimmed, "base64").toString("utf8")
  } catch {
    return "invalid" as const
  }
  if (!CURSOR_TEXT.test(decoded)) return "invalid" as const
  return trimmed
}

export function readLimit(value: string | null) {
  if (value === null || value.trim() === "") return 50
  if (!/^\d+$/.test(value.trim())) return "invalid" as const
  const limit = Number(value)
  if (limit < 1 || limit > 100) return "invalid" as const
  return limit
}

export function readApiSecret(request: Request) {
  const authorization = request.headers.get("authorization")
  if (authorization && /^bearer\s+/i.test(authorization)) {
    const token = authorization.replace(/^bearer\s+/i, "").trim()
    return token || null
  }
  const key = request.headers.get("x-api-key")?.trim()
  return key || null
}

export function readIdentifier(request: Request) {
  const value = request.headers.get("x-identifier")?.trim()
  return value || null
}

export async function readJsonBody(request: Request) {
  const declared = request.headers.get("content-length")
  if (declared !== null) {
    const size = Number(declared)
    if (!Number.isInteger(size) || size < 0 || size > JSON_BODY_LIMIT) {
      return tooLarge(request)
    }
  }

  if (!request.body) return invalidBody(request)

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > JSON_BODY_LIMIT) {
      await reader.cancel()
      return tooLarge(request)
    }
    chunks.push(value)
  }

  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  const text = new TextDecoder().decode(bytes)
  if (text.trim() === "") return invalidBody(request)
  try {
    return { ok: true as const, value: JSON.parse(text) as unknown }
  } catch {
    return invalidBody(request)
  }
}

function tooLarge(request: Request) {
  return {
    ok: false as const,
    response: problemResponse(
      request,
      problem(
        413,
        "payload-too-large",
        "Payload too large",
        "JSON bodies must be 256 KB or smaller.",
      ),
    ),
  }
}

function invalidBody(request: Request) {
  return {
    ok: false as const,
    response: problemResponse(
      request,
      problem(400, "invalid-body", "Invalid body", "The body must be JSON."),
    ),
  }
}

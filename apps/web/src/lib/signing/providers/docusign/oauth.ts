import { createHmac, timingSafeEqual } from "crypto"

const STATE_TTL_MS = 10 * 60_000

export function docusignAuthHost(environment: "demo" | "production") {
  return environment === "production" ? "https://account.docusign.com" : "https://account-d.docusign.com"
}

export function sealDocuSignState(connectionId: string, key: Buffer, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ connectionId, exp: now + STATE_TTL_MS })).toString("base64url")
  const sig = createHmac("sha256", key).update(body).digest("base64url")
  return `${body}.${sig}`
}

export function openDocuSignState(state: string, key: Buffer, now = Date.now()) {
  const [body, sig] = state.split(".")
  if (!body || !sig) return null
  const expected = createHmac("sha256", key).update(body).digest("base64url")
  const left = Buffer.from(expected)
  const right = Buffer.from(sig)
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
      connectionId?: unknown
      exp?: unknown
    }
    if (typeof parsed.connectionId !== "string" || typeof parsed.exp !== "number") return null
    if (parsed.exp < now) return null
    return parsed.connectionId
  } catch {
    return null
  }
}

export function readDocuSignWebhook(body: unknown) {
  if (!body || typeof body !== "object") return { event: null, envelopeId: null }
  const root = body as { event?: unknown; data?: unknown }
  const data = root.data && typeof root.data === "object" ? (root.data as { envelopeId?: unknown }) : null
  return {
    event: typeof root.event === "string" ? root.event : null,
    envelopeId: typeof data?.envelopeId === "string" ? data.envelopeId : null,
  }
}

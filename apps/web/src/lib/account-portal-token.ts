import { createHmac, timingSafeEqual } from "crypto"

const TTL_MS = 12 * 60 * 60 * 1000

export function sealAccountPortal(accountId: string, key: Buffer, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ accountId, exp: now + TTL_MS })).toString("base64url")
  const sig = createHmac("sha256", key).update(`account-portal.${body}`).digest("base64url")
  return `${body}.${sig}`
}

export function openAccountPortal(token: string, key: Buffer, now = Date.now()) {
  const [body, sig] = token.split(".")
  if (!body || !sig) return null
  const expected = createHmac("sha256", key).update(`account-portal.${body}`).digest("base64url")
  const left = Buffer.from(expected)
  const right = Buffer.from(sig)
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
      accountId?: unknown
      exp?: unknown
    }
    if (typeof parsed.accountId !== "string" || typeof parsed.exp !== "number") return null
    if (parsed.exp < now) return null
    return parsed.accountId
  } catch {
    return null
  }
}

import { createHash, randomBytes } from "crypto"

const KEY_MARK = "ycrm_"

export function newApiSecret() {
  const body = randomBytes(24).toString("hex")
  const secret = `${KEY_MARK}${body}`
  return { secret, prefix: secret.slice(0, KEY_MARK.length + 8) }
}

export function hashApiSecret(secret: string) {
  return createHash("sha256").update(secret).digest("hex")
}

export function apiSecretPrefix(secret: string) {
  if (!secret.startsWith(KEY_MARK) || secret.length < KEY_MARK.length + 8) return null
  return secret.slice(0, KEY_MARK.length + 8)
}

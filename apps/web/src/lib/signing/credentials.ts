import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "crypto"

export type SignNowCredentials = {
  provider: "signnow"
  basicAuthToken: string
  username: string
  password: string
  webhookSecret: string
}

export type DocuSignCredentials = {
  provider: "docusign"
  integrationKey: string
  secretKey: string
  refreshToken: string
  accountId: string
  baseUri: string
  webhookSecret: string
  environment: "demo" | "production"
}

export type StripeCredentials = {
  provider: "stripe"
  secretKey: string
  webhookSecret: string
}

export type SigningCredentials = SignNowCredentials | DocuSignCredentials | StripeCredentials

export function credentialsKeyMissingMessage() {
  return "Add SIGNING_CREDENTIALS_KEY, a 32-byte key encoded as base64."
}

export function credentialsKey() {
  return keyBytes()
}

function keyBytes() {
  const raw = process.env.SIGNING_CREDENTIALS_KEY?.trim()
  if (!raw) return null
  const key = Buffer.from(raw, "base64")
  if (key.length !== 32) return null
  return key
}

export function sealPayload(value: unknown) {
  const key = keyBytes()
  if (!key) return null
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ])
  const tag = cipher.getAuthTag()
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(
    ".",
  )
}

export function openPayload(sealed: string): unknown | null {
  const key = keyBytes()
  if (!key) return null
  const [version, ivPart, tagPart, dataPart] = sealed.split(".")
  if (version !== "v1" || !ivPart || !tagPart || !dataPart) return null
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivPart, "base64url"))
    decipher.setAuthTag(Buffer.from(tagPart, "base64url"))
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(dataPart, "base64url")),
      decipher.final(),
    ]).toString("utf8")
    return JSON.parse(plaintext) as unknown
  } catch {
    return null
  }
}

export function sealCredentials(value: SigningCredentials) {
  const key = keyBytes()
  if (!key) return null
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ])
  const tag = cipher.getAuthTag()
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(
    ".",
  )
}

export function openCredentials(sealed: string): SigningCredentials | null {
  const key = keyBytes()
  if (!key) return null
  const [version, ivPart, tagPart, dataPart] = sealed.split(".")
  if (version !== "v1" || !ivPart || !tagPart || !dataPart) return null
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivPart, "base64url"))
    decipher.setAuthTag(Buffer.from(tagPart, "base64url"))
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(dataPart, "base64url")),
      decipher.final(),
    ]).toString("utf8")
    return credentialsFromJson(JSON.parse(plaintext))
  } catch {
    return null
  }
}

export function credentialsFromJson(value: unknown): SigningCredentials | null {
  if (!value || typeof value !== "object") return null
  const parsed = value as Record<string, unknown>
  if (parsed.provider === "stripe") {
    const secretKey = text(parsed.secretKey)
    if (!secretKey) return null
    return {
      provider: "stripe",
      secretKey,
      webhookSecret: text(parsed.webhookSecret),
    }
  }
  const webhookSecret = text(parsed.webhookSecret)
  if (!webhookSecret) return null

  if (parsed.provider === "docusign") {
    const integrationKey = text(parsed.integrationKey)
    const secretKey = text(parsed.secretKey)
    if (!integrationKey || !secretKey) return null
    return {
      provider: "docusign",
      integrationKey,
      secretKey,
      refreshToken: text(parsed.refreshToken),
      accountId: text(parsed.accountId),
      baseUri: text(parsed.baseUri),
      webhookSecret,
      environment: parsed.environment === "production" ? "production" : "demo",
    }
  }

  const basicAuthToken = text(parsed.basicAuthToken)
  const username = text(parsed.username)
  const password = text(parsed.password)
  if (!basicAuthToken || !username || !password) return null
  return {
    provider: "signnow",
    basicAuthToken,
    username,
    password,
    webhookSecret,
  }
}

function text(value: unknown) {
  return typeof value === "string" ? value : ""
}

export function secretsMatch(expected: string, provided: string) {
  const left = createHash("sha256").update(expected).digest()
  const right = createHash("sha256").update(provided).digest()
  return timingSafeEqual(left, right)
}

export function sanitizeProviderError(error: unknown) {
  const message = error instanceof Error ? error.message : "The signing provider request failed."
  return message
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/Basic\s+\S+/gi, "Basic [redacted]")
    .slice(0, 500)
}

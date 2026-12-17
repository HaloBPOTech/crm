type Json = string | number | boolean | null | Json[] | { [key: string]: Json | undefined }

export function rewriteSigningLinks(value: Json, origin: string): Json {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value
  const status = value.status
  if (typeof status !== "number" || status >= 400 || !("body" in value)) return value
  return {
    status: value.status,
    body: rewriteLink(value.body, origin),
    etag: "etag" in value ? value.etag : null,
  }
}

function rewriteLink(value: Json | undefined, origin: string): Json {
  if (value === undefined) return null
  if (Array.isArray(value)) return value.map((item) => rewriteLink(item, origin))
  if (!value || typeof value !== "object") return value
  const next: { [key: string]: Json | undefined } = {}
  for (const [key, entry] of Object.entries(value)) {
    if (key === "signingLink") {
      next[key] = typeof entry === "string" && entry.startsWith("/sign/") ? `${origin}${entry}` : null
      continue
    }
    next[key] = rewriteLink(entry, origin)
  }
  return next
}

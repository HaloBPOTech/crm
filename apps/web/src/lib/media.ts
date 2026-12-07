export type MediaKind = "any" | "photo" | "video"

export type DefinedMedia = {
  id: string
  label: string
  required: boolean
  min_count: number
  max_count: number | null
  media_kind: MediaKind
  position: number
}

export type AccountMediaFile = {
  id: string
  file_name: string
  mime_type: string | null
  size_bytes: number | null
  created_at: string
  purpose: "media" | "signature"
  preview_url: string | null
  signature_request_id?: string | null
}

export type FileAssignment = {
  file_id: string
  document_type_id: string
}

export function asMediaKind(value: string | null | undefined): MediaKind {
  if (value === "photo" || value === "video") return value
  return "any"
}

export function mediaKindLabel(kind: MediaKind) {
  if (kind === "photo") return "Photos"
  if (kind === "video") return "Videos"
  return "Anything"
}

export function effectiveMin(type: { required: boolean; min_count: number }) {
  if (type.min_count > 0) return type.min_count
  return type.required ? 1 : 0
}

export function countRule(type: {
  required: boolean
  min_count: number
  max_count: number | null
}) {
  const min = effectiveMin(type)
  if (min > 0 && type.max_count != null) {
    if (min === type.max_count) return String(min)
    return `${min}–${type.max_count}`
  }
  if (min > 0) return `at least ${min}`
  if (type.max_count != null) return `up to ${type.max_count}`
  return "any number"
}

export function fileMatchesKind(mime: string | null, kind: MediaKind) {
  if (kind === "any") return true
  if (kind === "photo") return (mime ?? "").startsWith("image/")
  return (mime ?? "").startsWith("video/")
}

export function isImage(mime: string | null) {
  return (mime ?? "").startsWith("image/")
}

export function isVideo(mime: string | null) {
  return (mime ?? "").startsWith("video/")
}

export function formatBytes(bytes: number | null) {
  if (bytes == null) return ""
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

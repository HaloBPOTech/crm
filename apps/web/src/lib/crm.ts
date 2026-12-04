import type { FieldType, Json } from "@/lib/database.types"

export const FIELD_TYPES: { value: FieldType; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "phone", label: "Phone" },
  { value: "email", label: "Email" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
  { value: "textarea", label: "Long text" },
  { value: "select", label: "Choice" },
  { value: "boolean", label: "Yes or no" },
]

export const ROLE_LABELS = {
  super_admin: "Super admin",
  admin: "Admin",
  sales: "Sales",
  accounting: "Accounting",
} as const

export type IntakeValue = string | boolean | string[]
export type IntakeDraft = Record<string, IntakeValue>

export function slugify(value: string) {
  const slug = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return slug || "item"
}

export function fieldKeyFromLabel(value: string) {
  const key = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
  return key || "field"
}

export function asOptions(value: Json | unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === "string")
}

export function asIntake(value: Json | unknown): IntakeDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  const draft: IntakeDraft = {}
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "boolean") draft[key] = entry
    else if (typeof entry === "number") draft[key] = String(entry)
    else if (typeof entry === "string") draft[key] = entry
    else if (Array.isArray(entry)) {
      draft[key] = entry.filter((item): item is string => typeof item === "string")
    }
  }
  return draft
}

export function accountDisplayName(intake: IntakeDraft, fallback = "") {
  const text = (key: string) => {
    const value = intake[key]
    return typeof value === "string" ? value.trim() : ""
  }
  const combined = [text("first_name"), text("last_name")].filter(Boolean).join(" ")
  return combined || text("full_name") || fallback
}

export function draftProblems(
  fields: { key: string; label: string; required: boolean }[],
  intake: IntakeDraft,
) {
  const problems: { key: string; message: string }[] = []
  for (const field of fields) {
    if (!field.required) continue
    const value = intake[field.key]
    if (field.key === "first_name") {
      const text = typeof value === "string" ? value.trim() : ""
      if (text.length < 2) {
        problems.push({
          key: field.key,
          message: "First name must be at least 2 characters.",
        })
      }
      continue
    }
    if (Array.isArray(value)) {
      if (value.length === 0) {
        problems.push({ key: field.key, message: `${field.label} is required.` })
      }
      continue
    }
    if (typeof value === "boolean") {
      if (!value) {
        problems.push({ key: field.key, message: `${field.label} is required.` })
      }
      continue
    }
    if (typeof value !== "string" || !value.trim()) {
      problems.push({ key: field.key, message: `${field.label} is required.` })
    }
  }
  return problems
}

export function promotedColumns(intake: IntakeDraft) {
  const text = (key: string) => {
    const value = intake[key]
    return typeof value === "string" ? value.trim() : ""
  }
  const fullName = [text("first_name"), text("last_name")].filter(Boolean).join(" ")
  return {
    full_name: fullName || text("full_name"),
    phone: text("phone_number") || text("phone"),
    email: text("email"),
    state: text("state") || text("property_state"),
  }
}

export function appUrl() {
  return process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
}

export function explainError(message: string) {
  if (message.includes("reports to")) return message
  if (message.includes("super admin")) return message
  if (message.includes("Sales tiers no longer match")) return message
  if (message.includes("duplicate key") && message.includes("slug")) {
    return "Something with that name already exists."
  }
  if (message.includes("duplicate key") && message.includes("key")) {
    return "A field with that name already exists on this vertical."
  }
  if (
    message.includes("violates foreign key") ||
    message.includes("restrict")
  ) {
    return "Move the people or accounts that still use this first."
  }
  return message
}

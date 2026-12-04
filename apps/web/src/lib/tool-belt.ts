import type { UserRole } from "@/lib/database.types"

export const TOOL_CATALOG = {
  impersonate: {
    label: "Log in as",
  },
} as const

export function toolLabel(toolKey: string) {
  if (toolKey in TOOL_CATALOG) return TOOL_CATALOG[toolKey as keyof typeof TOOL_CATALOG].label
  return toolKey
}

export const BELT_ROLES: UserRole[] = ["super_admin", "admin", "sales", "accounting"]

export function beltsFor(role: UserRole): UserRole[] {
  if (role === "super_admin") return BELT_ROLES
  if (role === "admin") return ["admin", "sales", "accounting"]
  return [role]
}

export const API_SCOPES = [
  { id: "accounts:read", label: "Read accounts" },
  { id: "accounts:create", label: "Create accounts" },
  { id: "accounts:update", label: "Update accounts" },
  { id: "fields:read", label: "Read fields" },
  { id: "form:access", label: "Form access" },
  { id: "signing:access", label: "Signing access" },
] as const

export type ApiScope = (typeof API_SCOPES)[number]["id"]

const API_SCOPE_IDS = new Set<string>(API_SCOPES.map((scope) => scope.id))

export function normalizeApiScopes(input: readonly string[] | null | undefined): ApiScope[] | null {
  if (!input || input.length === 0) return null
  const wanted = new Set(input)
  if ([...wanted].some((scope) => !API_SCOPE_IDS.has(scope))) return null
  const scopes = API_SCOPES.filter((scope) => wanted.has(scope.id)).map((scope) => scope.id)
  return scopes.length > 0 ? scopes : null
}

export function canNameOnVertical(role: string, member: boolean) {
  if (role === "admin" || role === "super_admin" || role === "accounting") return true
  return role === "sales" && member
}

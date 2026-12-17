export type SigningMethod = "portal" | "email"

export function asSigningMethod(value: string | null | undefined): SigningMethod {
  return value === "email" ? "email" : "portal"
}

export function signingMethodLabel(method: SigningMethod) {
  return method === "email" ? "Email invite" : "Portal"
}

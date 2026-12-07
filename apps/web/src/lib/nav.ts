const adminPrefixes = [
  "/admin/verticals",
  "/admin/signing",
  "/admin/integrations",
  "/admin/users",
  "/admin/reports",
  "/admin/billing",
]

export function isAdminArea(pathname: string) {
  return (
    pathname === "/admin" ||
    adminPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
  )
}

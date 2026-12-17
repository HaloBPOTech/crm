"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { LogOut, Settings } from "lucide-react"
import { toast } from "sonner"
import { clearImpersonation, stopImpersonation } from "@/app/actions/impersonation"
import { createClient } from "@/lib/supabase/client"
import { ROLE_LABELS } from "@/lib/crm"
import type { UserRole } from "@/lib/database.types"
import { cn } from "@/lib/utils"
import { ToolBelt } from "@/components/tool-belt"
import { VerticalSwitcher } from "@/components/vertical-switcher"
import { Button } from "@/components/ui/button"
import { isAdminArea } from "@/lib/nav"
import type { TeamModel } from "@/lib/team-model"

type NavItem = {
  href: string
  label: string
  manager?: boolean
  team?: boolean
  chart?: boolean
  tiers?: boolean
}

const workLinks: NavItem[] = [
  { href: "/", label: "Home" },
  { href: "/accounts", label: "Accounts" },
  { href: "/my-team", label: "My team", team: true },
  { href: "/org-chart", label: "Org chart", chart: true },
]

const verticalAdminLinks: NavItem[] = [
  { href: "/configuration", label: "Configuration" },
  { href: "/admin/team", label: "Users" },
  { href: "/admin/tiers", label: "Sales tiers", tiers: true },
]

const adminLinks = [
  { href: "/admin", label: "Verticals" },
  { href: "/admin/integrations", label: "Integrations" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/users/chart", label: "Org chart" },
  { href: "/admin/reports", label: "Admin Reports" },
  { href: "/admin/billing", label: "Billing" },
]

function linkActive(href: string, pathname: string) {
  if (href === "/") return pathname === "/"
  if (href === "/admin") return pathname === "/admin" || pathname.startsWith("/admin/verticals")
  if (href === "/admin/users") return pathname === "/admin/users"
  return pathname === href || pathname.startsWith(`${href}/`)
}

function NavLink({
  href,
  pathname,
  children,
}: {
  href: string
  pathname: string
  children: React.ReactNode
}) {
  const active = linkActive(href, pathname)
  return (
    <Link
      href={href}
      className={cn(
        "rounded-lg px-3 py-2 text-sm whitespace-nowrap",
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </Link>
  )
}

export function AppShell({
  children,
  fullName,
  role,
  tools,
  vertical,
  verticals,
  canSwitch,
  impersonation,
  teamModel,
  teamLead,
}: {
  children: React.ReactNode
  fullName: string
  role: UserRole
  tools: { id: string; toolKey: string }[]
  vertical: { id: string; name: string; brandName: string | null } | null
  verticals: { id: string; name: string; brandName: string | null }[]
  canSwitch: boolean
  impersonation: { actorName: string; targetName: string } | null
  teamModel: TeamModel
  teamLead: boolean
}) {
  const pathname = usePathname()
  const router = useRouter()
  const manager = role === "super_admin" || role === "admin"
  const productName = role === "sales" ? vertical?.brandName?.trim() || "yourCRM" : "yourCRM"
  const inAdmin = manager && isAdminArea(pathname)
  const visible = inAdmin
    ? adminLinks
    : workLinks.filter((link) => {
        if (link.manager && !manager) return false
        if (link.team && !(role === "sales" && teamLead && teamModel === "teams")) return false
        if (link.chart && role === "sales" && teamModel === "teams") return false
        return true
      })
  const showVerticalAdmin = manager && Boolean(vertical) && !inAdmin

  async function signOut() {
    await clearImpersonation()
    const supabase = createClient()
    await supabase.auth.signOut()
    router.push("/login")
    router.refresh()
  }

  async function returnToSelf() {
    const result = await stopImpersonation()
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    router.push("/")
    router.refresh()
  }

  return (
    <div
      className={cn(
        "min-h-svh bg-muted/40 md:grid md:h-svh md:grid-cols-[240px_1fr]",
        impersonation && "md:grid-rows-[auto_minmax(0,1fr)]",
      )}
    >
      {impersonation ? (
        <div className="flex items-center justify-between gap-3 bg-amber-400 px-4 py-2 text-sm text-amber-950 md:col-span-2">
          <p>
            Viewing as <span className="font-medium">{impersonation.targetName}</span>
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="border-amber-950/20 bg-amber-50 text-amber-950 hover:bg-amber-100"
            onClick={returnToSelf}
          >
            Return to {impersonation.actorName}
          </Button>
        </div>
      ) : null}
      <aside className="flex min-h-0 flex-col overflow-y-auto border-b bg-background md:h-full md:border-r md:border-b-0">
        <div className="flex items-center gap-1 px-3 py-3">
          <p className="shrink-0 text-sm font-semibold tracking-tight">{productName}</p>
          {canSwitch ? (
            <VerticalSwitcher
              verticals={verticals}
              current={vertical}
              manager={manager}
            />
          ) : null}
        </div>
        {visible.length > 0 ? (
          <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:px-3">
            {visible.map((link) => (
              <NavLink key={link.href} href={link.href} pathname={pathname}>
                {link.label}
              </NavLink>
            ))}
          </nav>
        ) : null}
        {showVerticalAdmin ? (
          <nav className="border-t px-3 py-3 md:mt-auto">
            <p className="px-3 pb-1 text-xs font-medium text-muted-foreground">Vertical admin</p>
            <div className="flex gap-1 overflow-x-auto md:flex-col">
              {verticalAdminLinks
                .filter((link) => !link.tiers || teamModel === "tiers")
                .map((link) => (
                <NavLink key={link.href} href={link.href} pathname={pathname}>
                  {link.label}
                </NavLink>
              ))}
            </div>
          </nav>
        ) : null}
        <div className={cn("flex items-center gap-2 border-t px-3 py-3", showVerticalAdmin ? "" : "mt-auto")}>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{fullName}</p>
            <p className="truncate text-xs text-muted-foreground">{ROLE_LABELS[role]}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Profile"
              aria-current={pathname === "/profile" ? "page" : undefined}
              className={cn(pathname === "/profile" && "bg-muted")}
              render={<Link href="/profile" />}
            >
              <Settings />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Sign out"
              onClick={signOut}
            >
              <LogOut />
            </Button>
          </div>
        </div>
      </aside>
      <main
        className={cn(
          "min-h-0 w-full min-w-0 overflow-y-auto px-4 md:px-8",
          pathname === "/configuration" ||
          pathname.startsWith("/admin/verticals/") ||
          /^\/accounts\/[^/]+$/.test(pathname)
            ? "max-w-none"
            : "mx-auto max-w-5xl",
        )}
      >
        <div className="py-6 md:py-8">{children}</div>
      </main>
      <ToolBelt role={role} tools={tools} />
    </div>
  )
}

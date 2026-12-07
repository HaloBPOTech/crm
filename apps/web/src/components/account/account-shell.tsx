"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { ClipboardList, CreditCard, FileSignature, FolderOpen, House, LogOut, Menu } from "lucide-react"
import { leaveAccount } from "@/app/actions/account-sign-in"
import { ThemeToggle } from "@/components/theme-toggle"
import { Button } from "@/components/ui/button"
import type { CustomerAccount } from "@/lib/account-portal"
import { cn } from "@/lib/utils"

const links = [
  { href: "/account", label: "Home", icon: House, exact: true, count: "none" as const },
  { href: "/account/agreements", label: "Agreements", icon: FileSignature, exact: false, count: "agreements" as const },
  { href: "/account/documents", label: "Documents", icon: FolderOpen, exact: false, count: "documents" as const },
  { href: "/account/information", label: "Your information", icon: ClipboardList, exact: false, count: "none" as const },
  { href: "/account/payments", label: "Payments", icon: CreditCard, exact: false, count: "payments" as const },
]

function pageTitle(pathname: string) {
  const link = links.find((item) => (item.exact ? pathname === item.href : pathname.startsWith(item.href)))
  return link?.label ?? "Home"
}

export function AccountShell({
  account,
  children,
}: {
  account: CustomerAccount
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const waiting = account.agreements.filter((agreement) => agreement.kind === "waiting").length
  const needed = account.documents.filter((document) => document.needed).length
  const due = account.charges.filter((charge) => charge.status === "due").length
  const name = account.fullName || "Account"

  useEffect(() => {
    setOpen(false)
  }, [pathname])

  async function signOut() {
    setLeaving(true)
    await leaveAccount()
    router.push("/account/login")
    router.refresh()
  }

  return (
    <div className="min-h-svh bg-muted/40 md:grid md:h-svh md:grid-cols-[240px_minmax(0,1fr)]">
      {open ? (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          aria-label="Close menu"
          onClick={() => setOpen(false)}
        />
      ) : null}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r bg-background md:static md:z-auto md:flex md:w-auto",
          open ? "flex" : "hidden",
        )}
      >
        <div className="px-4 py-4">
          <p className="text-sm font-semibold tracking-tight">{account.brandName}</p>
          <p className="text-xs text-muted-foreground">Account</p>
        </div>
        <nav className="flex flex-col gap-1 px-3">
          {links.map((link) => {
            const active = link.exact ? pathname === link.href : pathname.startsWith(link.href)
            const count =
              link.count === "agreements" ? waiting : link.count === "documents" ? needed : link.count === "payments" ? due : 0
            const Icon = link.icon
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-sm",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{link.label}</span>
                {count > 0 ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-xs tabular-nums",
                      active ? "bg-primary-foreground/15" : "bg-muted text-foreground",
                    )}
                  >
                    {count}
                  </span>
                ) : null}
              </Link>
            )
          })}
        </nav>
        <div className="mt-auto border-t p-3">
          <p className="truncate px-1 text-sm font-medium">{name}</p>
          <p className="truncate px-1 text-xs text-muted-foreground">{account.email}</p>
          <div className="mt-3 flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              disabled={leaving}
              onClick={() => void signOut()}
            >
              <LogOut />
              {leaving ? "Signing out" : "Sign out"}
            </Button>
            <ThemeToggle iconOnly />
          </div>
        </div>
      </aside>
      <div className="flex min-h-svh min-w-0 flex-col md:h-svh md:min-h-0 md:overflow-y-auto">
        <div className="flex items-center gap-3 border-b bg-background px-4 py-3 md:hidden">
          <Button type="button" variant="outline" size="icon" aria-label="Open menu" onClick={() => setOpen(true)}>
            <Menu />
          </Button>
          <p className="truncate text-sm font-medium">{pageTitle(pathname)}</p>
        </div>
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  )
}

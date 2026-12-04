"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { ChevronsUpDown } from "lucide-react"
import { switchVertical } from "@/app/actions/workspace"
import { isAdminArea } from "@/lib/nav"
import { cn } from "@/lib/utils"

export function VerticalSwitcher({
  verticals,
  current,
  manager,
}: {
  verticals: { id: string; name: string }[]
  current: { id: string; name: string } | null
  manager: boolean
}) {
  const pathname = usePathname()
  const inAdmin = manager && isAdminArea(pathname)
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onPointer(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onPointer)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onPointer)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  return (
    <div ref={root} className="relative min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
        className="flex h-7 max-w-full items-center gap-1 rounded-md px-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <span className="truncate">{inAdmin ? "Admin" : (current?.name ?? "Choose")}</span>
        <ChevronsUpDown className="size-3.5 shrink-0 opacity-60" />
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute top-full left-0 z-50 mt-1 w-52 overflow-hidden rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {manager ? (
            <Link
              href="/admin"
              role="menuitem"
              className={cn(
                "block rounded-md px-2 py-1.5 text-sm hover:bg-muted",
                inAdmin && "bg-muted font-medium",
              )}
              onClick={() => setOpen(false)}
            >
              Admin
            </Link>
          ) : null}
          {manager && verticals.length > 0 ? <div className="my-1 border-t" /> : null}
          {verticals.map((vertical) => (
            <button
              key={vertical.id}
              type="button"
              role="menuitem"
              className={cn(
                "flex w-full items-center rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted",
                !inAdmin && vertical.id === current?.id && "bg-muted font-medium",
              )}
              onClick={() => {
                setOpen(false)
                if (inAdmin || vertical.id !== current?.id) void switchVertical(vertical.id)
              }}
            >
              <span className="truncate">{vertical.name}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

"use client"

import { useEffect, useRef, useState } from "react"
import { GripVertical, Wrench, X } from "lucide-react"
import { LogInAs } from "@/components/log-in-as"
import { ThemeToggle } from "@/components/theme-toggle"
import { cn } from "@/lib/utils"
import { ROLE_LABELS } from "@/lib/crm"
import { toolLabel } from "@/lib/tool-belt"
import type { UserRole } from "@/lib/database.types"

type Corner = "bottom-right" | "bottom-left" | "top-right" | "top-left"

const STORAGE_KEY = "cmr-tool-belt"
const CORNERS: Corner[] = ["bottom-right", "bottom-left", "top-right", "top-left"]

const cornerClass: Record<Corner, string> = {
  "bottom-right": "bottom-4 right-4 items-end",
  "bottom-left": "bottom-4 left-4 items-start md:left-[256px]",
  "top-right": "top-4 right-4 items-end",
  "top-left": "top-4 left-4 items-start md:left-[256px]",
}

function readCorner(): Corner {
  if (typeof window === "undefined") return "bottom-right"
  const saved = window.localStorage.getItem(STORAGE_KEY)
  return CORNERS.includes(saved as Corner) ? (saved as Corner) : "bottom-right"
}

function nearestCorner(left: number, top: number, width: number, height: number): Corner {
  const centerX = left + width / 2
  const centerY = top + height / 2
  const right = centerX > window.innerWidth / 2
  const bottom = centerY > window.innerHeight / 2
  if (bottom && right) return "bottom-right"
  if (bottom) return "bottom-left"
  if (right) return "top-right"
  return "top-left"
}

export function ToolBelt({
  role,
  tools,
}: {
  role: UserRole
  tools: { id: string; toolKey: string }[]
}) {
  const beltName = ROLE_LABELS[role]
  const rootRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    left: number
    top: number
    moved: boolean
  } | null>(null)
  const [corner, setCorner] = useState<Corner>("bottom-right")
  const [ready, setReady] = useState(false)
  const [float, setFloat] = useState<{ left: number; top: number } | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    setCorner(readCorner())
    setReady(true)
  }, [])

  useEffect(() => {
    if (!ready) return
    window.localStorage.setItem(STORAGE_KEY, corner)
  }, [corner, ready])

  function onPointerDown(event: React.PointerEvent<HTMLElement>) {
    if (event.button !== 0) return
    const rect = rootRef.current?.getBoundingClientRect()
    if (!rect) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: rect.left,
      top: rect.top,
      moved: false,
    }
  }

  function onPointerMove(event: React.PointerEvent<HTMLElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (!drag.moved && Math.hypot(dx, dy) < 5) return
    drag.moved = true
    const rect = rootRef.current?.getBoundingClientRect()
    const width = rect?.width ?? 0
    const height = rect?.height ?? 0
    const left = Math.min(Math.max(8, drag.left + dx), window.innerWidth - width - 8)
    const top = Math.min(Math.max(8, drag.top + dy), window.innerHeight - height - 8)
    setFloat({ left, top })
  }

  function finishDrag(event: React.PointerEvent<HTMLElement>, toggleOnClick: boolean) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    if (!drag.moved) {
      if (toggleOnClick) setOpen(true)
      return
    }
    const rect = rootRef.current?.getBoundingClientRect()
    if (rect) setCorner(nearestCorner(rect.left, rect.top, rect.width, rect.height))
    setFloat(null)
  }

  return (
    <div
      ref={rootRef}
      className={cn("fixed z-40 flex flex-col", float ? "" : cornerClass[corner])}
      style={float ? { left: float.left, top: float.top } : undefined}
    >
      {open ? (
        <section className="w-72 rounded-2xl border bg-background p-3 text-sm shadow-lg">
          <header className="flex items-start gap-2">
            <button
              type="button"
              aria-label="Move tool belt"
              className="mt-0.5 cursor-grab rounded-md p-1 text-muted-foreground hover:bg-muted active:cursor-grabbing"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={(event) => finishDrag(event, false)}
              onPointerCancel={(event) => finishDrag(event, false)}
            >
              <GripVertical className="size-4" />
            </button>
            <div className="min-w-0 flex-1">
              <p className="font-medium">Tool belt</p>
              <p className="truncate text-xs text-muted-foreground">{beltName}</p>
            </div>
            <ThemeToggle iconOnly />
            <button
              type="button"
              aria-label="Close tool belt"
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => setOpen(false)}
            >
              <X className="size-4" />
            </button>
          </header>
          {tools.length === 0 ? (
            <div className="mt-3 rounded-xl border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
              Nothing on this belt yet.
            </div>
          ) : (
            <ul className="mt-3 space-y-1">
              {tools.map((tool) => (
                <li key={tool.id}>
                  {tool.toolKey === "impersonate" && role === "super_admin" ? (
                    <LogInAs />
                  ) : (
                    <div className="rounded-lg px-2 py-1.5 text-sm">{toolLabel(tool.toolKey)}</div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <button
          type="button"
          className="flex cursor-grab items-center gap-2 rounded-full border bg-background px-3 py-2 shadow-lg active:cursor-grabbing"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => finishDrag(event, true)}
          onPointerCancel={(event) => finishDrag(event, false)}
        >
          <Wrench className="size-4" />
          <span className="text-sm font-medium">Tools</span>
        </button>
      )}
    </div>
  )
}

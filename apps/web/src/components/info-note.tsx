"use client"

import { Info } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"

export function InfoNote({ children }: { children: string }) {
  const [pinned, setPinned] = useState(false)
  const [hover, setHover] = useState(false)
  const [point, setPoint] = useState<{ top: number; left: number } | null>(null)
  const rootRef = useRef<HTMLSpanElement>(null)
  const noteId = useId()
  const open = pinned || hover

  function place() {
    const rect = rootRef.current?.getBoundingClientRect()
    if (!rect) return
    const width = 256
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8)
    setPoint({ top: rect.bottom + 6, left })
  }

  useEffect(() => {
    if (!open) return
    place()
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setPinned(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setPinned(false)
    }
    window.addEventListener("scroll", place, true)
    window.addEventListener("resize", place)
    document.addEventListener("mousedown", onPointerDown)
    document.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("scroll", place, true)
      window.removeEventListener("resize", place)
      document.removeEventListener("mousedown", onPointerDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  return (
    <span ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        aria-label="More information"
        aria-expanded={open}
        aria-describedby={open ? noteId : undefined}
        className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
        onClick={() => setPinned((value) => !value)}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
      >
        <Info className="size-3.5" />
      </button>
      {open && point ? (
        <span
          id={noteId}
          role="tooltip"
          style={{ top: point.top, left: point.left }}
          className="fixed z-50 w-64 rounded-lg border bg-popover px-2.5 py-2 text-left text-xs font-normal tracking-normal text-popover-foreground normal-case shadow-md"
        >
          {children}
        </span>
      ) : null}
    </span>
  )
}

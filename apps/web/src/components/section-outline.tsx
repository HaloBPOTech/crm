"use client"

import { useEffect, useRef, useState } from "react"
import { ChevronDown, ChevronRight, ChevronsDownUp } from "lucide-react"
import type { FieldMark } from "@/components/accounts/intake-diff"
import { cn } from "@/lib/utils"

export type OutlineSection = { id: string; title: string; position: number }

export type OutlineField = {
  id: string
  section_id: string
  label: string
  position: number
}

export function stickOffset() {
  return window.matchMedia("(min-width: 1024px)").matches ? 0 : 48
}

export function scrollingParent(node: Element) {
  let el = node.parentElement
  while (el) {
    const overflow = getComputedStyle(el).overflowY
    const scrolls = overflow === "auto" || overflow === "scroll" || overflow === "overlay"
    if (scrolls && el.scrollHeight > el.clientHeight + 1) return el
    el = el.parentElement
  }
  return document.scrollingElement instanceof HTMLElement ? document.scrollingElement : null
}

export function scrollToNode(elementId: string, underHeader: boolean) {
  const node = document.getElementById(elementId)
  const root = node ? scrollingParent(node) : null
  if (!node || !root) return
  const header = underHeader
    ? node.closest("section")?.querySelector("[data-section-header]")
    : null
  const cover = header instanceof HTMLElement ? header.getBoundingClientRect().height + 8 : 0
  const top =
    node.getBoundingClientRect().top -
    root.getBoundingClientRect().top +
    root.scrollTop -
    stickOffset() -
    cover
  root.scrollTo({ top: Math.max(0, top), behavior: "smooth" })
}

const markClass: Record<FieldMark, string> = {
  pending: "bg-yellow-400",
  complete: "bg-green-500",
  error: "bg-red-500",
}

const markLabel: Record<FieldMark, string> = {
  pending: "Pending",
  complete: "Complete",
  error: "Needs attention",
}

export function StatusDot({ mark, className }: { mark: FieldMark; className?: string }) {
  return (
    <span
      aria-label={markLabel[mark]}
      className={cn("size-1.5 shrink-0 rounded-full", markClass[mark], className)}
    />
  )
}

export function SectionOutline({
  sections,
  fields,
  activeId,
  fieldMarks,
  onJump,
  onJumpField,
  className,
  horizontal = false,
}: {
  sections: OutlineSection[]
  fields: OutlineField[]
  activeId: string
  fieldMarks?: Record<string, FieldMark>
  onJump: (id: string) => void
  onJumpField: (sectionId: string, fieldId: string) => void
  className?: string
  horizontal?: boolean
}) {
  const navRef = useRef<HTMLElement>(null)
  const [stuck, setStuck] = useState(false)
  const [openIds, setOpenIds] = useState<Set<string>>(new Set())

  useEffect(() => {
    const node = navRef.current
    if (!node) return
    const scrollRoot = scrollingParent(node)
    if (!scrollRoot) return
    const outline = node
    const root = scrollRoot

    function onScroll() {
      const limit = root.getBoundingClientRect().top + 32
      setStuck(outline.getBoundingClientRect().top <= limit + 1)
    }

    onScroll()
    root.addEventListener("scroll", onScroll, { passive: true })
    return () => root.removeEventListener("scroll", onScroll)
  }, [sections.length])

  function scrollToTop() {
    const node = navRef.current
    const root = node ? scrollingParent(node) : null
    if (!root) return
    root.scrollTo({ top: 0, behavior: "smooth" })
  }

  function toggleSection(id: string) {
    setOpenIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  if (sections.length === 0) return null
  return (
    <nav ref={navRef} aria-label="Sections" className={className}>
      <div className={cn("flex items-center justify-between gap-2", horizontal ? "" : "px-2 pb-2")}>
        <div className="flex min-w-0 items-center gap-1">
          <p className={cn("text-xs font-medium text-muted-foreground", horizontal && "sr-only")}>
            Sections
          </p>
          {horizontal ? null : (
            <button
              type="button"
              aria-label="Collapse all sections"
              onClick={() => setOpenIds(new Set())}
              className="rounded-md p-1 text-muted-foreground hover:bg-background/70 hover:text-foreground"
            >
              <ChevronsDownUp className="size-3.5" />
            </button>
          )}
        </div>
        {stuck && !horizontal ? (
          <button
            type="button"
            onClick={scrollToTop}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            scroll to top
          </button>
        ) : null}
      </div>
      <ul className={cn(horizontal ? "flex gap-1 overflow-x-auto" : "space-y-0.5")}>
        {sections.map((section) => {
          const active = section.id === activeId
          const open = openIds.has(section.id)
          const label = section.title.trim() || "Untitled section"
          const sectionFields = fields
            .filter((field) => field.section_id === section.id)
            .sort((a, b) => a.position - b.position)
          const percent = sectionPercent(sectionFields, fieldMarks)
          const mark = sectionMark(sectionFields, fieldMarks)
          return (
            <li key={section.id} className={horizontal ? "shrink-0" : undefined}>
              <div className={cn("flex items-center", horizontal ? "" : "gap-0.5")}>
                {horizontal ? null : (
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-label={`${open ? "Collapse" : "Expand"} ${label}`}
                    onClick={() => toggleSection(section.id)}
                    className="rounded-md p-1 text-muted-foreground hover:bg-background/70 hover:text-foreground"
                  >
                    {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onJump(section.id)}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "flex min-w-0 items-center gap-2 text-left text-sm",
                    horizontal
                      ? "rounded-full px-3 py-1"
                      : "flex-1 rounded-md px-2 py-1.5",
                    active
                      ? "bg-background font-medium text-foreground shadow-sm ring-1 ring-foreground/10"
                      : "text-muted-foreground hover:bg-background/70 hover:text-foreground",
                  )}
                >
                  {mark ? <StatusDot mark={mark} className="size-2" /> : null}
                  <span className="truncate">{label}</span>
                  {percent === null ? null : (
                    <span className="shrink-0 text-xs tabular-nums">{percent}%</span>
                  )}
                </button>
              </div>
              {open && !horizontal ? (
                <ul className="mt-0.5 space-y-0.5 pl-5">
                  {sectionFields.length === 0 ? (
                    <li className="px-2 py-1 text-xs text-muted-foreground">No fields</li>
                  ) : (
                    sectionFields.map((field) => (
                      <li key={field.id}>
                        <button
                          type="button"
                          onClick={() => onJumpField(section.id, field.id)}
                          className="flex w-full items-center gap-2 truncate rounded-md px-2 py-1 text-left text-xs text-muted-foreground hover:bg-background/70 hover:text-foreground"
                        >
                          {fieldMarks?.[field.id] ? <StatusDot mark={fieldMarks[field.id]} /> : null}
                          <span className="truncate">{field.label.trim() || "Untitled field"}</span>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              ) : null}
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

function sectionMark(fields: OutlineField[], marks: Record<string, FieldMark> | undefined): FieldMark | null {
  if (!marks || fields.length === 0) return null
  if (fields.some((field) => marks[field.id] === "error")) return "error"
  if (fields.every((field) => marks[field.id] === "complete")) return "complete"
  return "pending"
}

function sectionPercent(fields: OutlineField[], marks: Record<string, FieldMark> | undefined) {
  if (!marks || fields.length === 0) return null
  const done = fields.filter((field) => marks[field.id] === "complete").length
  return Math.round((done / fields.length) * 100)
}

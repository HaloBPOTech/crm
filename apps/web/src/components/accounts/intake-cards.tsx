"use client"

import { ChevronLeft, ChevronRight, GalleryHorizontal, LayoutList } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import { cn } from "@/lib/utils"

export type IntakeView = "list" | "cards"

export function IntakeViewToggle({
  value,
  onChange,
  className,
}: {
  value: IntakeView
  onChange: (value: IntakeView) => void
  className?: string
}) {
  const options = [
    { value: "list" as const, label: "List", icon: LayoutList },
    { value: "cards" as const, label: "Cards", icon: GalleryHorizontal },
  ]
  return (
    <div
      role="group"
      aria-label="Intake view"
      className={cn("inline-flex rounded-lg bg-muted p-0.5", className)}
    >
      {options.map((option) => {
        const selected = value === option.value
        const Icon = option.icon
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium",
              selected
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-3.5" />
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export function IntakeCards({
  sections,
  activeId,
  onSelect,
  renderSlide,
  renderHeader,
}: {
  sections: { id: string; title: string; percent?: number }[]
  activeId: string
  onSelect: (id: string) => void
  renderSlide: (sectionId: string) => ReactNode
  renderHeader?: (section: { id: string; title: string; percent?: number }) => ReactNode
}) {
  const frameRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{
    pointerId: number
    x: number
    y: number
    axis: "x" | "y" | null
  } | null>(null)
  const [width, setWidth] = useState(0)
  const [dragX, setDragX] = useState(0)
  const [dragging, setDragging] = useState(false)

  const found = sections.findIndex((section) => section.id === activeId)
  const index = found === -1 ? 0 : found
  const active = sections[index]

  useLayoutEffect(() => {
    const node = frameRef.current
    if (!node) return
    const measure = () => setWidth(node.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    dragRef.current = null
    setDragX(0)
    setDragging(false)
  }, [activeId])

  if (!active) return null

  const slideWidth = width > 0 ? Math.round(width * 0.86) : 0
  const gap = 20
  const pad = width > 0 ? (width - slideWidth) / 2 : 0
  const x = pad - index * (slideWidth + gap) + dragX

  function go(delta: number) {
    const next = sections[index + delta]
    if (next) onSelect(next.id)
  }

  function finishDrag(dx: number, axis: "x" | "y" | null) {
    dragRef.current = null
    const threshold = Math.min(96, Math.max(56, slideWidth * 0.18))
    const step = axis === "x" && Math.abs(dx) >= threshold ? (dx < 0 ? 1 : -1) : 0
    const next = step === 0 ? null : sections[index + step]
    setDragging(false)
    setDragX(0)
    if (next) onSelect(next.id)
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    const target = event.target
    if (
      target instanceof Element &&
      target.closest(
        "input, textarea, select, button, a, label, [role='combobox'], [role='listbox'], [role='option']",
      )
    ) {
      return
    }
    dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, axis: null }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    if (!drag.axis) {
      if (Math.hypot(dx, dy) < 8) return
      drag.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y"
      if (drag.axis === "y") {
        dragRef.current = null
        return
      }
      setDragging(true)
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    let next = dx
    const atStart = index === 0 && next > 0
    const atEnd = index === sections.length - 1 && next < 0
    if (atStart || atEnd) next *= 0.35
    setDragX(next)
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    finishDrag(event.clientX - drag.x, drag.axis)
  }

  return (
    <div className="relative">
      <p className="sr-only" aria-live="polite">
        {active.title}, section {index + 1} of {sections.length}
      </p>
      <button
        type="button"
        aria-label="Previous section"
        disabled={index === 0}
        onClick={() => go(-1)}
        className="absolute top-1/2 left-1 z-20 grid size-9 -translate-y-1/2 place-items-center rounded-full border bg-card shadow-md disabled:pointer-events-none disabled:opacity-30"
      >
        <ChevronLeft className="size-5" />
      </button>
      <button
        type="button"
        aria-label="Next section"
        disabled={index === sections.length - 1}
        onClick={() => go(1)}
        className="absolute top-1/2 right-1 z-20 grid size-9 -translate-y-1/2 place-items-center rounded-full border bg-card shadow-md disabled:pointer-events-none disabled:opacity-30"
      >
        <ChevronRight className="size-5" />
      </button>
      <div
        ref={frameRef}
        className={cn("overflow-hidden", dragging && "cursor-grabbing")}
        style={{ touchAction: "pan-y" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div
          className="flex items-stretch"
          style={{
            gap,
            transform: `translate3d(${x}px, 0, 0)`,
            transition: dragging || width === 0 ? "none" : "transform 480ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          {sections.map((section, sectionIndex) => {
            const selected = section.id === active.id
            return (
              <div
                key={section.id}
                id={`intake-section-${section.id}`}
                className="relative shrink-0"
                style={{ width: slideWidth }}
              >
                <article
                  inert={selected ? undefined : true}
                  className={cn(
                    "flex min-h-[22rem] flex-col overflow-hidden rounded-2xl border bg-card shadow-lg transition duration-500",
                    selected ? "scale-100 opacity-100" : "scale-[0.96] opacity-60",
                  )}
                  style={{ maxHeight: "min(40rem, calc(100svh - 16rem))" }}
                >
                  <div className="shrink-0 cursor-grab border-b bg-muted px-4 py-3 active:cursor-grabbing">
                    {renderHeader ? (
                      renderHeader(section)
                    ) : (
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs text-muted-foreground">
                            {sectionIndex + 1} of {sections.length}
                          </p>
                          <h2 className="truncate text-xl font-medium">{section.title}</h2>
                        </div>
                        {typeof section.percent === "number" ? (
                          <span className="text-sm tabular-nums text-muted-foreground">{section.percent}%</span>
                        ) : null}
                      </div>
                    )}
                  </div>
                  {typeof section.percent === "number" ? (
                    <div className="h-0.5 shrink-0 bg-muted">
                      <div
                        className="h-full bg-foreground/70"
                        style={{ width: `${section.percent}%` }}
                      />
                    </div>
                  ) : null}
                  <div data-card-body className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                    {renderSlide(section.id)}
                  </div>
                </article>
                {selected ? null : (
                  <button
                    type="button"
                    aria-label={`Show ${section.title}`}
                    onClick={() => onSelect(section.id)}
                    className="absolute inset-0 z-10 cursor-pointer rounded-2xl"
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>
      <div className="mt-4 flex items-center justify-center gap-1.5">
        {sections.map((section, dot) => (
          <button
            key={section.id}
            type="button"
            aria-label={section.title}
            aria-current={dot === index ? "true" : undefined}
            onClick={() => onSelect(section.id)}
            className={cn(
              "h-1.5 rounded-full transition-all",
              dot === index ? "w-6 bg-foreground" : "w-1.5 bg-foreground/25 hover:bg-foreground/45",
            )}
          />
        ))}
      </div>
    </div>
  )
}

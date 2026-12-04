"use client"

import { useEffect, useRef, useState, type PointerEvent } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ChevronDown, ChevronRight, ChevronsDownUp, Ellipsis, GripVertical } from "lucide-react"
import { toast } from "sonner"
import {
  addDocumentType,
  addField,
  addSection,
  addStatus,
  deleteDocumentType,
  deleteField,
  deleteSection,
  deleteStatus,
  reorderFields,
  reorderStatuses,
  renameSection,
  restoreField,
  restoreSection,
  updateDocumentType,
  updateField,
  updateStatus,
} from "@/app/actions/admin"
import { ColorsManager } from "@/components/admin/colors-manager"
import { FormPreview } from "@/components/admin/form-preview"
import { ListsManager } from "@/components/admin/lists-manager"
import type { NamedColor } from "@/components/colors/color-field"
import { ChoiceSelect } from "@/components/choice-select"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { FIELD_TYPES, asOptions } from "@/lib/crm"
import type { FieldType, Json } from "@/lib/database.types"
import { cn } from "@/lib/utils"

type Status = {
  id: string
  label: string
  position: number
  is_closed: boolean
}

type Section = { id: string; title: string; position: number }

type Field = {
  id: string
  section_id: string
  key: string
  label: string
  field_type: FieldType
  required: boolean
  multiple: boolean
  on_draft: boolean
  draft_required: boolean
  options: Json
  position: number
}

type DocumentType = {
  id: string
  label: string
  required: boolean
  position: number
}

export function VerticalEditor({
  vertical,
  statuses,
  sections,
  fields,
  documentTypes,
  colors,
  lists,
  listValues,
  back,
}: {
  vertical: { id: string; name: string }
  statuses: Status[]
  sections: Section[]
  fields: Field[]
  documentTypes: DocumentType[]
  colors: NamedColor[]
  lists: { id: string; name: string }[]
  listValues: { id: string; listId: string; value: string }[]
  back?: { href: string; label: string }
}) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-sky-200 bg-sky-50 px-5 py-4 sm:flex-row sm:items-start sm:justify-between dark:border-sky-900 dark:bg-sky-950/40">
        <div>
          {back ? (
            <Link
              href={back.href}
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              {back.label}
            </Link>
          ) : null}
          <h1 className="text-2xl font-semibold tracking-tight">{vertical.name}</h1>
        </div>
        <FormPreview
          verticalName={vertical.name}
          sections={sections}
          fields={fields}
          statuses={statuses}
        />
      </div>
      <Tabs defaultValue="statuses">
        <TabsList>
          <TabsTrigger value="statuses">Statuses</TabsTrigger>
          <TabsTrigger value="intake">Intake</TabsTrigger>
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="colors">Colors</TabsTrigger>
          <TabsTrigger value="lists">Lists</TabsTrigger>
        </TabsList>
        <TabsContent value="statuses" className="pt-4">
          <StatusesTab verticalId={vertical.id} statuses={statuses} />
        </TabsContent>
        <TabsContent value="intake" className="pt-4">
          <IntakeTab
            verticalId={vertical.id}
            sections={sections}
            fields={fields}
          />
        </TabsContent>
        <TabsContent value="documents" className="pt-4">
          <DocumentsTab verticalId={vertical.id} documentTypes={documentTypes} />
        </TabsContent>
        <TabsContent value="colors" className="pt-4">
          <ColorsManager verticalId={vertical.id} colors={colors} />
        </TabsContent>
        <TabsContent value="lists" className="pt-4">
          <ListsManager verticalId={vertical.id} lists={lists} values={listValues} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function StatusesTab({
  verticalId,
  statuses,
}: {
  verticalId: string
  statuses: Status[]
}) {
  const router = useRouter()
  const [label, setLabel] = useState("")
  const ordered = [...statuses].sort((a, b) => a.position - b.position)

  async function run(result: Promise<{ ok: boolean; error?: string }>) {
    const settled = await result
    if (!settled.ok) toast.error(settled.error)
    else router.refresh()
  }

  async function move(index: number, direction: -1 | 1) {
    const nextIndex = index + direction
    if (nextIndex < 0 || nextIndex >= ordered.length) return
    const ids = ordered.map((status) => status.id)
    const [moved] = ids.splice(index, 1)
    ids.splice(nextIndex, 0, moved)
    await run(reorderStatuses(verticalId, ids))
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Keep this short. These are account statuses, not dialer dispositions.
      </p>
      {ordered.map((status, index) => (
        <div
          key={status.id}
          className="flex flex-col gap-2 rounded-xl border bg-background p-3 sm:flex-row sm:items-center"
        >
          <Input
            defaultValue={status.label}
            className="h-10"
            onBlur={(event) => {
              if (event.target.value.trim() !== status.label) {
                void run(
                  updateStatus(status.id, verticalId, {
                    label: event.target.value,
                  }),
                )
              }
            }}
          />
          <label className="flex items-center gap-2 text-sm whitespace-nowrap">
            <Checkbox
              checked={status.is_closed}
              onCheckedChange={(checked) =>
                void run(
                  updateStatus(status.id, verticalId, {
                    isClosed: checked === true,
                  }),
                )
              }
            />
            Closed
          </label>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={index === 0} onClick={() => move(index, -1)}>
              Up
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={index === ordered.length - 1}
              onClick={() => move(index, 1)}
            >
              Down
            </Button>
            <Button variant="ghost" size="sm" onClick={() => run(deleteStatus(status.id, verticalId))}>
              Remove
            </Button>
          </div>
        </div>
      ))}
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault()
          void run(addStatus(verticalId, label)).then(() => setLabel(""))
        }}
      >
        <Input
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="New status"
          className="h-10"
        />
        <Button type="submit">Add status</Button>
      </form>
    </div>
  )
}

function IntakeTab({
  verticalId,
  sections,
  fields,
}: {
  verticalId: string
  sections: Section[]
  fields: Field[]
}) {
  const router = useRouter()
  const rootRef = useRef<HTMLDivElement>(null)
  const undoStack = useRef<Array<() => Promise<{ ok: boolean; error?: string }>>>([])
  const undoing = useRef(false)
  const undoLast = useRef<() => Promise<void>>(async () => {})
  const [title, setTitle] = useState("")
  const [clip, setClip] = useState<FieldClip | null>(null)
  const [activeId, setActiveId] = useState(sections[0]?.id ?? "")
  const ordered = [...sections].sort((a, b) => a.position - b.position)
  const sectionKey = ordered.map((section) => section.id).join(",")

  function remember(undo: () => Promise<{ ok: boolean; error?: string }>) {
    undoStack.current.push(undo)
    if (undoStack.current.length > 50) undoStack.current.shift()
  }

  function finish<T extends { ok: boolean; error?: string }>(
    settled: T,
    undo?: (saved: T & { ok: true }) => () => Promise<{ ok: boolean; error?: string }>,
  ) {
    if (!settled.ok) toast.error(settled.error)
    else {
      const action = undo?.(settled as T & { ok: true })
      if (action) remember(action)
      router.refresh()
    }
    return settled
  }

  undoLast.current = async () => {
    if (undoing.current) return
    const action = undoStack.current.pop()
    if (!action) return
    undoing.current = true
    try {
      const settled = await action()
      if (!settled.ok) {
        undoStack.current.push(action)
        toast.error(settled.error ?? "Could not undo.")
        return
      }
      router.refresh()
    } finally {
      undoing.current = false
    }
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "z" || event.shiftKey || event.altKey) return
      if (!event.metaKey && !event.ctrlKey) return
      if (event.metaKey && event.ctrlKey) return
      const panel = rootRef.current
      if (!panel || panel.getClientRects().length === 0) return
      if (event.target instanceof Element && event.target.closest("[role='dialog']")) return
      if (isEditingText(event.target)) return
      if (undoStack.current.length === 0) return
      event.preventDefault()
      void undoLast.current()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  useEffect(() => {
    const ids = sectionKey ? sectionKey.split(",") : []
    const root = document.querySelector("main")
    if (!root || ids.length === 0) return
    const scrollRoot = root

    function currentSection() {
      const edge = scrollRoot.getBoundingClientRect().top + stickOffset() + 1
      for (const id of ids) {
        const node = document.getElementById(`intake-section-${id}`)
        if (!node) continue
        const rect = node.getBoundingClientRect()
        if (rect.top <= edge && rect.bottom > edge) return id
      }
      let crossed = ""
      for (const id of ids) {
        const node = document.getElementById(`intake-section-${id}`)
        if (node && node.getBoundingClientRect().top <= edge) crossed = id
      }
      return crossed || ids[0]
    }

    function onScroll() {
      setActiveId(currentSection())
    }

    onScroll()
    scrollRoot.addEventListener("scroll", onScroll, { passive: true })
    return () => scrollRoot.removeEventListener("scroll", onScroll)
  }, [sectionKey])

  function scrollToNode(elementId: string, underHeader: boolean) {
    const node = document.getElementById(elementId)
    const root = node?.closest("main")
    if (!node || !(root instanceof HTMLElement)) return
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

  function copyField(id: string) {
    const field = fields.find((item) => item.id === id)
    if (!field) return
    setClip(clipFrom(field))
  }

  function cutField(id: string) {
    const field = fields.find((item) => item.id === id)
    if (!field) return
    const snapshot = fieldSnapshot(field)
    setClip(clipFrom(field))
    void deleteField(id, verticalId).then((settled) => {
      if (!settled.ok) setClip(null)
      finish(settled, () => () => restoreField(verticalId, snapshot))
    })
  }

  function changeFieldType(id: string, fieldType: FieldType) {
    const field = fields.find((item) => item.id === id)
    if (!field || field.field_type === fieldType) return
    const patch: FieldPatch = { fieldType }
    if (fieldType !== "select") patch.multiple = false
    const previous = previousFieldPatch(field, patch)
    void updateField(id, verticalId, patch).then((settled) =>
      finish(settled, () => () => updateField(id, verticalId, previous)),
    )
  }

  async function placeField(
    sectionId: string,
    anchorId: string,
    place: "above" | "below",
    input: {
      label: string
      fieldType: FieldType
      required: boolean
      onDraft: boolean
      draftRequired: boolean
      multiple: boolean
      options: string[]
    },
  ) {
    const settled = await addField({ verticalId, sectionId, ...input })
    if (!settled.ok) {
      toast.error(settled.error)
      return
    }
    const ids = fields
      .filter((field) => field.section_id === sectionId)
      .sort((a, b) => a.position - b.position)
      .map((field) => field.id)
    const index = ids.indexOf(anchorId)
    const at = index < 0 ? ids.length : place === "above" ? index : index + 1
    const order = ids.slice()
    order.splice(at, 0, settled.id)
    const moved = await reorderFields(verticalId, sectionId, order)
    if (!moved.ok) {
      toast.error(moved.error)
      return
    }
    remember(() => deleteField(settled.id, verticalId))
    router.refresh()
  }

  function jumpTo(id: string) {
    setActiveId(id)
    scrollToNode(`intake-section-${id}`, false)
  }

  function jumpToField(sectionId: string, fieldId: string) {
    setActiveId(sectionId)
    scrollToNode(`intake-field-${fieldId}`, true)
  }

  return (
    <div
      ref={rootRef}
      className={
        ordered.length > 0
          ? "lg:grid lg:grid-cols-[minmax(0,1fr)_15rem] lg:items-start lg:gap-8"
          : undefined
      }
    >
      <div className="min-w-0 space-y-4">
        <SectionMap
          sections={ordered}
          fields={fields}
          activeId={activeId}
          onJump={jumpTo}
          onJumpField={jumpToField}
          className="sticky top-0 z-30 border-b bg-background py-2 lg:hidden"
          horizontal
        />
        {ordered.map((section) => (
        <section
          key={section.id}
          id={`intake-section-${section.id}`}
          className="rounded-xl border bg-background"
        >
          <div
            data-section-header
            className="sticky top-12 z-20 flex flex-col gap-2 rounded-t-xl border-b bg-background px-4 py-3 sm:flex-row lg:top-0"
          >
            <Input
              key={section.title}
              defaultValue={section.title}
              className="h-10 font-medium"
              onBlur={(event) => {
                const next = event.target.value.trim()
                if (!next || next === section.title) return
                const previous = section.title
                void renameSection(section.id, verticalId, next).then((settled) =>
                  finish(settled, () => () => renameSection(section.id, verticalId, previous)),
                )
              }}
            />
            <Button
              variant="ghost"
              onClick={() => {
                const snapshot = {
                  id: section.id,
                  title: section.title,
                  position: section.position,
                }
                const sectionFields = fields
                  .filter((field) => field.section_id === section.id)
                  .map(fieldSnapshot)
                void deleteSection(section.id, verticalId).then((settled) =>
                  finish(settled, () => () => restoreSection(verticalId, snapshot, sectionFields)),
                )
              }}
            >
              Remove section
            </Button>
          </div>
          <div className="space-y-3 p-4">
            <SectionFields
              sectionId={section.id}
              fields={fields}
              onSave={(id, patch) => {
                const field = fields.find((item) => item.id === id)
                if (!field) return
                const previous = previousFieldPatch(field, patch)
                void updateField(id, verticalId, patch).then((settled) =>
                  finish(settled, () => () => updateField(id, verticalId, previous)),
                )
              }}
              onDelete={(id) => {
                const field = fields.find((item) => item.id === id)
                if (!field) return
                const snapshot = fieldSnapshot(field)
                void deleteField(id, verticalId).then((settled) =>
                  finish(settled, () => () => restoreField(verticalId, snapshot)),
                )
              }}
              onReorder={(orderedIds) => {
                const previous = fields
                  .filter((field) => field.section_id === section.id)
                  .sort((a, b) => a.position - b.position)
                  .map((field) => field.id)
                const result = reorderFields(verticalId, section.id, orderedIds)
                void result.then((settled) =>
                  finish(settled, () => () => reorderFields(verticalId, section.id, previous)),
                )
                return result
              }}
              canPaste={clip !== null}
              onChangeType={changeFieldType}
              onCopy={copyField}
              onCut={cutField}
              onPaste={(anchorId, place) => {
                if (!clip) return
                void placeField(section.id, anchorId, place, clip)
              }}
              onInsert={(anchorId, place) => {
                void placeField(section.id, anchorId, place, blankField())
              }}
            />
            <AddField
              onAdd={(input) =>
                void addField({
                  verticalId,
                  sectionId: section.id,
                  ...input,
                }).then((settled) =>
                  finish(settled, (saved) => () => deleteField(saved.id, verticalId)),
                )
              }
            />
          </div>
        </section>
      ))}
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault()
          void addSection(verticalId, title).then((settled) => {
            if (settled.ok) setTitle("")
            finish(settled, (saved) => () => deleteSection(saved.id, verticalId))
          })
        }}
      >
        <Input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="New section"
          className="h-10"
        />
        <Button type="submit">Add section</Button>
      </form>
      </div>
      <SectionMap
        sections={ordered}
        fields={fields}
        activeId={activeId}
        onJump={jumpTo}
        onJumpField={jumpToField}
        className="sticky top-8 z-30 hidden max-h-[calc(100svh-2rem)] overflow-y-auto lg:block"
      />
    </div>
  )
}

function isEditingText(target: EventTarget | null) {
  if (target instanceof HTMLTextAreaElement) return target.value !== target.defaultValue
  if (!(target instanceof HTMLInputElement)) return false
  if (target.type === "checkbox" || target.type === "radio" || target.type === "button") return false
  return target.value !== target.defaultValue
}

function fieldSnapshot(field: Field) {
  return {
    id: field.id,
    sectionId: field.section_id,
    key: field.key,
    label: field.label,
    fieldType: field.field_type,
    required: field.required,
    multiple: field.multiple,
    onDraft: field.on_draft,
    draftRequired: field.draft_required,
    options: field.options,
    position: field.position,
  }
}

function previousFieldPatch(field: Field, patch: FieldPatch): FieldPatch {
  const previous: FieldPatch = {}
  if (patch.label !== undefined) previous.label = field.label
  if (patch.required !== undefined) previous.required = field.required
  if (patch.onDraft !== undefined) previous.onDraft = field.on_draft
  if (patch.draftRequired !== undefined) previous.draftRequired = field.draft_required
  if (patch.multiple !== undefined) previous.multiple = field.multiple
  if (patch.options !== undefined) previous.options = asOptions(field.options)
  if (patch.fieldType !== undefined) previous.fieldType = field.field_type
  return previous
}

type FieldClip = {
  label: string
  fieldType: FieldType
  required: boolean
  onDraft: boolean
  draftRequired: boolean
  multiple: boolean
  options: string[]
}

function clipFrom(field: Field): FieldClip {
  return {
    label: field.label,
    fieldType: field.field_type,
    required: field.required,
    onDraft: field.on_draft,
    draftRequired: field.draft_required,
    multiple: field.multiple,
    options: asOptions(field.options),
  }
}

function blankField(): FieldClip {
  return {
    label: "New field",
    fieldType: "text",
    required: false,
    onDraft: false,
    draftRequired: false,
    multiple: false,
    options: [],
  }
}

function stickOffset() {
  return window.matchMedia("(min-width: 1024px)").matches ? 0 : 48
}

function SectionMap({
  sections,
  fields,
  activeId,
  onJump,
  onJumpField,
  className,
  horizontal = false,
}: {
  sections: Section[]
  fields: Field[]
  activeId: string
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
    const root = node?.closest("main")
    if (!node || !(root instanceof HTMLElement)) return
    const outline = node
    const scrollRoot = root

    function onScroll() {
      const limit = scrollRoot.getBoundingClientRect().top + 32
      setStuck(outline.getBoundingClientRect().top <= limit + 1)
    }

    onScroll()
    scrollRoot.addEventListener("scroll", onScroll, { passive: true })
    return () => scrollRoot.removeEventListener("scroll", onScroll)
  }, [sections.length])

  function scrollToTop() {
    const root = navRef.current?.closest("main")
    if (!(root instanceof HTMLElement)) return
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
                    "truncate text-left text-sm",
                    horizontal
                      ? "rounded-full px-3 py-1"
                      : "min-w-0 flex-1 rounded-md px-2 py-1.5",
                    active
                      ? "bg-background font-medium text-foreground shadow-sm ring-1 ring-foreground/10"
                      : "text-muted-foreground hover:bg-background/70 hover:text-foreground",
                  )}
                >
                  {label}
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
                          className="block w-full truncate rounded-md px-2 py-1 text-left text-xs text-muted-foreground hover:bg-background/70 hover:text-foreground"
                        >
                          {field.label.trim() || "Untitled field"}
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

function fieldsInSection(fields: Field[], sectionId: string) {
  return fields
    .filter((field) => field.section_id === sectionId)
    .sort((a, b) => a.position - b.position)
}

function moveField(items: Field[], fromId: string, toId: string) {
  const from = items.findIndex((item) => item.id === fromId)
  const to = items.findIndex((item) => item.id === toId)
  if (from < 0 || to < 0 || from === to) return items
  const next = items.slice()
  const [moved] = next.splice(from, 1)
  if (!moved) return items
  next.splice(to, 0, moved)
  return next
}

function SectionFields({
  sectionId,
  fields,
  onSave,
  onDelete,
  onReorder,
  canPaste,
  onChangeType,
  onCopy,
  onCut,
  onPaste,
  onInsert,
}: {
  sectionId: string
  fields: Field[]
  onSave: (id: string, patch: FieldPatch) => void
  onDelete: (id: string) => void
  onReorder: (orderedIds: string[]) => Promise<{ ok: boolean; error?: string }>
  canPaste: boolean
  onChangeType: (id: string, fieldType: FieldType) => void
  onCopy: (id: string) => void
  onCut: (id: string) => void
  onPaste: (id: string, place: "above" | "below") => void
  onInsert: (id: string, place: "above" | "below") => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const dragId = useRef<string | null>(null)
  const pointerY = useRef(0)
  const startOrder = useRef("")
  const startItems = useRef<Field[]>([])
  const frame = useRef(0)
  const [items, setItems] = useState<Field[]>(() => fieldsInSection(fields, sectionId))
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const itemsRef = useRef(items)

  useEffect(() => {
    if (dragId.current) return
    const next = fieldsInSection(fields, sectionId)
    itemsRef.current = next
    setItems(next)
  }, [fields, sectionId])

  useEffect(() => {
    return () => {
      if (frame.current) cancelAnimationFrame(frame.current)
    }
  }, [])

  function stepDrag() {
    frame.current = 0
    const id = dragId.current
    if (!id || !listRef.current) return
    const rows = [...listRef.current.querySelectorAll<HTMLElement>("[data-field-id]")]
    const index = rows.findIndex((row) => row.dataset.fieldId === id)
    if (index < 0) return
    let targetId: string | null = null
    if (index < rows.length - 1) {
      const next = rows[index + 1].getBoundingClientRect()
      if (pointerY.current > next.top + next.height / 2) {
        targetId = rows[index + 1].dataset.fieldId ?? null
      }
    }
    if (!targetId && index > 0) {
      const previous = rows[index - 1].getBoundingClientRect()
      if (pointerY.current < previous.top + previous.height / 2) {
        targetId = rows[index - 1].dataset.fieldId ?? null
      }
    }
    if (!targetId) return
    const next = moveField(itemsRef.current, id, targetId)
    if (next === itemsRef.current) return
    itemsRef.current = next
    setItems(next)
    frame.current = requestAnimationFrame(stepDrag)
  }

  function onGripDown(event: PointerEvent<HTMLButtonElement>, id: string) {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragId.current = id
    pointerY.current = event.clientY
    setDraggingId(id)
    startItems.current = itemsRef.current
    startOrder.current = itemsRef.current.map((field) => field.id).join()
  }

  function onGripMove(event: PointerEvent<HTMLButtonElement>) {
    if (!dragId.current) return
    pointerY.current = event.clientY
    if (frame.current) return
    stepDrag()
  }

  function onGripUp() {
    const id = dragId.current
    dragId.current = null
    setDraggingId(null)
    if (frame.current) {
      cancelAnimationFrame(frame.current)
      frame.current = 0
    }
    if (!id) return
    const orderedIds = itemsRef.current.map((field) => field.id)
    if (orderedIds.join() === startOrder.current) return
    const snapshot = startItems.current
    void onReorder(orderedIds).then((settled) => {
      if (settled.ok || dragId.current) return
      itemsRef.current = snapshot
      setItems(snapshot)
    })
  }

  function moveBy(id: string, direction: -1 | 1) {
    const ids = itemsRef.current.map((field) => field.id)
    const index = ids.indexOf(id)
    const next = index + direction
    if (index < 0 || next < 0 || next >= ids.length) return
    const order = ids.slice()
    const [moved] = order.splice(index, 1)
    if (!moved) return
    order.splice(next, 0, moved)
    const snapshot = itemsRef.current
    itemsRef.current = order.flatMap((fieldId) => {
      const field = snapshot.find((item) => item.id === fieldId)
      return field ? [field] : []
    })
    setItems(itemsRef.current)
    void onReorder(order).then((settled) => {
      if (settled.ok) return
      itemsRef.current = snapshot
      setItems(snapshot)
    })
  }

  return (
    <div ref={listRef} className="space-y-2">
      {items.map((field, index) => (
        <FieldRow
          key={field.id}
          field={field}
          first={index === 0}
          last={index === items.length - 1}
          canPaste={canPaste}
          onSave={(patch) => onSave(field.id, patch)}
          onDelete={() => onDelete(field.id)}
          onMove={(direction) => moveBy(field.id, direction)}
          onChangeType={(fieldType) => onChangeType(field.id, fieldType)}
          onCopy={() => onCopy(field.id)}
          onCut={() => onCut(field.id)}
          onPaste={(place) => onPaste(field.id, place)}
          onInsert={(place) => onInsert(field.id, place)}
          dragging={draggingId === field.id}
          onGripDown={(event) => onGripDown(event, field.id)}
          onGripMove={onGripMove}
          onGripUp={onGripUp}
        />
      ))}
    </div>
  )
}

type FieldPatch = {
  label?: string
  required?: boolean
  onDraft?: boolean
  draftRequired?: boolean
  multiple?: boolean
  options?: string[]
  fieldType?: FieldType
}

function FieldMenu({
  field,
  first,
  last,
  canPaste,
  onMove,
  onChangeType,
  onCopy,
  onCut,
  onDelete,
  onPaste,
  onInsert,
}: {
  field: Field
  first: boolean
  last: boolean
  canPaste: boolean
  onMove: (direction: -1 | 1) => void
  onChangeType: (fieldType: FieldType) => void
  onCopy: () => void
  onCut: () => void
  onDelete: () => void
  onPaste: (place: "above" | "below") => void
  onInsert: (place: "above" | "below") => void
}) {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [typesOpen, setTypesOpen] = useState(false)
  const [point, setPoint] = useState({ top: 0, left: 0 })

  function toggle() {
    const rect = buttonRef.current?.getBoundingClientRect()
    if (rect) setPoint({ top: rect.bottom + 4, left: rect.left })
    setTypesOpen(false)
    setOpen((value) => !value)
  }

  useEffect(() => {
    if (!open) return
    function onPointer(event: MouseEvent) {
      const target = event.target
      if (!(target instanceof Node)) return
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false)
    }
    function onScroll() {
      setOpen(false)
    }
    window.addEventListener("mousedown", onPointer)
    window.addEventListener("keydown", onKey)
    window.addEventListener("scroll", onScroll, true)
    return () => {
      window.removeEventListener("mousedown", onPointer)
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("scroll", onScroll, true)
    }
  }, [open])

  function choose(action: () => void) {
    setOpen(false)
    action()
  }

  const itemClass = "block w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
  const disabledClass = "block w-full rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground/50"

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Actions for ${field.label}`}
        aria-expanded={open}
        onClick={toggle}
        className="absolute top-2 left-2 z-10 rounded-md p-1 text-muted-foreground hover:bg-background hover:text-foreground"
      >
        <Ellipsis className="size-4" />
      </button>
      {open ? (
        <div
          ref={menuRef}
          role="menu"
          style={{ top: point.top, left: point.left }}
          className="fixed z-50 w-44 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
        >
          <button type="button" role="menuitem" disabled={first} className={first ? disabledClass : itemClass} onClick={() => choose(() => onMove(-1))}>
            Move up
          </button>
          <button type="button" role="menuitem" disabled={last} className={last ? disabledClass : itemClass} onClick={() => choose(() => onMove(1))}>
            Move down
          </button>
          <button type="button" role="menuitem" className={itemClass} onClick={() => setTypesOpen((value) => !value)}>
            Change Type
          </button>
          {typesOpen ? (
            <div className="mb-1 ml-2 border-l pl-1">
              {FIELD_TYPES.map((type) => (
                <button
                  key={type.value}
                  type="button"
                  role="menuitem"
                  className={cn(itemClass, type.value === field.field_type && "font-medium text-foreground")}
                  onClick={() => choose(() => onChangeType(type.value))}
                >
                  {type.label}
                </button>
              ))}
            </div>
          ) : null}
          <button type="button" role="menuitem" className={itemClass} onClick={() => choose(onCut)}>
            Cut
          </button>
          <button type="button" role="menuitem" className={itemClass} onClick={() => choose(onCopy)}>
            Copy
          </button>
          <button type="button" role="menuitem" className={itemClass} onClick={() => choose(onDelete)}>
            Delete
          </button>
          {canPaste ? (
            <>
              <button type="button" role="menuitem" className={itemClass} onClick={() => choose(() => onPaste("above"))}>
                Paste above
              </button>
              <button type="button" role="menuitem" className={itemClass} onClick={() => choose(() => onPaste("below"))}>
                Paste below
              </button>
            </>
          ) : null}
          <button type="button" role="menuitem" className={itemClass} onClick={() => choose(() => onInsert("above"))}>
            Insert Above
          </button>
          <button type="button" role="menuitem" className={itemClass} onClick={() => choose(() => onInsert("below"))}>
            Insert Below
          </button>
        </div>
      ) : null}
    </>
  )
}

function FieldRow({
  field,
  first,
  last,
  canPaste,
  dragging,
  onSave,
  onDelete,
  onMove,
  onChangeType,
  onCopy,
  onCut,
  onPaste,
  onInsert,
  onGripDown,
  onGripMove,
  onGripUp,
}: {
  field: Field
  first: boolean
  last: boolean
  canPaste: boolean
  dragging: boolean
  onSave: (patch: FieldPatch) => void
  onDelete: () => void
  onMove: (direction: -1 | 1) => void
  onChangeType: (fieldType: FieldType) => void
  onCopy: () => void
  onCut: () => void
  onPaste: (place: "above" | "below") => void
  onInsert: (place: "above" | "below") => void
  onGripDown: (event: PointerEvent<HTMLButtonElement>) => void
  onGripMove: (event: PointerEvent<HTMLButtonElement>) => void
  onGripUp: (event: PointerEvent<HTMLButtonElement>) => void
}) {
  const options = asOptions(field.options).join("\n")
  return (
    <div
      id={`intake-field-${field.id}`}
      data-field-id={field.id}
      className={`relative flex items-center gap-2 rounded-lg bg-muted/40 p-3 pl-9 ${dragging ? "z-10 ring-1 ring-foreground/20" : ""}`}
    >
      <FieldMenu
        field={field}
        first={first}
        last={last}
        canPaste={canPaste}
        onMove={onMove}
        onChangeType={onChangeType}
        onCopy={onCopy}
        onCut={onCut}
        onDelete={onDelete}
        onPaste={onPaste}
        onInsert={onInsert}
      />
      <button
        type="button"
        aria-label={`Reorder ${field.label}`}
        className="cursor-grab touch-none self-center rounded-md p-1 text-muted-foreground active:cursor-grabbing"
        onPointerDown={onGripDown}
        onPointerMove={onGripMove}
        onPointerUp={onGripUp}
        onPointerCancel={onGripUp}
      >
        <GripVertical className="size-4" />
      </button>
      <div className="grid min-w-0 flex-1 gap-2">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <Input
          key={field.label}
          defaultValue={field.label}
          className="h-10 bg-background sm:flex-1"
          onBlur={(event) => {
            if (event.target.value.trim() && event.target.value.trim() !== field.label) {
              onSave({ label: event.target.value })
            }
          }}
        />
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={field.required}
              onCheckedChange={(checked) => onSave({ required: checked === true })}
            />
            Required
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={field.on_draft}
              onCheckedChange={(checked) =>
                onSave(
                  checked === true
                    ? { onDraft: true }
                    : { onDraft: false, draftRequired: false },
                )
              }
            />
            On Draft
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={field.draft_required}
              onCheckedChange={(checked) =>
                onSave(
                  checked === true
                    ? { onDraft: true, draftRequired: true }
                    : { draftRequired: false },
                )
              }
            />
            Draft Required
          </label>
        </div>
        <Button variant="ghost" size="sm" onClick={onDelete}>
          Remove
        </Button>
      </div>
      {field.field_type === "select" ? (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={field.multiple}
              onCheckedChange={(checked) => onSave({ multiple: checked === true })}
            />
            Allow several answers
          </label>
          <Textarea
            key={options}
            className="min-h-20 bg-background"
            defaultValue={options}
            placeholder="One choice per line"
            onBlur={(event) => {
              const next = event.target.value
                .split("\n")
                .map((item) => item.trim())
                .filter(Boolean)
              onSave({ options: next })
            }}
          />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {FIELD_TYPES.find((type) => type.value === field.field_type)?.label}
        </p>
      )}
      </div>
    </div>
  )
}

function AddField({
  onAdd,
}: {
  onAdd: (input: {
    label: string
    fieldType: FieldType
    required: boolean
    onDraft: boolean
    draftRequired: boolean
    multiple: boolean
    options: string[]
  }) => void
}) {
  const [label, setLabel] = useState("")
  const [fieldType, setFieldType] = useState<FieldType>("text")
  const [required, setRequired] = useState(false)
  const [onDraft, setOnDraft] = useState(false)
  const [draftRequired, setDraftRequired] = useState(false)
  const [multiple, setMultiple] = useState(false)
  const [options, setOptions] = useState("")

  return (
    <form
      className="space-y-2 border-t pt-3"
      onSubmit={(event) => {
        event.preventDefault()
        onAdd({
          label,
          fieldType,
          required,
          onDraft: draftRequired || onDraft,
          draftRequired,
          multiple: fieldType === "select" && multiple,
          options: options
            .split("\n")
            .map((item) => item.trim())
            .filter(Boolean),
        })
        setLabel("")
        setOptions("")
        setRequired(false)
        setOnDraft(false)
        setDraftRequired(false)
        setMultiple(false)
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[1fr_160px_auto]">
      <Input
        value={label}
        onChange={(event) => setLabel(event.target.value)}
        placeholder="New field"
        className="h-10"
      />
      <ChoiceSelect
        value={fieldType}
        onChange={(value) => setFieldType(value as FieldType)}
        placeholder="Type"
        options={FIELD_TYPES.map((type) => ({
          value: type.value,
          label: type.label,
        }))}
      />
      <Button type="submit">Add</Button>
      </div>
      <div className="flex flex-col gap-2">
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={required}
          onCheckedChange={(checked) => setRequired(checked === true)}
        />
        Required
      </label>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={onDraft || draftRequired}
          onCheckedChange={(checked) => {
            const next = checked === true
            setOnDraft(next)
            if (!next) setDraftRequired(false)
          }}
        />
        On Draft
      </label>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={draftRequired}
          onCheckedChange={(checked) => {
            const next = checked === true
            setDraftRequired(next)
            if (next) setOnDraft(true)
          }}
        />
        Draft Required
      </label>
      </div>
      {fieldType === "select" ? (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={multiple}
              onCheckedChange={(checked) => setMultiple(checked === true)}
            />
            Allow several answers
          </label>
          <Textarea
            value={options}
            onChange={(event) => setOptions(event.target.value)}
            placeholder="One choice per line"
          />
        </div>
      ) : null}
    </form>
  )
}

function DocumentsTab({
  verticalId,
  documentTypes,
}: {
  verticalId: string
  documentTypes: DocumentType[]
}) {
  const router = useRouter()
  const [label, setLabel] = useState("")
  const ordered = [...documentTypes].sort((a, b) => a.position - b.position)

  async function run(result: Promise<{ ok: boolean; error?: string }>) {
    const settled = await result
    if (!settled.ok) toast.error(settled.error)
    else router.refresh()
  }

  return (
    <div className="space-y-3">
      {ordered.map((type) => (
        <div
          key={type.id}
          className="flex flex-col gap-2 rounded-xl border bg-background p-3 sm:flex-row sm:items-center"
        >
          <Input
            defaultValue={type.label}
            className="h-10"
            onBlur={(event) => {
              if (event.target.value.trim() !== type.label) {
                void run(
                  updateDocumentType(type.id, verticalId, {
                    label: event.target.value,
                  }),
                )
              }
            }}
          />
          <label className="flex items-center gap-2 text-sm whitespace-nowrap">
            <Checkbox
              checked={type.required}
              onCheckedChange={(checked) =>
                void run(
                  updateDocumentType(type.id, verticalId, {
                    required: checked === true,
                  }),
                )
              }
            />
            Requested
          </label>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => run(deleteDocumentType(type.id, verticalId))}
          >
            Remove
          </Button>
        </div>
      ))}
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault()
          void run(addDocumentType(verticalId, label)).then(() => setLabel(""))
        }}
      >
        <Input
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="New document type"
          className="h-10"
        />
        <Button type="submit">Add document</Button>
      </form>
      <Label className="text-xs text-muted-foreground">
        Requested documents are highlighted on the account.
      </Label>
    </div>
  )
}

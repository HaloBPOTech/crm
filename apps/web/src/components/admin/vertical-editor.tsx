"use client"

import { useEffect, useRef, useState, type PointerEvent } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ChevronDown, ChevronUp, Ellipsis, GripVertical } from "lucide-react"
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
  updateTeamModel,
  updateVerticalBrand,
} from "@/app/actions/admin"
import { IntakeCards, IntakeViewToggle, type IntakeView } from "@/components/accounts/intake-cards"
import { ColorsManager } from "@/components/admin/colors-manager"
import { FormPreview } from "@/components/admin/form-preview"
import { InfoNote } from "@/components/info-note"
import { ListsManager } from "@/components/admin/lists-manager"
import type { NamedColor } from "@/components/colors/color-field"
import { ChoiceSelect } from "@/components/choice-select"
import { scrollToNode, SectionOutline, stickOffset } from "@/components/section-outline"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { AccountGroupEditor, type AccountRelationship } from "@/components/admin/account-group-editor"
import { ApiAccessEditor, type ApiKeyRow, type ApiPerson } from "@/components/admin/api-access-editor"
import { SyncProfilesEditor } from "@/components/admin/sync-profiles-editor"
import { RoutesEditor } from "@/components/admin/routes-editor"
import { SigningTemplatesTab } from "@/components/admin/signing-templates-tab"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { RouteView } from "@/lib/routes/model"
import type { TeamModel } from "@/lib/team-model"
import type { SigningTemplateDocument } from "@/lib/signing/mapping"
import { FIELD_TYPES, asOptions } from "@/lib/crm"
import type { FieldType, Json } from "@/lib/database.types"
import type { MediaKind } from "@/lib/media"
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
  min_count: number
  max_count: number | null
  media_kind: string
}

function BrandForm({ verticalId, brandName }: { verticalId: string; brandName: string }) {
  const router = useRouter()
  const [name, setName] = useState(brandName)
  const [pending, setPending] = useState(false)

  return (
    <form
      className="rounded-xl border bg-card px-5 py-4"
      onSubmit={(event) => {
        event.preventDefault()
        setPending(true)
        void updateVerticalBrand(verticalId, name).then((result) => {
          setPending(false)
          if (!result.ok) {
            toast.error(result.error)
            return
          }
          toast.success("Brand saved")
          router.refresh()
        })
      }}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-1.5">
            <Label htmlFor="brand-name">Brand</Label>
            <InfoNote>
              Sales people and clients see this instead of yourCRM. Leave it blank to keep yourCRM.
            </InfoNote>
          </div>
          <Input
            id="brand-name"
            value={name}
            maxLength={80}
            placeholder="yourCRM"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Save"}
        </Button>
      </div>
    </form>
  )
}

function TeamModelForm({ model }: { model: TeamModel }) {
  const router = useRouter()
  const [value, setValue] = useState<TeamModel>(model)
  const [pending, setPending] = useState(false)

  return (
    <form
      className="rounded-xl border bg-card px-5 py-4"
      onSubmit={(event) => {
        event.preventDefault()
        setPending(true)
        void updateTeamModel(value).then((result) => {
          setPending(false)
          if (!result.ok) {
            toast.error(result.error)
            return
          }
          toast.success("Team model saved")
          router.refresh()
        })
      }}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-1.5">
            <Label>Team model</Label>
            <InfoNote>
              This applies to the whole company. Tiers keep the current reporting rules. Teams let a team lead add people directly under them.
            </InfoNote>
          </div>
          <ChoiceSelect
            value={value}
            onChange={(next) => setValue(next === "teams" ? "teams" : "tiers")}
            placeholder="Team model"
            options={[
              { value: "tiers", label: "Tiers" },
              { value: "teams", label: "Teams" },
            ]}
          />
        </div>
        <Button type="submit" disabled={pending || value === model}>
          {pending ? "Saving" : "Save"}
        </Button>
      </div>
    </form>
  )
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
  signingFields,
  lawFirms,
  relationships,
  signingConnections,
  signingTemplates,
  apiPeople,
  apiKeys,
  syncProfiles,
  routes,
  teamModel,
  back,
}: {
  vertical: { id: string; name: string; brandName: string; relationshipLabel: string }
  statuses: Status[]
  sections: Section[]
  fields: Field[]
  documentTypes: DocumentType[]
  colors: NamedColor[]
  lists: { id: string; name: string }[]
  listValues: { id: string; listId: string; value: string }[]
  signingFields: { id: string; name: string }[]
  lawFirms: { id: string; name: string }[]
  relationships: AccountRelationship[]
  apiPeople: ApiPerson[]
  apiKeys: ApiKeyRow[]
  syncProfiles: {
    id: string
    name: string
    enabled: boolean
    method: "GET" | "POST" | "PUT" | "PATCH"
    urlTemplate: string
    contentType: "none" | "json" | "form"
    timeoutMs: number
    headers: { key: string; value: string }[]
    query: { key: string; value: string }[]
    bodyTemplate: string
    authType: "none" | "bearer" | "basic" | "api-key-header" | "api-key-query"
    authKeyName: string
    authUsername: string
    hasSecret: boolean
    extractors: { key: string; selector: string; fallback: string }[]
    mappings: {
      sourceKey: string
      fieldKey: string
      overwrite: "only_empty" | "always"
      transform: "direct" | "trim" | "upper" | "lower"
    }[]
  }[]
  signingConnections: { id: string; name: string; enabled: boolean; provider: string }[]
  signingTemplates: {
    id: string
    name: string
    connectionId: string
    lawFirmId: string
    enabled: boolean
    documents: SigningTemplateDocument[]
  }[]
  routes: RouteView[]
  teamModel: TeamModel
  back?: { href: string; label: string }
}) {
  return (
    <div className="space-y-6">
      {back ? (
        <Link href={back.href} className="text-sm text-muted-foreground hover:text-foreground">
          {back.label}
        </Link>
      ) : null}
      <BrandForm verticalId={vertical.id} brandName={vertical.brandName} />
      <TeamModelForm model={teamModel} />
      <Tabs defaultValue="statuses">
        <TabsList className="h-auto! max-w-full flex-wrap justify-start">
          <TabsTrigger value="statuses">Statuses</TabsTrigger>
          <TabsTrigger value="intake">Intake</TabsTrigger>
          <TabsTrigger value="documents">Documents & media</TabsTrigger>
          <TabsTrigger value="signing">Signing</TabsTrigger>
          <TabsTrigger value="routes">Routes</TabsTrigger>
          <TabsTrigger value="colors">Colors</TabsTrigger>
          <TabsTrigger value="lists">Lists</TabsTrigger>
          <TabsTrigger value="account-group">Account group</TabsTrigger>
          <TabsTrigger value="api">API</TabsTrigger>
          <TabsTrigger value="sync">Sync</TabsTrigger>
        </TabsList>
        <TabsContent value="statuses" className="pt-4">
          <StatusesTab verticalId={vertical.id} statuses={statuses} />
        </TabsContent>
        <TabsContent value="intake" className="pt-4">
          <IntakeTab
            verticalId={vertical.id}
            verticalName={vertical.name}
            sections={sections}
            fields={fields}
            statuses={statuses}
          />
        </TabsContent>
        <TabsContent value="documents" className="pt-4">
          <DocumentsTab verticalId={vertical.id} documentTypes={documentTypes} />
        </TabsContent>
        <TabsContent value="signing" className="pt-4">
          <SigningTemplatesTab
            key={signingTemplates.map((template) => template.id).join(",")}
            verticalId={vertical.id}
            connections={signingConnections}
            templates={signingTemplates}
            lawFirms={lawFirms}
            allowedFields={signingFields}
            fields={fields.map((field) => ({ key: field.key, label: field.label }))}
          />
        </TabsContent>
        <TabsContent value="routes" className="pt-4">
          <RoutesEditor
            verticalId={vertical.id}
            routes={routes}
            templates={signingTemplates.map((template) => ({
              id: template.id,
              name: template.name,
              enabled: template.enabled,
            }))}
          />
        </TabsContent>
        <TabsContent value="colors" className="pt-4">
          <ColorsManager verticalId={vertical.id} colors={colors} />
        </TabsContent>
        <TabsContent value="lists" className="pt-4">
          <ListsManager verticalId={vertical.id} lists={lists} values={listValues} />
        </TabsContent>
        <TabsContent value="account-group" className="pt-4">
          <AccountGroupEditor
            verticalId={vertical.id}
            relationshipLabel={vertical.relationshipLabel}
            relationships={relationships}
          />
        </TabsContent>
        <TabsContent value="api" className="pt-4">
          <ApiAccessEditor verticalId={vertical.id} people={apiPeople} keys={apiKeys} />
        </TabsContent>
        <TabsContent value="sync" className="pt-4">
          <SyncProfilesEditor
            verticalId={vertical.id}
            profiles={syncProfiles}
            fields={fields
              .filter((field) => field.field_type !== "address" && !field.multiple)
              .map((field) => ({ key: field.key, label: field.label }))}
          />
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
      <div className="overflow-hidden rounded-xl border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  Status
                  <InfoNote>Keep this short. These are account statuses, not dialer dispositions.</InfoNote>
                </span>
              </TableHead>
              <TableHead className="w-24">Closed</TableHead>
              <TableHead className="w-28" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {ordered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={3} className="text-muted-foreground">
                  No statuses yet.
                </TableCell>
              </TableRow>
            ) : (
              ordered.map((status, index) => (
                <TableRow key={status.id}>
                  <TableCell className="whitespace-normal">
                    <Input
                      defaultValue={status.label}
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
                  </TableCell>
                  <TableCell>
                    <label className="flex items-center gap-2 text-sm">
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
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Move ${status.label} up`}
                        disabled={index === 0}
                        onClick={() => move(index, -1)}
                      >
                        <ChevronUp />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Move ${status.label} down`}
                        disabled={index === ordered.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        <ChevronDown />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => run(deleteStatus(status.id, verticalId))}
                      >
                        Remove
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <form
        className="flex flex-col gap-2 sm:max-w-md sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault()
          void run(addStatus(verticalId, label)).then(() => setLabel(""))
        }}
      >
        <Input
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="New status"
        />
        <Button type="submit">Add status</Button>
      </form>
    </div>
  )
}

function IntakeTab({
  verticalId,
  verticalName,
  sections,
  fields,
  statuses,
}: {
  verticalId: string
  verticalName: string
  sections: Section[]
  fields: Field[]
  statuses: Status[]
}) {
  const router = useRouter()
  const rootRef = useRef<HTMLDivElement>(null)
  const undoStack = useRef<Array<() => Promise<{ ok: boolean; error?: string }>>>([])
  const undoing = useRef(false)
  const undoLast = useRef<() => Promise<void>>(async () => {})
  const [title, setTitle] = useState("")
  const [clip, setClip] = useState<FieldClip | null>(null)
  const [activeId, setActiveId] = useState(sections[0]?.id ?? "")
  const [intakeView, setIntakeView] = useState<IntakeView>("list")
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
    if (intakeView !== "list") return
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
  }, [intakeView, sectionKey])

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
    if (intakeView === "cards") return
    scrollToNode(`intake-section-${id}`, false)
  }

  function jumpToField(sectionId: string, fieldId: string) {
    setActiveId(sectionId)
    if (intakeView === "cards") {
      let tries = 0
      function attempt() {
        const node = document.getElementById(`intake-field-${fieldId}`)
        const scroller = node?.closest("[data-card-body]")
        if (node && scroller instanceof HTMLElement) {
          const top =
            node.getBoundingClientRect().top -
            scroller.getBoundingClientRect().top +
            scroller.scrollTop -
            12
          scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" })
          return
        }
        if (tries++ > 40) return
        requestAnimationFrame(attempt)
      }
      requestAnimationFrame(attempt)
      return
    }
    scrollToNode(`intake-field-${fieldId}`, true)
  }

  function sectionHeader(section: Section) {
    return (
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          key={section.title}
          defaultValue={section.title}
          className="bg-background font-medium"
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
          size="sm"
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
    )
  }

  function sectionBody(section: Section) {
    return (
      <div className="space-y-2 p-3">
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
    )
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
        <div className="flex items-center justify-between gap-3">
          <IntakeViewToggle value={intakeView} onChange={setIntakeView} className="lg:hidden" />
          <FormPreview
            verticalName={verticalName}
            sections={sections}
            fields={fields}
            statuses={statuses}
          />
        </div>
        <SectionOutline
          sections={ordered}
          fields={fields}
          activeId={activeId}
          onJump={jumpTo}
          onJumpField={jumpToField}
          className="sticky top-0 z-30 border-b bg-background py-2 lg:hidden"
          horizontal
        />
        {intakeView === "cards" ? (
          <IntakeCards
            sections={ordered.map((section) => ({ id: section.id, title: section.title }))}
            activeId={activeId}
            onSelect={setActiveId}
            renderHeader={(slide) => {
              const section = ordered.find((item) => item.id === slide.id)
              return section ? sectionHeader(section) : slide.title
            }}
            renderSlide={(sectionId) => {
              const section = ordered.find((item) => item.id === sectionId)
              return section ? sectionBody(section) : null
            }}
          />
        ) : (
          ordered.map((section) => (
            <section
              key={section.id}
              id={`intake-section-${section.id}`}
              className="overflow-clip rounded-xl border bg-background"
            >
              <div
                data-section-header
                className="sticky top-12 z-20 border-b bg-background px-3 py-2 lg:top-0"
              >
                {sectionHeader(section)}
              </div>
              {sectionBody(section)}
            </section>
          ))
        )}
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
          />
          <Button type="submit">Add section</Button>
        </form>
      </div>
      <div className="sticky top-8 z-30 hidden lg:block">
        <IntakeViewToggle value={intakeView} onChange={setIntakeView} className="mb-3" />
        <SectionOutline
          sections={ordered}
          fields={fields}
          activeId={activeId}
          onJump={jumpTo}
          onJumpField={jumpToField}
          className="max-h-[calc(100svh-6rem)] overflow-y-auto"
        />
      </div>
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
      className={`relative flex items-center gap-2 rounded-lg bg-muted/40 py-1.5 pr-2 pl-8 ${dragging ? "z-10 ring-1 ring-foreground/20" : ""}`}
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
      <div className="grid min-w-0 flex-1 gap-1.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Input
          key={field.label}
          defaultValue={field.label}
          className="min-w-40 flex-1 bg-background"
          onBlur={(event) => {
            if (event.target.value.trim() && event.target.value.trim() !== field.label) {
              onSave({ label: event.target.value })
            }
          }}
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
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
            className="max-h-40 min-h-20 overflow-y-auto bg-background"
            style={{ fieldSizing: "fixed" }}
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
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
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
            className="max-h-40 overflow-y-auto"
            style={{ fieldSizing: "fixed" }}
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
      <div className="overflow-hidden rounded-xl border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  Document
                  <InfoNote>
                    At least 0 means any number, unless Required is on. Leave At most empty for no maximum. Photos and videos limit what can be assigned from the account gallery.
                  </InfoNote>
                </span>
              </TableHead>
              <TableHead className="w-20">Required</TableHead>
              <TableHead className="w-20">At least</TableHead>
              <TableHead className="w-20">At most</TableHead>
              <TableHead className="w-28">Accepts</TableHead>
              <TableHead className="w-20" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {ordered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground">
                  No documents yet.
                </TableCell>
              </TableRow>
            ) : (
              ordered.map((type) => {
                const kind: MediaKind =
                  type.media_kind === "photo" || type.media_kind === "video"
                    ? type.media_kind
                    : "any"
                return (
                  <TableRow key={type.id}>
                    <TableCell className="whitespace-normal">
                      <Input
                        key={`${type.id}-label-${type.label}`}
                        defaultValue={type.label}
                        className="w-[19ch] max-w-none px-2"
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
                    </TableCell>
                    <TableCell>
                      <Checkbox
                        checked={type.required}
                        aria-label={`Required for ${type.label}`}
                        onCheckedChange={(checked) =>
                          void run(
                            updateDocumentType(type.id, verticalId, {
                              required: checked === true,
                            }),
                          )
                        }
                      />
                    </TableCell>
                    <TableCell>
                      <Input
                        key={`${type.id}-min-${type.min_count}`}
                        type="number"
                        min={0}
                        defaultValue={type.min_count}
                        className="w-14 px-1.5"
                        onBlur={(event) => {
                          const next = Number(event.target.value)
                          if (!Number.isInteger(next) || next === type.min_count) return
                          void run(
                            updateDocumentType(type.id, verticalId, { min_count: next }),
                          )
                        }}
                      />
                    </TableCell>
                    <TableCell>
                      <Input
                        key={`${type.id}-max-${type.max_count ?? "none"}`}
                        type="number"
                        min={1}
                        defaultValue={type.max_count ?? ""}
                        placeholder="—"
                        className="w-14 px-1.5"
                        onBlur={(event) => {
                          const raw = event.target.value.trim()
                          const next = raw === "" ? null : Number(raw)
                          if (next === type.max_count) return
                          void run(
                            updateDocumentType(type.id, verticalId, { max_count: next }),
                          )
                        }}
                      />
                    </TableCell>
                    <TableCell>
                      <select
                        value={kind}
                        className="h-8 w-full min-w-24 rounded-lg border bg-background px-2 text-sm"
                        onChange={(event) => {
                          const next = event.target.value
                          if (next !== "any" && next !== "photo" && next !== "video") return
                          void run(
                            updateDocumentType(type.id, verticalId, { media_kind: next }),
                          )
                        }}
                      >
                        <option value="any">Anything</option>
                        <option value="photo">Photos</option>
                        <option value="video">Videos</option>
                      </select>
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => run(deleteDocumentType(type.id, verticalId))}
                      >
                        Remove
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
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
          placeholder="New defined document"
        />
        <Button type="submit">Add document</Button>
      </form>
    </div>
  )
}

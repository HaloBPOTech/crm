"use client"

import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { useRouter } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { toast } from "sonner"
import {
  deleteSigningTemplate,
  listSigningTemplateFields,
  listSigningTemplates,
  saveSigningTemplate,
} from "@/app/actions/signing"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { LawFirmsEditor } from "@/components/admin/law-firms-editor"
import { SigningFieldsEditor } from "@/components/admin/signing-fields-editor"
import {
  disallowedSigningFields,
  mappingSourceText,
  mappingsFromPrefillFields,
  mismatchedRoleName,
  type AccountFieldKey,
  type FieldMapping,
  type SigningTemplateDocument,
} from "@/lib/signing/mapping"

type Template = {
  id: string
  name: string
  connectionId: string
  lawFirmId: string
  enabled: boolean
  documents: SigningTemplateDocument[]
}

type IntakeField = { key: string; label: string }

type SignNowTemplate = { id: string; name: string; folderName: string }
type SignNowLibrary = { templates: SignNowTemplate[]; folders: string[] }

const ACCOUNT_FIELDS: { key: AccountFieldKey; label: string }[] = [
  { key: "name", label: "Account name" },
  { key: "phone", label: "Account phone" },
  { key: "email", label: "Account email" },
  { key: "state", label: "Account state" },
]

function blankDocument(): SigningTemplateDocument {
  return { externalTemplateId: "", roleName: "Recipient 1", mappings: [] }
}

type TokenOption = { group: "Intake" | "Account"; key: string; label: string }

type TokenMenu =
  | { mode: "complete"; start: number; query: string }
  | { mode: "browse"; start: number; end: number }

function tokenOptions(fields: IntakeField[], query: string): TokenOption[] {
  const needle = query.trim().toLowerCase()
  const matches = (label: string, key: string) =>
    !needle || label.toLowerCase().includes(needle) || key.toLowerCase().includes(needle)
  return [
    ...fields
      .filter((field) => matches(field.label, field.key))
      .map((field) => ({ group: "Intake" as const, key: field.key, label: field.label })),
    ...ACCOUNT_FIELDS.filter((field) => matches(field.label, field.key)).map((field) => ({
      group: "Account" as const,
      key: field.key,
      label: field.label,
    })),
  ]
}

function openToken(value: string, cursor: number) {
  const match = /\{([A-Za-z0-9_]*)$/.exec(value.slice(0, cursor))
  if (!match) return null
  const next = value[cursor]
  if (next && /[A-Za-z0-9_}]/.test(next)) return null
  return { start: cursor - match[0].length, query: match[1] ?? "" }
}

function insertToken(value: string, start: number, end: number, key: string) {
  const before = value.slice(0, start)
  const pad = before.length > 0 && !/\s$/.test(before) ? " " : ""
  const chunk = `${pad}{${key}}`
  return {
    value: `${before}${chunk}${value.slice(end)}`,
    cursor: before.length + chunk.length,
  }
}

export function SigningTemplatesTab({
  verticalId,
  connections,
  templates,
  lawFirms,
  allowedFields,
  fields,
}: {
  verticalId: string
  connections: { id: string; name: string; enabled: boolean; provider: string }[]
  templates: Template[]
  lawFirms: { id: string; name: string }[]
  allowedFields: { id: string; name: string }[]
  fields: IntakeField[]
}) {
  const router = useRouter()
  const [drafts, setDrafts] = useState(templates)
  const [firms, setFirms] = useState(lawFirms)
  const [allowed, setAllowed] = useState(allowedFields)
  const allowedNames = allowed.map((field) => field.name)
  const [editingId, setEditingId] = useState<string | null>(null)
  const editSnapshot = useRef<Template | null>(null)
  const [library, setLibrary] = useState<Record<string, SignNowLibrary>>({})
  const [loadingId, setLoadingId] = useState<string | null>(null)
  const [loadingFields, setLoadingFields] = useState<string | null>(null)
  const [expectedRoles, setExpectedRoles] = useState<Record<string, string[]>>({})
  const fieldRequest = useRef(0)
  const connectionKey = [...new Set(drafts.map((template) => template.connectionId).filter(Boolean))]
    .sort()
    .join("|")
  const startedLibraries = useRef(new Set<string>())
  const libraryLoads = useRef(new Set<string>())
  const loadLibraryRef = useRef<(connectionId: string, refresh?: boolean) => Promise<void>>(
    async () => {},
  )

  useEffect(() => {
    if (!connectionKey) return
    for (const connectionId of connectionKey.split("|")) {
      if (startedLibraries.current.has(connectionId)) continue
      startedLibraries.current.add(connectionId)
      void loadLibraryRef.current(connectionId)
    }
  }, [connectionKey])

  async function loadLibrary(connectionId: string, refresh = false) {
    if (libraryLoads.current.has(connectionId)) return
    libraryLoads.current.add(connectionId)
    setLoadingId(connectionId)
    try {
      const result = await listSigningTemplates(connectionId, refresh)
      if (!result.ok) {
        toast.error(result.error)
        setLibrary((current) => ({
          ...current,
          [connectionId]: current[connectionId] ?? { templates: [], folders: [] },
        }))
        return
      }
      setLibrary((current) => ({ ...current, [connectionId]: result.data }))
    } finally {
      libraryLoads.current.delete(connectionId)
      setLoadingId((current) => (current === connectionId ? null : current))
    }
  }
  loadLibraryRef.current = loadLibrary

  function updateDraft(id: string, next: Template) {
    setDrafts((current) => current.map((template) => (template.id === id ? next : template)))
  }

  function selectTemplate(templateId: string, index: number, externalTemplateId: string, pickedName: string | null) {
    setDrafts((current) =>
      current.map((template) => {
        if (template.id !== templateId) return template
        return {
          ...template,
          name: pickedName && !template.name.trim() ? pickedName : template.name,
          documents: template.documents.map((document, documentIndex) =>
            documentIndex === index
              ? {
                  ...document,
                  externalTemplateId,
                  mappings: document.externalTemplateId === externalTemplateId ? document.mappings : [],
                }
              : document,
          ),
        }
      }),
    )
    if (externalTemplateId) void loadFields(templateId, index, externalTemplateId)
  }

  async function loadFields(templateId: string, index: number, externalTemplateId: string) {
    const template = drafts.find((item) => item.id === templateId)
    if (!template?.connectionId) return
    const request = ++fieldRequest.current
    const key = `${templateId}:${index}`
    setLoadingFields(key)
    const result = await listSigningTemplateFields(template.connectionId, externalTemplateId)
    if (request !== fieldRequest.current) return
    setLoadingFields(null)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setExpectedRoles((current) => ({
      ...current,
      [`${templateId}:${index}`]: result.data.roleNames,
    }))
    setDrafts((current) =>
      current.map((item) => {
        if (item.id !== templateId) return item
        return {
          ...item,
          documents: item.documents.map((document, documentIndex) => {
            if (documentIndex !== index || document.externalTemplateId !== externalTemplateId) return document
            return {
              ...document,
              roleName: result.data.roleName || document.roleName,
              mappings: mappingsFromPrefillFields(result.data.fields, document.mappings),
            }
          }),
        }
      }),
    )
    if (result.data.fields.length === 0) toast("This template has no text fields to prefill.")
    const unknown = disallowedSigningFields(
      result.data.fields.map((field) => field.name),
      allowedNames,
    )
    if (unknown.length > 0) {
      toast.error(
        unknown.length === 1
          ? `${unknown[0]} is not an allowed signing field on this vertical.`
          : `${unknown.length} fields are not allowed signing fields on this vertical.`,
      )
    }
  }

  async function save(template: Template) {
    for (const [index, document] of template.documents.entries()) {
      const expected = expectedRoles[`${template.id}:${index}`]
      const mismatch = expected ? mismatchedRoleName(document.roleName, expected) : null
      if (mismatch) {
        toast.error(mismatch)
        return
      }
    }
    const result = await saveSigningTemplate({
      id: template.id.startsWith("new-") ? undefined : template.id,
      verticalId,
      connectionId: template.connectionId,
      lawFirmId: template.lawFirmId,
      name: template.name,
      documents: template.documents,
      enabled: template.enabled,
    })
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    toast.success("Signing template saved")
    editSnapshot.current = null
    setEditingId(null)
    router.refresh()
  }

  async function remove(id: string) {
    if (id.startsWith("new-")) {
      setDrafts((current) => current.filter((template) => template.id !== id))
      setEditingId(null)
      return
    }
    const result = await deleteSigningTemplate(id)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setEditingId(null)
    router.refresh()
  }

  function openEditor(id: string) {
    const template = drafts.find((item) => item.id === id)
    editSnapshot.current = template ? structuredClone(template) : null
    setEditingId(id)
  }

  function closeEditor() {
    if (editingId?.startsWith("new-")) {
      setDrafts((current) => current.filter((template) => template.id !== editingId))
    } else if (editSnapshot.current) {
      const saved = editSnapshot.current
      setDrafts((current) => current.map((template) => (template.id === saved.id ? saved : template)))
    }
    editSnapshot.current = null
    setEditingId(null)
  }

  function startCreate() {
    const id = `new-${Date.now()}`
    setDrafts((current) => [
      ...current,
      {
        id,
        name: "",
        connectionId: connections[0]?.id ?? "",
        lawFirmId: "",
        enabled: true,
        documents: [blankDocument()],
      },
    ])
    editSnapshot.current = null
    setEditingId(id)
  }

  const editing = drafts.find((template) => template.id === editingId) ?? null

  return (
    <Tabs defaultValue="fields">
      <TabsList variant="line">
        <TabsTrigger value="fields">Signing fields</TabsTrigger>
        <TabsTrigger value="templates">Templates</TabsTrigger>
        <TabsTrigger value="firms">Law firms</TabsTrigger>
      </TabsList>
      <TabsContent value="fields" className="pt-4">
        <SigningFieldsEditor verticalId={verticalId} fields={allowed} onChange={setAllowed} />
      </TabsContent>
      <TabsContent value="firms" className="pt-4">
        <LawFirmsEditor
          verticalId={verticalId}
          firms={firms}
          templates={drafts
            .filter((template) => !template.id.startsWith("new-"))
            .map((template) => ({
              id: template.id,
              name: template.name,
              lawFirmId: template.lawFirmId,
            }))}
          onChange={(next) => {
            const ids = new Set(next.map((firm) => firm.id))
            setFirms(next)
            setDrafts((current) =>
              current.map((template) =>
                !template.lawFirmId || ids.has(template.lawFirmId)
                  ? template
                  : { ...template, lawFirmId: "" },
              ),
            )
          }}
        />
      </TabsContent>
      <TabsContent value="templates" className="space-y-4 pt-4">
        {connections.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Save a signing connection under Admin, Integrations, before adding templates.
          </p>
        ) : editing ? (
          <TemplateCard
            key={editing.id}
            template={editing}
            connections={connections}
            firms={firms}
            takenExternalIds={drafts
              .filter((item) => item.id !== editing.id)
              .flatMap((item) => item.documents.map((document) => document.externalTemplateId))
              .filter(Boolean)}
            fields={fields}
            expectedRoleNames={editing.documents.map(
              (_, index) => expectedRoles[`${editing.id}:${index}`] ?? [],
            )}
            signNowTemplates={library[editing.connectionId]?.templates ?? null}
            signNowFolders={library[editing.connectionId]?.folders ?? []}
            allowedNames={allowedNames}
            loadingTemplates={loadingId === editing.connectionId}
            loadingFields={loadingFields}
            onReloadTemplates={() => void loadLibrary(editing.connectionId, true)}
            onSelectTemplate={(index, externalTemplateId, pickedName) =>
              selectTemplate(editing.id, index, externalTemplateId, pickedName)
            }
            onReloadFields={(index, externalTemplateId) =>
              void loadFields(editing.id, index, externalTemplateId)
            }
            onChange={(next) => updateDraft(editing.id, next)}
            onSave={() => void save(editing)}
            onDelete={() => void remove(editing.id)}
            onBack={closeEditor}
          />
        ) : (
          <TemplateTable
            templates={drafts}
            connections={connections}
            firms={firms}
            library={library}
            onEdit={openEditor}
            onCreate={startCreate}
          />
        )}
      </TabsContent>
    </Tabs>
  )
}

function providerLabel(provider: string) {
  return provider === "docusign" ? "DocuSign" : "SignNow"
}

function connectionLabel(connection: { name: string; provider: string; enabled: boolean }) {
  const provider = providerLabel(connection.provider)
  const name = connection.name.trim()
  const base = !name || name.toLowerCase() === provider.toLowerCase() ? provider : `${name} · ${provider}`
  return connection.enabled ? base : `${base} (disabled)`
}

function TemplateTable({
  templates,
  connections,
  firms,
  library,
  onEdit,
  onCreate,
}: {
  templates: Template[]
  connections: { id: string; name: string; enabled: boolean; provider: string }[]
  firms: { id: string; name: string }[]
  library: Record<string, SignNowLibrary>
  onEdit: (id: string) => void
  onCreate: () => void
}) {
  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Template</TableHead>
              <TableHead>Connection</TableHead>
              <TableHead>Firm</TableHead>
              <TableHead>Provider template</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Fields</TableHead>
              <TableHead>Enabled</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {templates.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-muted-foreground">
                  No templates yet.
                </TableCell>
              </TableRow>
            ) : (
              templates.map((template) => {
                const connection = connections.find((item) => item.id === template.connectionId)
                const firm = firms.find((item) => item.id === template.lawFirmId)
                const catalog = library[template.connectionId]?.templates ?? []
                const providerTemplates = template.documents.map((document) => {
                  if (!document.externalTemplateId) return "None"
                  return catalog.find((item) => item.id === document.externalTemplateId)?.name ?? "Saved template"
                })
                const fieldCount = template.documents.reduce((sum, document) => sum + document.mappings.length, 0)
                return (
                  <TableRow key={template.id}>
                    <TableCell className="whitespace-normal">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{template.name || "Untitled"}</span>
                        <Button type="button" variant="ghost" size="sm" onClick={() => onEdit(template.id)}>
                          Edit
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell>{connection?.name || "None"}</TableCell>
                    <TableCell>{firm?.name || "None"}</TableCell>
                    <TableCell>{providerTemplates.join(", ")}</TableCell>
                    <TableCell>{template.documents.map((document) => document.roleName || "None").join(", ")}</TableCell>
                    <TableCell>{fieldCount}</TableCell>
                    <TableCell>{template.enabled ? "Yes" : "No"}</TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
      <Button type="button" variant="outline" onClick={onCreate}>
        Add template
      </Button>
    </div>
  )
}

function TemplateCard({
  template,
  connections,
  firms,
  takenExternalIds,
  fields,
  expectedRoleNames,
  signNowTemplates,
  signNowFolders,
  allowedNames,
  loadingTemplates,
  loadingFields,
  onReloadTemplates,
  onSelectTemplate,
  onReloadFields,
  onChange,
  onSave,
  onDelete,
  onBack,
}: {
  template: Template
  connections: { id: string; name: string; enabled: boolean; provider: string }[]
  firms: { id: string; name: string }[]
  takenExternalIds: string[]
  fields: IntakeField[]
  expectedRoleNames: string[][]
  signNowTemplates: SignNowTemplate[] | null
  signNowFolders: string[]
  allowedNames: string[]
  loadingTemplates: boolean
  loadingFields: string | null
  onReloadTemplates: () => void
  onSelectTemplate: (index: number, externalTemplateId: string, pickedName: string | null) => void
  onReloadFields: (index: number, externalTemplateId: string) => void
  onChange: (template: Template) => void
  onSave: () => void
  onDelete: () => void
  onBack: () => void
}) {
  function updateDocument(index: number, document: SigningTemplateDocument) {
    onChange({
      ...template,
      documents: template.documents.map((item, itemIndex) =>
        itemIndex === index ? document : item,
      ),
    })
  }

  const selectClass = "h-8 w-full rounded-lg border bg-background px-2 text-sm"
  const provider = connections.find((connection) => connection.id === template.connectionId)?.provider

  return (
    <div className="space-y-6">
      <button
        type="button"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        onClick={onBack}
      >
        <ArrowLeft className="size-3" />
        Templates
      </button>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-xl font-semibold">{template.name.trim() || "New template"}</h2>
        <div className="flex gap-2">
          <Button type="button" size="sm" onClick={onSave}>
            Save
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onDelete}>
            Delete
          </Button>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="text-muted-foreground">Name</span>
          <Input
            value={template.name}
            placeholder="Template name"
            onChange={(event) => onChange({ ...template, name: event.target.value })}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="text-muted-foreground">Connection</span>
          <select
            value={template.connectionId}
            className={selectClass}
            onChange={(event) => onChange({ ...template, connectionId: event.target.value })}
          >
            {connections.map((connection) => (
              <option key={connection.id} value={connection.id}>
                {connectionLabel(connection)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="text-muted-foreground">Law firm</span>
          <select
            value={template.lawFirmId}
            className={selectClass}
            onChange={(event) => onChange({ ...template, lawFirmId: event.target.value })}
          >
            <option value="">Choose a firm</option>
            {firms.map((firm) => (
              <option key={firm.id} value={firm.id}>
                {firm.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input
            type="checkbox"
            checked={template.enabled}
            onChange={(event) => onChange({ ...template, enabled: event.target.checked })}
          />
          Enabled
        </label>
      </div>
      {template.documents.map((document, index) => (
        <section key={index} className="space-y-3 rounded-xl border bg-card p-4">
          <div className="grid gap-2 md:grid-cols-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  {provider === "docusign" ? "DocuSign template" : "SignNow template"}
                </p>
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-foreground"
                  onClick={onReloadTemplates}
                >
                  {loadingTemplates ? "Loading" : "Reload"}
                </button>
              </div>
              <select
                value={document.externalTemplateId}
                className={selectClass}
                onChange={(event) => {
                  const externalTemplateId = event.target.value
                  const picked = signNowTemplates?.find((item) => item.id === externalTemplateId)
                  onSelectTemplate(index, externalTemplateId, picked?.name ?? null)
                }}
              >
                <option value="">
                  {loadingTemplates ? "Loading templates" : "Choose a template"}
                </option>
                {document.externalTemplateId &&
                !signNowTemplates?.some((item) => item.id === document.externalTemplateId) ? (
                  <option value={document.externalTemplateId}>Saved template</option>
                ) : null}
                {signNowFolders.map((folder) => {
                  const items = (signNowTemplates ?? []).filter((item) => item.folderName === folder)
                  return (
                    <optgroup key={folder} label={folder}>
                      {items.length === 0 ? (
                        <option value="" disabled>
                          No templates
                        </option>
                      ) : (
                        items.map((item) => (
                          <option
                            key={item.id}
                            value={item.id}
                            disabled={takenExternalIds.includes(item.id)}
                          >
                            {item.name}
                          </option>
                        ))
                      )}
                    </optgroup>
                  )
                })}
              </select>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Role name</p>
              <Input
                value={document.roleName}
                onChange={(event) =>
                  updateDocument(index, { ...document, roleName: event.target.value })
                }
              />
              {expectedRoleNames[index]?.length ? (
                <p
                  className={
                    mismatchedRoleName(document.roleName, expectedRoleNames[index])
                      ? "text-xs text-destructive"
                      : "text-xs text-muted-foreground"
                  }
                >
                  {expectedRoleNames[index].length === 1
                    ? `This template uses ${expectedRoleNames[index][0]}.`
                    : `This template uses ${expectedRoleNames[index].join(", ")}.`}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <p className="text-muted-foreground">
              {loadingFields === `${template.id}:${index}`
                ? "Loading prefill fields"
                : document.mappings.length > 0
                  ? `${document.mappings.length} prefill ${document.mappings.length === 1 ? "field" : "fields"}`
                  : "Prefill fields appear after you choose a template"}
            </p>
            {document.externalTemplateId ? (
              <button
                type="button"
                className="text-xs text-muted-foreground hover:text-foreground"
                onClick={() => onReloadFields(index, document.externalTemplateId)}
              >
                Reload fields
              </button>
            ) : null}
          </div>
          {document.mappings.length > 0 ? (
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] gap-2 px-0.5 text-xs text-muted-foreground">
              <span>Field</span>
              <span>Value</span>
              <span />
            </div>
          ) : null}
          <div>
            {document.mappings.map((mapping, mappingIndex) => (
              <MappingRow
                key={mappingIndex}
                mapping={mapping}
                disallowed={Boolean(mapping.target.trim()) && !allowedNames.includes(mapping.target.trim())}
                fields={fields}
                onChange={(next) =>
                  updateDocument(index, {
                    ...document,
                    mappings: document.mappings.map((item, itemIndex) =>
                      itemIndex === mappingIndex ? next : item,
                    ),
                  })
                }
                onRemove={() =>
                  updateDocument(index, {
                    ...document,
                    mappings: document.mappings.filter((_, itemIndex) => itemIndex !== mappingIndex),
                  })
                }
              />
            ))}
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                updateDocument(index, {
                  ...document,
                  mappings: [
                    ...document.mappings,
                    {
                      target: "",
                      required: true,
                      source: { type: "template", value: "" },
                    },
                  ],
                })
              }
            >
              Add field
            </Button>
            {template.documents.length > 1 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  onChange({
                    ...template,
                    documents: template.documents.filter((_, itemIndex) => itemIndex !== index),
                  })
                }
              >
                Remove document
              </Button>
            ) : null}
          </div>
        </section>
      ))}
    </div>
  )
}

function MappingRow({
  mapping,
  disallowed,
  fields,
  onChange,
  onRemove,
}: {
  mapping: FieldMapping
  disallowed: boolean
  fields: IntakeField[]
  onChange: (mapping: FieldMapping) => void
  onRemove: () => void
}) {
  const text = mappingSourceText(mapping.source)
  const [menu, setMenu] = useState<TokenMenu | null>(null)
  const [search, setSearch] = useState("")
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const options = tokenOptions(fields, menu?.mode === "browse" ? search : menu?.query ?? "")
  const activeIndex = Math.min(active, Math.max(options.length - 1, 0))

  useEffect(() => {
    if (menu?.mode !== "browse") return
    searchRef.current?.focus()
  }, [menu?.mode])

  useEffect(() => {
    if (!menu) return
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setMenu(null)
    }
    document.addEventListener("mousedown", onPointerDown)
    return () => document.removeEventListener("mousedown", onPointerDown)
  }, [menu])

  function choose(key: string) {
    const cursor = inputRef.current?.selectionStart ?? text.length
    const start = menu ? menu.start : cursor
    const end = menu?.mode === "browse" ? menu.end : cursor
    const next = insertToken(text, start, end, key)
    onChange({ ...mapping, source: { type: "template", value: next.value } })
    setMenu(null)
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.setSelectionRange(next.cursor, next.cursor)
    })
  }

  function onMenuKey(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault()
      setMenu(null)
      return
    }
    if (options.length === 0) return
    if (event.key === "ArrowDown") {
      event.preventDefault()
      setActive((index) => Math.min(index + 1, options.length - 1))
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      setActive((index) => Math.max(index - 1, 0))
    } else if (event.key === "Enter" || (event.key === "Tab" && menu?.mode === "complete")) {
      event.preventDefault()
      const option = options[activeIndex]
      if (option) choose(option.key)
    }
  }

  return (
    <div className="grid items-start gap-2 py-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
      <div>
        <Input
          value={mapping.target}
          aria-label="Signing field"
          placeholder="Field name"
          onChange={(event) => onChange({ ...mapping, target: event.target.value })}
        />
        {disallowed ? <p className="text-xs text-destructive">Not an allowed signing field.</p> : null}
      </div>
      <div ref={rootRef}>
        <div className="relative">
        <Input
          ref={inputRef}
          value={text}
          placeholder="{first_name} {last_name}"
          className="pr-16"
          onChange={(event) => {
            const value = event.target.value
            const cursor = event.target.selectionStart ?? value.length
            onChange({ ...mapping, source: { type: "template", value } })
            const token = openToken(value, cursor)
            if (token) {
              setActive(0)
              setMenu({ mode: "complete", start: token.start, query: token.query })
              return
            }
            setMenu((current) => (current?.mode === "complete" ? null : current))
          }}
          onKeyDown={(event) => {
            if (menu?.mode === "complete") onMenuKey(event)
          }}
        />
        <button
          type="button"
          className="absolute top-1/2 right-1 -translate-y-1/2 rounded-md border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (menu?.mode === "browse") {
              setMenu(null)
              return
            }
            const cursor = inputRef.current?.selectionStart ?? text.length
            const token = openToken(text, cursor)
            setSearch(token?.query ?? "")
            setActive(0)
            setMenu({ mode: "browse", start: token?.start ?? cursor, end: cursor })
          }}
        >
          tokens
        </button>
        {menu ? (
          <div className="absolute top-full right-0 z-30 mt-1 w-full min-w-56 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
            {menu.mode === "browse" ? (
              <Input
                ref={searchRef}
                value={search}
                placeholder="Search tokens"
                className="mb-1"
                onChange={(event) => {
                  setSearch(event.target.value)
                  setActive(0)
                }}
                onKeyDown={onMenuKey}
              />
            ) : null}
            <div className="max-h-52 overflow-y-auto">
              {options.length === 0 ? (
                <p className="px-2 py-2 text-xs text-muted-foreground">No matching tokens</p>
              ) : (
                options.map((option, index) => {
                  const showGroup = index === 0 || options[index - 1]?.group !== option.group
                  const selected = index === activeIndex
                  return (
                    <div key={`${option.group}:${option.key}`}>
                      {showGroup ? (
                        <p className="px-2 pt-2 pb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                          {option.group}
                        </p>
                      ) : null}
                      <button
                        type="button"
                        className={`flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm ${selected ? "bg-muted" : "hover:bg-muted/60"}`}
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => setActive(index)}
                        onClick={() => choose(option.key)}
                      >
                        <span>{option.label}</span>
                        <span className="text-xs text-muted-foreground">{`{${option.key}}`}</span>
                      </button>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        ) : null}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={mapping.required}
            onChange={(event) => onChange({ ...mapping, required: event.target.checked })}
          />
          Required
        </label>
        <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
          Remove
        </Button>
      </div>
    </div>
  )
}

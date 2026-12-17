"use client"

import { useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { deleteSyncProfile, saveSyncProfile, type SyncProfileInput } from "@/app/actions/external-sync"
import { ChoiceSelect } from "@/components/choice-select"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { SyncProfileView } from "@/lib/sync/profile"

const METHODS = [
  { value: "GET", label: "GET" },
  { value: "POST", label: "POST" },
  { value: "PUT", label: "PUT" },
  { value: "PATCH", label: "PATCH" },
]
const CONTENT = [
  { value: "none", label: "No body" },
  { value: "json", label: "JSON" },
  { value: "form", label: "Form" },
]
const AUTH = [
  { value: "none", label: "None" },
  { value: "bearer", label: "Bearer token" },
  { value: "basic", label: "Basic" },
  { value: "api-key-header", label: "API key header" },
  { value: "api-key-query", label: "API key query" },
]
const OVERWRITE = [
  { value: "only_empty", label: "Only if empty" },
  { value: "always", label: "Always" },
]
const TRANSFORM = [
  { value: "direct", label: "As returned" },
  { value: "trim", label: "Trim" },
  { value: "upper", label: "Upper case" },
  { value: "lower", label: "Lower case" },
]

export function SyncProfilesEditor({
  verticalId,
  profiles,
  fields,
}: {
  verticalId: string
  profiles: SyncProfileView[]
  fields: { key: string; label: string }[]
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const selected = profiles.find((profile) => profile.id === editing) ?? null

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold">Sync</h2>
          <InfoNote>
            {"A profile reads one outside record and writes the mapped values onto an account. Use {{external_id}} and {{field:key}} in the address, headers, query, and body. The secret stays on the server."}
          </InfoNote>
        </div>
        <Button type="button" onClick={() => setEditing("new")}>
          New profile
        </Button>
      </div>
      {profiles.length === 0 ? (
        <p className="text-sm text-muted-foreground">No sync profiles yet.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {profiles.map((profile) => (
            <li key={profile.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{profile.name}</p>
                <p className="truncate text-sm text-muted-foreground">
                  {profile.enabled ? profile.method : "Off"} · {profile.urlTemplate}
                </p>
              </div>
              <Button type="button" variant="outline" onClick={() => setEditing(profile.id)}>
                Edit
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <ProfileForm
          key={editing}
          verticalId={verticalId}
          profile={selected}
          fields={fields}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  )
}

function ProfileForm({
  verticalId,
  profile,
  fields,
  onClose,
}: {
  verticalId: string
  profile: SyncProfileView | null
  fields: { key: string; label: string }[]
  onClose: () => void
}) {
  const router = useRouter()
  const [draft, setDraft] = useState<SyncProfileInput>(() => draftFrom(profile))
  const [pending, setPending] = useState(false)
  const fieldOptions = fields.map((field) => ({ value: field.key, label: field.label }))

  function patch(next: Partial<SyncProfileInput>) {
    setDraft((current) => ({ ...current, ...next }))
  }

  async function save() {
    setPending(true)
    const result = await saveSyncProfile(verticalId, profile?.id ?? null, draft)
    setPending(false)
    if (!result.ok) {
      toast.error(result.error ?? "Could not save.")
      return
    }
    toast.success("Profile saved.")
    onClose()
    router.refresh()
  }

  async function remove() {
    if (!profile) return
    setPending(true)
    const result = await deleteSyncProfile(verticalId, profile.id)
    setPending(false)
    if (!result.ok) {
      toast.error(result.error ?? "Could not delete.")
      return
    }
    onClose()
    router.refresh()
  }

  return (
    <form
      className="space-y-5 rounded-xl border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Name">
          <Input value={draft.name} onChange={(event) => patch({ name: event.target.value })} />
        </Field>
        <Field label="Method">
          <ChoiceSelect
            value={draft.method}
            onChange={(method) => patch({ method: method as SyncProfileInput["method"] })}
            placeholder="Method"
            options={METHODS}
          />
        </Field>
        <div className="md:col-span-2">
          <Field label="Address">
            <Input
              value={draft.urlTemplate}
              onChange={(event) => patch({ urlTemplate: event.target.value })}
              placeholder="https://example.com/records/{{external_id}}"
            />
          </Field>
        </div>
        <Field label="Body">
          <ChoiceSelect
            value={draft.contentType}
            onChange={(contentType) => patch({ contentType: contentType as SyncProfileInput["contentType"] })}
            placeholder="Body"
            options={CONTENT}
          />
        </Field>
        <Field label="Timeout (ms)">
          <Input
            type="number"
            min={1000}
            max={60000}
            value={draft.timeoutMs}
            onChange={(event) => patch({ timeoutMs: Number(event.target.value) })}
          />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={draft.enabled} onCheckedChange={(checked) => patch({ enabled: checked === true })} />
        Enabled
      </label>
      {draft.contentType !== "none" ? (
        <Field label={draft.contentType === "json" ? "JSON body" : "Form body"}>
          <Textarea
            value={draft.bodyTemplate}
            onChange={(event) => patch({ bodyTemplate: event.target.value })}
            rows={4}
          />
        </Field>
      ) : null}
      <PairEditor
        label="Headers"
        rows={draft.headers}
        onChange={(headers) => patch({ headers })}
      />
      <PairEditor label="Query" rows={draft.query} onChange={(query) => patch({ query })} />
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Sign-in">
          <ChoiceSelect
            value={draft.authType}
            onChange={(authType) => patch({ authType: authType as SyncProfileInput["authType"] })}
            placeholder="Sign-in"
            options={AUTH}
          />
        </Field>
        {draft.authType === "basic" ? (
          <Field label="Username">
            <Input value={draft.authUsername} onChange={(event) => patch({ authUsername: event.target.value })} />
          </Field>
        ) : null}
        {draft.authType === "api-key-header" || draft.authType === "api-key-query" ? (
          <Field label={draft.authType === "api-key-header" ? "Header name" : "Query name"}>
            <Input value={draft.authKeyName} onChange={(event) => patch({ authKeyName: event.target.value })} />
          </Field>
        ) : null}
        {draft.authType !== "none" ? (
          <Field label="Secret">
            <Input
              type="password"
              autoComplete="new-password"
              value={draft.secret ?? ""}
              placeholder={profile?.hasSecret ? "Saved. Leave blank to keep it." : "Secret"}
              onChange={(event) => patch({ secret: event.target.value })}
            />
          </Field>
        ) : null}
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label>Values to extract</Label>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              patch({ extractors: [...draft.extractors, { key: "", selector: "", fallback: "" }] })
            }
          >
            Add value
          </Button>
        </div>
        {draft.extractors.map((row, index) => (
          <div key={index} className="grid gap-2 md:grid-cols-3">
            <Input
              value={row.key}
              placeholder="Name"
              onChange={(event) => patch({ extractors: replace(draft.extractors, index, { ...row, key: event.target.value }) })}
            />
            <Input
              value={row.selector}
              placeholder="Path, such as lead.name"
              onChange={(event) =>
                patch({ extractors: replace(draft.extractors, index, { ...row, selector: event.target.value }) })
              }
            />
            <Input
              value={row.fallback}
              placeholder="Fallback"
              onChange={(event) =>
                patch({ extractors: replace(draft.extractors, index, { ...row, fallback: event.target.value }) })
              }
            />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label>Fields to write</Label>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              patch({
                mappings: [
                  ...draft.mappings,
                  { sourceKey: "", fieldKey: "", overwrite: "only_empty", transform: "direct" },
                ],
              })
            }
          >
            Add field
          </Button>
        </div>
        {draft.mappings.map((row, index) => (
          <div key={index} className="grid gap-2 md:grid-cols-4">
            <Input
              value={row.sourceKey}
              placeholder="Extracted name"
              onChange={(event) =>
                patch({ mappings: replace(draft.mappings, index, { ...row, sourceKey: event.target.value }) })
              }
            />
            <ChoiceSelect
              value={row.fieldKey || null}
              onChange={(fieldKey) => patch({ mappings: replace(draft.mappings, index, { ...row, fieldKey }) })}
              placeholder="Field"
              options={fieldOptions}
            />
            <ChoiceSelect
              value={row.overwrite}
              onChange={(overwrite) =>
                patch({
                  mappings: replace(draft.mappings, index, {
                    ...row,
                    overwrite: overwrite as SyncProfileInput["mappings"][number]["overwrite"],
                  }),
                })
              }
              placeholder="Overwrite"
              options={OVERWRITE}
            />
            <ChoiceSelect
              value={row.transform}
              onChange={(transform) =>
                patch({
                  mappings: replace(draft.mappings, index, {
                    ...row,
                    transform: transform as SyncProfileInput["mappings"][number]["transform"],
                  }),
                })
              }
              placeholder="Transform"
              options={TRANSFORM}
            />
          </div>
        ))}
      </div>
      <div className="flex justify-between gap-2">
        {profile ? (
          <Button type="button" variant="outline" disabled={pending} onClick={() => void remove()}>
            Delete
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            Save profile
          </Button>
        </div>
      </div>
    </form>
  )
}

function PairEditor({
  label,
  rows,
  onChange,
}: {
  label: string
  rows: { key: string; value: string }[]
  onChange: (rows: { key: string; value: string }[]) => void
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>{label}</Label>
        <Button type="button" variant="outline" onClick={() => onChange([...rows, { key: "", value: "" }])}>
          Add
        </Button>
      </div>
      {rows.map((row, index) => (
        <div key={index} className="grid gap-2 md:grid-cols-2">
          <Input
            value={row.key}
            placeholder="Name"
            onChange={(event) => onChange(replace(rows, index, { ...row, key: event.target.value }))}
          />
          <Input
            value={row.value}
            placeholder="Value"
            onChange={(event) => onChange(replace(rows, index, { ...row, value: event.target.value }))}
          />
        </div>
      ))}
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      {children}
    </div>
  )
}

function replace<T>(rows: T[], index: number, next: T) {
  return rows.map((row, rowIndex) => (rowIndex === index ? next : row))
}

function draftFrom(profile: SyncProfileView | null): SyncProfileInput {
  if (!profile) {
    return {
      name: "",
      enabled: true,
      method: "GET",
      urlTemplate: "https://",
      contentType: "none",
      timeoutMs: 10000,
      headers: [],
      query: [],
      bodyTemplate: "",
      authType: "none",
      authKeyName: "",
      authUsername: "",
      secret: "",
      extractors: [{ key: "", selector: "", fallback: "" }],
      mappings: [{ sourceKey: "", fieldKey: "", overwrite: "only_empty", transform: "direct" }],
    }
  }
  return {
    name: profile.name,
    enabled: profile.enabled,
    method: profile.method,
    urlTemplate: profile.urlTemplate,
    contentType: profile.contentType,
    timeoutMs: profile.timeoutMs,
    headers: profile.headers,
    query: profile.query,
    bodyTemplate: profile.bodyTemplate,
    authType: profile.authType,
    authKeyName: profile.authKeyName,
    authUsername: profile.authUsername,
    secret: "",
    extractors: profile.extractors.length ? profile.extractors : [{ key: "", selector: "", fallback: "" }],
    mappings: profile.mappings.length
      ? profile.mappings
      : [{ sourceKey: "", fieldKey: "", overwrite: "only_empty", transform: "direct" }],
  }
}

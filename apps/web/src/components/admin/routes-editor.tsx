"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  addRoutingRule,
  deleteRoute,
  deleteRoutingRule,
  removeRouteTemplate,
  saveRoute,
  saveRouteTemplate,
} from "@/app/actions/routes"
import { ChoiceSelect } from "@/components/choice-select"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatRoutingValue, type MatchMode, type RouteRuleView, type RouteView, type RuleKind } from "@/lib/routes/model"
import { cn } from "@/lib/utils"

const MATCHES = [
  { value: "and", label: "All rules" },
  { value: "or", label: "Any rule" },
]
const KINDS = [
  { value: "text", label: "Text" },
  { value: "list", label: "List" },
  { value: "boolean", label: "Yes or no" },
]
const YES_NO = [
  { value: "true", label: "Yes" },
  { value: "false", label: "No" },
]

export function RoutesEditor({
  verticalId,
  routes,
  templates,
}: {
  verticalId: string
  routes: RouteView[]
  templates: { id: string; name: string; enabled: boolean }[]
}) {
  const router = useRouter()
  const [selectedId, setSelectedId] = useState(routes[0]?.id ?? "")
  const [name, setName] = useState("")
  const [priority, setPriority] = useState("0")
  const [mode, setMode] = useState<MatchMode>("and")
  const [pending, setPending] = useState(false)
  const selected = routes.find((route) => route.id === selectedId) ?? null

  async function onAdd(event: React.FormEvent) {
    event.preventDefault()
    const nextPriority = Number(priority)
    setPending(true)
    const result = await saveRoute({
      verticalId,
      name,
      priority: nextPriority,
      matchMode: mode,
      enabled: true,
    })
    setPending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setSelectedId(result.id)
    setName("")
    setPriority("0")
    setMode("and")
    toast.success("Route added")
    router.refresh()
  }

  return (
    <div className="space-y-6">
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        Routes match an account from the routing bag sent when the account is created.
        <InfoNote>
          The highest priority route wins. Two routes at that same priority are rejected. A template with no filters matches every account on the route, so give a tighter template a higher priority. This is separate from an account group.
        </InfoNote>
      </p>
      <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="space-y-4">
          <div className="overflow-hidden rounded-xl border bg-background">
            {routes.length === 0 ? (
              <p className="px-4 py-6 text-sm text-muted-foreground">No routes yet.</p>
            ) : (
              <ul>
                {routes.map((route) => (
                  <li key={route.id} className="border-b last:border-b-0">
                    <button
                      type="button"
                      className={cn(
                        "flex w-full flex-col items-start gap-0.5 px-4 py-3 text-left hover:bg-muted/60",
                        route.id === selected?.id && "bg-muted",
                      )}
                      onClick={() => setSelectedId(route.id)}
                    >
                      <span className="font-medium">{route.name}</span>
                      <span className="text-xs text-muted-foreground">
                        Priority {route.priority}
                        {route.enabled ? "" : " · Off"}
                        {` · ${route.rules.length === 1 ? "1 rule" : `${route.rules.length} rules`}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <form className="space-y-3 rounded-xl border bg-card p-4" onSubmit={(event) => void onAdd(event)}>
            <div className="space-y-2">
              <Label htmlFor="new-route-name">New route</Label>
              <Input
                id="new-route-name"
                value={name}
                maxLength={80}
                placeholder="Omni standard"
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="new-route-priority">Priority</Label>
                <Input
                  id="new-route-priority"
                  inputMode="numeric"
                  value={priority}
                  onChange={(event) => setPriority(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Match</Label>
                <ChoiceSelect
                  value={mode}
                  onChange={(value) => setMode(value === "or" ? "or" : "and")}
                  placeholder="Match"
                  options={MATCHES}
                />
              </div>
            </div>
            <Button type="submit" disabled={pending || !name.trim()}>
              {pending ? "Adding" : "Add route"}
            </Button>
          </form>
        </div>
        {selected ? (
          <RouteDetail
            key={selected.id}
            verticalId={verticalId}
            route={selected}
            templates={templates}
            onDeleted={() => {
              setSelectedId(routes.find((route) => route.id !== selected.id)?.id ?? "")
              router.refresh()
            }}
          />
        ) : selectedId ? (
          <div className="rounded-xl border bg-card px-5 py-8 text-sm text-muted-foreground">Loading the route…</div>
        ) : (
          <div className="rounded-xl border bg-card px-5 py-8 text-sm text-muted-foreground">
            Add a route to set its rules and templates.
          </div>
        )}
      </div>
    </div>
  )
}

function RouteDetail({
  verticalId,
  route,
  templates,
  onDeleted,
}: {
  verticalId: string
  route: RouteView
  templates: { id: string; name: string; enabled: boolean }[]
  onDeleted: () => void
}) {
  const router = useRouter()
  const [name, setName] = useState(route.name)
  const [priority, setPriority] = useState(String(route.priority))
  const [mode, setMode] = useState<MatchMode>(route.matchMode)
  const [enabled, setEnabled] = useState(route.enabled)
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const available = templates.filter((template) => !route.templates.some((member) => member.templateId === template.id))

  async function onSave(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    const result = await saveRoute({
      verticalId,
      id: route.id,
      name,
      priority: Number(priority),
      matchMode: mode,
      enabled,
    })
    setPending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    toast.success("Route saved")
    router.refresh()
  }

  async function onDelete() {
    if (!window.confirm(`Remove ${route.name}? Accounts on this route will have no route.`)) return
    const result = await deleteRoute(verticalId, route.id)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    toast.success("Route removed")
    onDeleted()
  }

  async function onAddTemplate(event: React.FormEvent) {
    event.preventDefault()
    if (!templateId) return
    const result = await saveRouteTemplate({
      verticalId,
      routeId: route.id,
      templateId,
      priority: 0,
      matchMode: "and",
    })
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setTemplateId(null)
    router.refresh()
  }

  return (
    <div className="space-y-6">
      <form className="space-y-4 rounded-xl border bg-card p-4" onSubmit={(event) => void onSave(event)}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="route-name">Name</Label>
            <Input id="route-name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="route-priority">Priority</Label>
            <Input
              id="route-priority"
              inputMode="numeric"
              value={priority}
              onChange={(event) => setPriority(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Match</Label>
            <ChoiceSelect
              value={mode}
              onChange={(value) => setMode(value === "or" ? "or" : "and")}
              placeholder="Match"
              options={MATCHES}
            />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={enabled} onCheckedChange={(checked) => setEnabled(checked === true)} />
          Enabled
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending || !name.trim()}>
            {pending ? "Saving" : "Save"}
          </Button>
          <Button type="button" variant="ghost" onClick={() => void onDelete()}>
            Remove
          </Button>
        </div>
      </form>

      <section className="space-y-3">
        <div>
          <h2 className="font-medium">Rules</h2>
          <p className="text-sm text-muted-foreground">
            {route.rules.length === 0
              ? "This route does not match until it has a rule."
              : mode === "or"
                ? "Any one of these rules matches the route."
                : "Every rule has to match."}
          </p>
        </div>
        <RuleList
          rules={route.rules}
          onRemove={(ruleId) =>
            deleteRoutingRule({ verticalId, routeId: route.id, ruleId }).then((result) => {
              if (!result.ok) toast.error(result.error)
              else router.refresh()
            })
          }
        />
        <RuleForm
          onAdd={(key, kind, raw) =>
            addRoutingRule({ verticalId, routeId: route.id, key, kind, raw }).then((result) => {
              if (!result.ok) toast.error(result.error)
              else router.refresh()
              return result.ok
            })
          }
        />
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="font-medium">Templates</h2>
          <p className="text-sm text-muted-foreground">
            After the route matches, the highest priority template whose filters match is selected.
          </p>
        </div>
        {route.templates.length === 0 ? (
          <p className="text-sm text-muted-foreground">No templates on this route yet.</p>
        ) : (
          <div className="space-y-3">
            {route.templates.map((member) => {
              const template = templates.find((item) => item.id === member.templateId)
              return (
                <TemplateMember
                  key={member.templateId}
                  verticalId={verticalId}
                  routeId={route.id}
                  templateId={member.templateId}
                  name={template?.name?.trim() || "Untitled template"}
                  enabled={template?.enabled ?? false}
                  priority={member.priority}
                  matchMode={member.matchMode}
                  rules={member.rules}
                />
              )
            })}
          </div>
        )}
        <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(event) => void onAddTemplate(event)}>
          <div className="min-w-0 flex-1 space-y-2">
            <Label>Add template</Label>
            <ChoiceSelect
              value={templateId}
              onChange={setTemplateId}
              placeholder={
                templates.length === 0
                  ? "No signing templates yet"
                  : available.length === 0
                    ? "Every template is on this route"
                    : "Choose a template"
              }
              options={available.map((template) => ({
                value: template.id,
                label: template.enabled ? template.name : `${template.name} (off)`,
              }))}
              disabled={available.length === 0}
            />
          </div>
          <Button type="submit" disabled={!templateId}>
            Add
          </Button>
        </form>
      </section>
    </div>
  )
}

function TemplateMember({
  verticalId,
  routeId,
  templateId,
  name,
  enabled,
  priority,
  matchMode,
  rules,
}: {
  verticalId: string
  routeId: string
  templateId: string
  name: string
  enabled: boolean
  priority: number
  matchMode: MatchMode
  rules: RouteRuleView[]
}) {
  const router = useRouter()
  const [nextPriority, setNextPriority] = useState(String(priority))
  const [mode, setMode] = useState<MatchMode>(matchMode)
  const [pending, setPending] = useState(false)

  async function onSave(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    const result = await saveRouteTemplate({
      verticalId,
      routeId,
      templateId,
      priority: Number(nextPriority),
      matchMode: mode,
    })
    setPending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    router.refresh()
  }

  async function onRemove() {
    const result = await removeRouteTemplate(verticalId, routeId, templateId)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    router.refresh()
  }

  return (
    <div className="space-y-3 rounded-xl border bg-background p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-medium">{name}</p>
          <p className="text-xs text-muted-foreground">{enabled ? "Enabled" : "Off"}</p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => void onRemove()}>
          Remove
        </Button>
      </div>
      <form className="grid gap-3 sm:grid-cols-[8rem_12rem_auto] sm:items-end" onSubmit={(event) => void onSave(event)}>
        <div className="space-y-2">
          <Label>Priority</Label>
          <Input inputMode="numeric" value={nextPriority} onChange={(event) => setNextPriority(event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label>Filters</Label>
          <ChoiceSelect
            value={mode}
            onChange={(value) => setMode(value === "or" ? "or" : "and")}
            placeholder="Filters"
            options={MATCHES}
          />
        </div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving" : "Save"}
        </Button>
      </form>
      <p className="text-sm text-muted-foreground">
        {rules.length === 0
          ? "No filters. This template matches every account on the route."
          : mode === "or"
            ? "Any one filter matches this template."
            : "Every filter has to match."}
      </p>
      <RuleList
        rules={rules}
        onRemove={(ruleId) =>
          deleteRoutingRule({ verticalId, routeId, ruleId, templateId }).then((result) => {
            if (!result.ok) toast.error(result.error)
            else router.refresh()
          })
        }
      />
      <RuleForm
        onAdd={(key, kind, raw) =>
          addRoutingRule({ verticalId, routeId, templateId, key, kind, raw }).then((result) => {
            if (!result.ok) toast.error(result.error)
            else router.refresh()
            return result.ok
          })
        }
      />
    </div>
  )
}

function RuleList({ rules, onRemove }: { rules: RouteRuleView[]; onRemove: (ruleId: string) => void }) {
  if (rules.length === 0) return null
  return (
    <ul className="divide-y rounded-lg border">
      {rules.map((rule) => (
        <li key={rule.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
          <span>
            <span className="font-medium">{rule.key}</span>
            <span className="text-muted-foreground"> is {formatRoutingValue(rule.value)}</span>
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onRemove(rule.id)}>
            Remove
          </Button>
        </li>
      ))}
    </ul>
  )
}

function RuleForm({ onAdd }: { onAdd: (key: string, kind: RuleKind, raw: string) => Promise<boolean> }) {
  const [key, setKey] = useState("")
  const [kind, setKind] = useState<RuleKind>("text")
  const [raw, setRaw] = useState("")
  const [pending, setPending] = useState(false)

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    const saved = await onAdd(key, kind, kind === "boolean" ? raw || "true" : raw)
    setPending(false)
    if (!saved) return
    setKey("")
    setRaw("")
    setKind("text")
  }

  return (
    <form className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_minmax(0,1fr)_auto] sm:items-end" onSubmit={(event) => void onSubmit(event)}>
      <div className="space-y-2">
        <Label>Key</Label>
        <Input value={key} placeholder="segment_id" onChange={(event) => setKey(event.target.value)} />
      </div>
      <div className="space-y-2">
        <Label>Kind</Label>
        <ChoiceSelect
          value={kind}
          onChange={(value) => {
            const next = value === "list" || value === "boolean" ? value : "text"
            setKind(next)
            setRaw(next === "boolean" ? "true" : "")
          }}
          placeholder="Kind"
          options={KINDS}
        />
      </div>
      <div className="space-y-2">
        <Label>Value</Label>
        {kind === "boolean" ? (
          <ChoiceSelect
            value={raw || "true"}
            onChange={setRaw}
            placeholder="Yes or no"
            options={YES_NO}
          />
        ) : (
          <Input
            value={raw}
            placeholder={kind === "list" ? "101, 102" : "101"}
            onChange={(event) => setRaw(event.target.value)}
          />
        )}
      </div>
      <Button type="submit" variant="outline" disabled={pending || !key.trim() || (kind !== "boolean" && !raw.trim())}>
        {pending ? "Adding" : "Add rule"}
      </Button>
    </form>
  )
}

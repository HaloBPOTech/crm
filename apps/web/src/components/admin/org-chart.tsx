"use client"

import { useMemo, useState } from "react"
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { useTheme } from "@/components/theme-provider"
import { ChoiceSelect } from "@/components/choice-select"
import { InfoNote } from "@/components/info-note"

type Person = {
  id: string
  fullName: string
  email: string
  salesTierId: string | null
  reportsTo: string | null
  verticalIds: string[]
}

type Tier = { id: string; name: string; rank: number; color: string }
type Vertical = { id: string; name: string }
type PersonData = { fullName: string; email: string; color: string }

const NODE_W = 200
const GAP_X = 48
const ROW_H = 132
const FALLBACK = "#64748b"

function tint(hex: string, alpha: number) {
  const raw = hex.replace("#", "")
  const full = raw.length === 3 ? raw.split("").map((part) => part + part).join("") : raw
  const red = Number.parseInt(full.slice(0, 2), 16)
  const green = Number.parseInt(full.slice(2, 4), 16)
  const blue = Number.parseInt(full.slice(4, 6), 16)
  if ([red, green, blue].some((channel) => Number.isNaN(channel))) return `rgba(100, 116, 139, ${alpha})`
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}

function PersonNode({ data }: NodeProps<Node<PersonData, "person">>) {
  return (
    <div
      className="w-[200px] rounded-xl border bg-background px-3 py-2 shadow-sm"
      style={{ borderColor: data.color, backgroundColor: tint(data.color, 0.14) }}
    >
      <Handle type="target" position={Position.Top} className="size-2 opacity-0" />
      <p className="truncate text-sm font-medium">{data.fullName}</p>
      <p className="truncate text-xs text-muted-foreground">{data.email}</p>
      <Handle type="source" position={Position.Bottom} className="size-2 opacity-0" />
    </div>
  )
}

const nodeTypes = { person: PersonNode }

function chartFor(verticalId: string, tiers: Tier[], people: Person[]) {
  const colorByTier = new Map(tiers.map((tier) => [tier.id, tier.color || FALLBACK]))
  const members = people.filter((person) => person.verticalIds.includes(verticalId))
  const byId = new Map(members.map((person) => [person.id, person]))
  const children = new Map<string, Person[]>()
  const roots: Person[] = []

  for (const person of members) {
    if (person.reportsTo && byId.has(person.reportsTo)) {
      const list = children.get(person.reportsTo) ?? []
      list.push(person)
      children.set(person.reportsTo, list)
    } else {
      roots.push(person)
    }
  }

  for (const list of children.values()) {
    list.sort((a, b) => a.fullName.localeCompare(b.fullName))
  }
  roots.sort((a, b) => a.fullName.localeCompare(b.fullName))

  function subtreeWidth(id: string): number {
    const kids = children.get(id) ?? []
    if (kids.length === 0) return NODE_W
    const inner = kids.reduce(
      (sum, kid, index) => sum + subtreeWidth(kid.id) + (index > 0 ? GAP_X : 0),
      0,
    )
    return Math.max(NODE_W, inner)
  }

  const nodes: Node<PersonData, "person">[] = []
  const edges: Edge[] = []

  function place(person: Person, left: number, depth: number) {
    const kids = children.get(person.id) ?? []
    const width = subtreeWidth(person.id)
    const color = (person.salesTierId && colorByTier.get(person.salesTierId)) || FALLBACK
    nodes.push({
      id: person.id,
      type: "person",
      position: { x: left + (width - NODE_W) / 2, y: depth * ROW_H },
      data: { fullName: person.fullName, email: person.email, color },
      draggable: false,
    })
    if (kids.length === 0) return
    const kidsWidth = kids.reduce(
      (sum, kid, index) => sum + subtreeWidth(kid.id) + (index > 0 ? GAP_X : 0),
      0,
    )
    let cursor = left + (width - kidsWidth) / 2
    for (const kid of kids) {
      place(kid, cursor, depth + 1)
      edges.push({
        id: `${person.id}-${kid.id}`,
        source: person.id,
        target: kid.id,
        type: "smoothstep",
      })
      cursor += subtreeWidth(kid.id) + GAP_X
    }
  }

  let cursor = 0
  for (const root of roots) {
    place(root, cursor, 0)
    cursor += subtreeWidth(root.id) + GAP_X * 2
  }

  return { nodes, edges }
}

export function OrgChart({
  verticals,
  tiers,
  people,
  lockedVerticalId,
  description = "Each line is who that person reports to. Color is their sales tier.",
  embedded = false,
  emptyLabel = "No salespeople on this vertical yet.",
}: {
  verticals: Vertical[]
  tiers: Tier[]
  people: Person[]
  lockedVerticalId?: string
  description?: string
  embedded?: boolean
  emptyLabel?: string
}) {
  const { resolvedTheme } = useTheme()
  const [pickedId, setPickedId] = useState(verticals[0]?.id ?? "")
  const verticalId = lockedVerticalId || pickedId
  const { nodes, edges } = useMemo(
    () => chartFor(verticalId, tiers, people),
    [verticalId, tiers, people],
  )

  return (
    <div className={embedded ? "" : "space-y-4"}>
      {embedded ? null : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
              Org chart
              {description ? <InfoNote>{description}</InfoNote> : null}
            </h1>
          </div>
          {!lockedVerticalId && verticals.length > 0 ? (
            <div className="w-full sm:w-56">
              <ChoiceSelect
                value={verticalId}
                onChange={setPickedId}
                placeholder="Vertical"
                options={verticals.map((vertical) => ({
                  value: vertical.id,
                  label: vertical.name,
                }))}
              />
            </div>
          ) : null}
        </div>
      )}
      <div
        className={
          embedded
            ? "h-[32rem] overflow-hidden rounded-xl border bg-background"
            : "h-[calc(100vh-14rem)] min-h-[480px] overflow-hidden rounded-xl border bg-background"
        }
      >
        {verticals.length === 0 || nodes.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">
            {verticals.length === 0 ? "There are no verticals yet." : emptyLabel}
          </p>
        ) : (
          <ReactFlow
            key={verticalId}
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            className="h-full"
            colorMode={resolvedTheme === "dark" ? "dark" : "light"}
          >
            <Background />
            <Controls showInteractive={false} />
          </ReactFlow>
        )}
      </div>
    </div>
  )
}

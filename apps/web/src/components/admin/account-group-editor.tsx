"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { ChevronDown, ChevronUp } from "lucide-react"
import { toast } from "sonner"
import {
  addRelationship,
  deleteRelationship,
  reorderRelationships,
  updateRelationship,
  updateRelationshipLabel,
} from "@/app/actions/admin"
import { ChoiceSelect } from "@/components/choice-select"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

export type AccountRelationship = {
  id: string
  label: string
  role: "co_primary" | "sub"
  position: number
  used: boolean
}

const ROLES = [
  { value: "co_primary", label: "Co-primary" },
  { value: "sub", label: "Sub" },
]

export function AccountGroupEditor({
  verticalId,
  relationshipLabel,
  relationships,
}: {
  verticalId: string
  relationshipLabel: string
  relationships: AccountRelationship[]
}) {
  const router = useRouter()
  const [heading, setHeading] = useState(relationshipLabel)
  const [label, setLabel] = useState("")
  const [role, setRole] = useState("co_primary")
  const [pending, setPending] = useState(false)
  const ordered = [...relationships].sort((a, b) => a.position - b.position)

  async function run(result: Promise<{ ok: boolean; error?: string }>) {
    const settled = await result
    if (!settled.ok) toast.error(settled.error ?? "Could not save.")
    else router.refresh()
  }

  async function move(index: number, direction: -1 | 1) {
    const nextIndex = index + direction
    if (nextIndex < 0 || nextIndex >= ordered.length) return
    const ids = ordered.map((entry) => entry.id)
    const [moved] = ids.splice(index, 1)
    if (!moved) return
    ids.splice(nextIndex, 0, moved)
    await run(reorderRelationships(verticalId, ids))
  }

  return (
    <div className="space-y-6">
      <form
        className="rounded-xl border bg-card px-5 py-4"
        onSubmit={(event) => {
          event.preventDefault()
          setPending(true)
          void updateRelationshipLabel(verticalId, heading).then((result) => {
            setPending(false)
            if (!result.ok) {
              toast.error(result.error)
              return
            }
            toast.success("Heading saved")
            router.refresh()
          })
        }}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-1.5">
              <Label htmlFor="relationship-label">Heading</Label>
              <InfoNote>
                Accounts in an account group are listed under this heading. Rename it for this vertical.
              </InfoNote>
            </div>
            <Input
              id="relationship-label"
              value={heading}
              maxLength={80}
              onChange={(event) => setHeading(event.target.value)}
            />
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving" : "Save"}
          </Button>
        </div>
      </form>

      <div className="overflow-hidden rounded-xl border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Entry</TableHead>
              <TableHead className="w-48">Role</TableHead>
              <TableHead className="w-28" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {ordered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={3} className="text-muted-foreground">
                  No entries yet. An account group is just its primary account until you add some.
                </TableCell>
              </TableRow>
            ) : (
              ordered.map((entry, index) => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-normal">
                    <Input
                      defaultValue={entry.label}
                      onBlur={(event) => {
                        const next = event.target.value.trim()
                        if (next && next !== entry.label) {
                          void run(updateRelationship(entry.id, verticalId, { label: next }))
                        }
                      }}
                    />
                  </TableCell>
                  <TableCell>
                    <ChoiceSelect
                      value={entry.role}
                      disabled={entry.used}
                      placeholder="Role"
                      options={ROLES}
                      onChange={(value) => {
                        if (value === "co_primary" || value === "sub") {
                          void run(updateRelationship(entry.id, verticalId, { role: value }))
                        }
                      }}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Move ${entry.label} up`}
                        disabled={index === 0}
                        onClick={() => move(index, -1)}
                      >
                        <ChevronUp />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Move ${entry.label} down`}
                        disabled={index === ordered.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        <ChevronDown />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => run(deleteRelationship(entry.id, verticalId))}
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
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault()
          const nextRole = role === "sub" ? "sub" : "co_primary"
          void run(addRelationship(verticalId, label, nextRole)).then(() => {
            setLabel("")
            setRole("co_primary")
          })
        }}
      >
        <div className="min-w-0 flex-1 space-y-2">
          <Label htmlFor="relationship-entry">New entry</Label>
          <Input
            id="relationship-entry"
            value={label}
            maxLength={80}
            placeholder="Child, spouse, passenger"
            onChange={(event) => setLabel(event.target.value)}
          />
        </div>
        <div className="w-full space-y-2 sm:w-48">
          <Label>Role</Label>
          <ChoiceSelect
            value={role}
            placeholder="Role"
            options={ROLES}
            onChange={setRole}
          />
        </div>
        <Button type="submit">Add entry</Button>
      </form>
    </div>
  )
}

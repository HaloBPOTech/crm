"use client"

import { useState } from "react"
import { toast } from "sonner"
import { addLawFirm, deleteLawFirm } from "@/app/actions/signing"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

type LawFirm = { id: string; name: string }
type TemplateRef = { id: string; name: string; lawFirmId: string }

export function LawFirmsEditor({
  verticalId,
  firms,
  templates,
  onChange,
}: {
  verticalId: string
  firms: LawFirm[]
  templates: TemplateRef[]
  onChange: (firms: LawFirm[]) => void
}) {
  const [name, setName] = useState("")
  const [pending, setPending] = useState(false)

  async function onAdd(event: React.FormEvent) {
    event.preventDefault()
    const next = name.trim()
    if (!next) return
    setPending(true)
    const result = await addLawFirm(verticalId, next)
    setPending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    onChange([...firms, result.data])
    setName("")
  }

  async function onDelete(firm: LawFirm) {
    const result = await deleteLawFirm(firm.id, verticalId)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    onChange(firms.filter((item) => item.id !== firm.id))
  }

  return (
    <section className="space-y-4">
      <div className="overflow-hidden rounded-xl border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  Firm
                  <InfoNote>
                    A firm can have many templates. Each template belongs to one firm and one signing template.
                  </InfoNote>
                </span>
              </TableHead>
              <TableHead>Templates</TableHead>
              <TableHead className="w-24" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {firms.length === 0 ? (
              <TableRow>
                <TableCell colSpan={3} className="text-muted-foreground">
                  No law firms yet.
                </TableCell>
              </TableRow>
            ) : (
              firms.map((firm) => {
                const owned = templates.filter((template) => template.lawFirmId === firm.id)
                return (
                  <TableRow key={firm.id}>
                    <TableCell className="font-medium">{firm.name}</TableCell>
                    <TableCell className="whitespace-normal text-muted-foreground">
                      {owned.length > 0
                        ? owned.map((template) => template.name.trim() || "Untitled template").join(", ")
                        : "None"}
                    </TableCell>
                    <TableCell>
                      <Button type="button" variant="ghost" size="sm" onClick={() => void onDelete(firm)}>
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
      <form className="flex flex-col gap-2 sm:max-w-md sm:flex-row" onSubmit={(event) => void onAdd(event)}>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Law firm name"
          className="h-10"
        />
        <Button type="submit" disabled={pending || !name.trim()}>
          Add firm
        </Button>
      </form>
    </section>
  )
}

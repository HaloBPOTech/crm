"use client"

import { useState } from "react"
import { toast } from "sonner"
import { addSigningField, deleteSigningField } from "@/app/actions/signing"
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

type SigningField = { id: string; name: string }

export function SigningFieldsEditor({
  verticalId,
  fields,
  onChange,
}: {
  verticalId: string
  fields: SigningField[]
  onChange: (fields: SigningField[]) => void
}) {
  const [name, setName] = useState("")
  const [pending, setPending] = useState(false)

  async function onAdd(event: React.FormEvent) {
    event.preventDefault()
    const next = name.trim()
    if (!next) return
    setPending(true)
    const result = await addSigningField(verticalId, next)
    setPending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    onChange([...fields, result.data])
    setName("")
  }

  async function onDelete(field: SigningField) {
    const result = await deleteSigningField(field.id, verticalId)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    onChange(fields.filter((item) => item.id !== field.id))
  }

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  Field
                  <InfoNote>
                    SignNow templates for this vertical can only use these field names. A template cannot be saved when it contains any other name.
                  </InfoNote>
                </span>
              </TableHead>
              <TableHead className="w-24" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {fields.length === 0 ? (
              <TableRow>
                <TableCell colSpan={2} className="text-muted-foreground">
                  No allowed fields yet.
                </TableCell>
              </TableRow>
            ) : (
              fields.map((field) => (
                <TableRow key={field.id}>
                  <TableCell className="font-medium">{field.name}</TableCell>
                  <TableCell>
                    <Button type="button" variant="ghost" size="sm" onClick={() => void onDelete(field)}>
                      Remove
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <form className="flex flex-col gap-2 sm:max-w-md sm:flex-row" onSubmit={(event) => void onAdd(event)}>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Field name, such as full_name"
        />
        <Button type="submit" disabled={pending || !name.trim()}>
          Add field
        </Button>
      </form>
    </div>
  )
}

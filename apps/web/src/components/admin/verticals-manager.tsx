"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { createVertical, renameVertical } from "@/app/actions/admin"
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

export type VerticalRow = {
  id: string
  name: string
  statuses: number
  fields: number
  documents: number
  people: number
}

export function VerticalsManager({ verticals }: { verticals: VerticalRow[] }) {
  const router = useRouter()
  const [name, setName] = useState("")
  const [pending, setPending] = useState(false)

  async function onCreate(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    const result = await createVertical(name)
    setPending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setName("")
    router.refresh()
  }

  async function onRename(id: string, nextName: string) {
    const result = await renameVertical(id, nextName)
    if (!result.ok) toast.error(result.error)
    else router.refresh()
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
          Verticals
          <InfoNote>Each vertical owns its statuses, intake, documents, colors, and lists.</InfoNote>
        </h1>
      </div>

      <div className="overflow-hidden rounded-xl border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Statuses</TableHead>
              <TableHead>Fields</TableHead>
              <TableHead>Documents</TableHead>
              <TableHead>People</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {verticals.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground">
                  There are no verticals yet.
                </TableCell>
              </TableRow>
            ) : (
              verticals.map((vertical) => (
                <TableRow key={vertical.id}>
                  <TableCell>
                    <Input
                      defaultValue={vertical.name}
                      className="h-9 font-medium"
                      onBlur={(event) => {
                        if (event.target.value.trim() !== vertical.name) {
                          void onRename(vertical.id, event.target.value)
                        }
                      }}
                    />
                  </TableCell>
                  <TableCell>{vertical.statuses}</TableCell>
                  <TableCell>{vertical.fields}</TableCell>
                  <TableCell>{vertical.documents}</TableCell>
                  <TableCell>{vertical.people}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" render={<Link href={`/admin/verticals/${vertical.id}`} />}>
                      Configure
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={onCreate}>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="New vertical name"
          className="h-10"
        />
        <Button type="submit" disabled={pending}>
          Add vertical
        </Button>
      </form>
    </div>
  )
}

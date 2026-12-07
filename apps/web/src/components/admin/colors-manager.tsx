"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  createVerticalColor,
  deleteVerticalColor,
  updateVerticalColor,
} from "@/app/actions/admin"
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
import type { NamedColor } from "@/components/colors/color-field"

export function ColorsManager({
  verticalId,
  colors,
}: {
  verticalId: string
  colors: NamedColor[]
}) {
  const router = useRouter()
  const [name, setName] = useState("")
  const [hex, setHex] = useState("#1d4ed8")
  const [pending, setPending] = useState(false)

  async function onCreate(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    const result = await createVerticalColor(verticalId, name, hex)
    setPending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setName("")
    router.refresh()
  }

  async function onHex(id: string, color: string) {
    const result = await updateVerticalColor(id, verticalId, color)
    if (!result.ok) toast.error(result.error)
    else router.refresh()
  }

  async function onDelete(id: string) {
    const result = await deleteVerticalColor(id, verticalId)
    if (!result.ok) toast.error(result.error)
    else router.refresh()
  }

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  Color
                  <InfoNote>Named colors for this vertical. Changing one updates every place that uses it.</InfoNote>
                </span>
              </TableHead>
              <TableHead>Name</TableHead>
              <TableHead className="w-24" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {colors.length === 0 ? (
              <TableRow>
                <TableCell colSpan={3} className="text-muted-foreground">
                  No colors yet.
                </TableCell>
              </TableRow>
            ) : (
              colors.map((color) => (
                <TableRow key={color.id}>
                  <TableCell>
                    <input
                      type="color"
                      aria-label={`${color.name} color`}
                      defaultValue={color.color}
                      onBlur={(event) => {
                        if (event.target.value.toLowerCase() !== color.color.toLowerCase()) {
                          void onHex(color.id, event.target.value)
                        }
                      }}
                      className="h-8 w-10 cursor-pointer rounded border bg-background"
                    />
                  </TableCell>
                  <TableCell className="font-medium">{color.name}</TableCell>
                  <TableCell>
                    <Button type="button" variant="ghost" size="sm" onClick={() => onDelete(color.id)}>
                      Remove
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <form className="flex flex-wrap items-center gap-2" onSubmit={onCreate}>
        <input
          type="color"
          aria-label="New color"
          value={hex}
          onChange={(event) => setHex(event.target.value)}
          className="h-10 w-12 cursor-pointer rounded border bg-background"
        />
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="New color name"
          className="h-10 w-48"
          required
        />
        <Button type="submit" disabled={pending}>
          Add color
        </Button>
      </form>
    </div>
  )
}

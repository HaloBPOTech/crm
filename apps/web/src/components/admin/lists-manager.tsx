"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { addListValue, createVerticalList, deleteListValue, deleteVerticalList } from "@/app/actions/admin"
import { InfoNote } from "@/components/info-note"
import { ListValueField } from "@/components/lists/list-value-field"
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

type ListRow = { id: string; name: string }
type ValueRow = { id: string; listId: string; value: string }

export function ListsManager({
  verticalId,
  lists,
  values,
}: {
  verticalId: string
  lists: ListRow[]
  values: ValueRow[]
}) {
  const router = useRouter()
  const [name, setName] = useState("")
  const [pending, setPending] = useState(false)

  async function onCreate(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    const result = await createVerticalList(verticalId, name)
    setPending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setName("")
    router.refresh()
  }

  async function onAdd(listId: string, value: string) {
    const result = await addListValue(listId, verticalId, value)
    if (!result.ok) toast.error(result.error)
    else router.refresh()
  }

  async function onDeleteValue(id: string) {
    const result = await deleteListValue(id, verticalId)
    if (!result.ok) toast.error(result.error)
    else router.refresh()
  }

  async function onDeleteList(id: string) {
    const result = await deleteVerticalList(id, verticalId)
    if (!result.ok) toast.error(result.error)
    else router.refresh()
  }

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-xl border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-40">
                <span className="inline-flex items-center gap-1.5">
                  List
                  <InfoNote>Separate lists for this vertical. Pick a saved value, or type a new one and add it.</InfoNote>
                </span>
              </TableHead>
              <TableHead>Values</TableHead>
              <TableHead className="w-24" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {lists.length === 0 ? (
              <TableRow>
                <TableCell colSpan={3} className="text-muted-foreground">
                  No lists yet.
                </TableCell>
              </TableRow>
            ) : (
              lists.map((list) => {
                const items = values.filter((value) => value.listId === list.id)
                return (
                  <TableRow key={list.id}>
                    <TableCell className="align-top font-medium">{list.name}</TableCell>
                    <TableCell className="whitespace-normal">
                      <div className="space-y-2">
                        {items.length > 0 ? (
                          <ul className="flex flex-wrap gap-1.5">
                            {items.map((item) => (
                              <li key={item.id}>
                                <button
                                  type="button"
                                  className="rounded-full border px-2 py-0.5 text-xs hover:bg-muted"
                                  onClick={() => onDeleteValue(item.id)}
                                  title="Remove value"
                                >
                                  {item.value}
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-sm text-muted-foreground">No values yet.</p>
                        )}
                        <ListValueField
                          values={items.map((item) => item.value)}
                          onAdd={(value) => onAdd(list.id, value)}
                        />
                      </div>
                    </TableCell>
                    <TableCell className="align-top">
                      <Button type="button" variant="ghost" size="sm" onClick={() => onDeleteList(list.id)}>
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
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={onCreate}>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="New list name"
          required
        />
        <Button type="submit" disabled={pending}>
          Add list
        </Button>
      </form>
    </div>
  )
}

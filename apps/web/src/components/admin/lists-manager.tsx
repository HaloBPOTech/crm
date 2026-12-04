"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { addListValue, createVerticalList, deleteListValue, deleteVerticalList } from "@/app/actions/admin"
import { ListValueField } from "@/components/lists/list-value-field"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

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
      <p className="max-w-xl text-sm text-muted-foreground">
        Separate lists for this vertical. Pick a saved value, or type a new one and add it.
      </p>
      {lists.length === 0 ? (
        <p className="text-sm text-muted-foreground">No lists yet.</p>
      ) : (
        lists.map((list) => {
          const items = values.filter((value) => value.listId === list.id)
          return (
            <section key={list.id} className="space-y-3 rounded-xl border bg-background p-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-medium">{list.name}</h2>
                <Button type="button" variant="ghost" size="sm" onClick={() => onDeleteList(list.id)}>
                  Remove list
                </Button>
              </div>
              {items.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                  {items.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        className="rounded-full border px-3 py-1 text-sm hover:bg-muted"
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
              <ListValueField values={items.map((item) => item.value)} onAdd={(value) => onAdd(list.id, value)} />
            </section>
          )
        })
      )}
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={onCreate}>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="New list name"
          className="h-10"
          required
        />
        <Button type="submit" disabled={pending}>
          Add list
        </Button>
      </form>
    </div>
  )
}

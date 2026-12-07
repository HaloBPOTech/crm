"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { addTier, createVerticalColor, deleteTier, renameTier, reorderTiers, setTierColor } from "@/app/actions/admin"
import { ColorField, type NamedColor } from "@/components/colors/color-field"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export function TiersManager({
  verticalId,
  tiers,
  colors,
}: {
  verticalId: string
  tiers: { id: string; name: string; rank: number; colorId: string | null }[]
  colors: NamedColor[]
}) {
  const router = useRouter()
  const [name, setName] = useState("")
  const ordered = [...tiers].sort((a, b) => a.rank - b.rank)

  async function move(index: number, direction: -1 | 1) {
    const nextIndex = index + direction
    if (nextIndex < 0 || nextIndex >= ordered.length) return
    const ids = ordered.map((tier) => tier.id)
    const [moved] = ids.splice(index, 1)
    ids.splice(nextIndex, 0, moved)
    const result = await reorderTiers(ids)
    if (!result.ok) toast.error(result.error)
    else router.refresh()
  }

  async function onRename(id: string, nextName: string) {
    const result = await renameTier(id, nextName)
    if (!result.ok) toast.error(result.error)
    else router.refresh()
  }

  async function onDelete(id: string) {
    const result = await deleteTier(id)
    if (!result.ok) toast.error(result.error)
    else router.refresh()
  }

  async function onAdd(event: React.FormEvent) {
    event.preventDefault()
    const result = await addTier(name)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setName("")
    router.refresh()
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
          Sales tiers
          <InfoNote>
            The top row is the highest rank. Two rows is a manager and a rep. Five rows is a deeper field team. People on a tier see their own accounts and everyone below them.
          </InfoNote>
        </h1>
      </div>

      <ol className="space-y-2">
        {ordered.map((tier, index) => (
          <li
            key={tier.id}
            className="flex flex-col gap-2 rounded-xl border bg-background p-3 sm:flex-row sm:items-center"
          >
            <span className="w-8 text-sm text-muted-foreground">{index + 1}</span>
            <Input
              defaultValue={tier.name}
              className="h-10"
              onBlur={(event) => {
                if (event.target.value.trim() !== tier.name) {
                  void onRename(tier.id, event.target.value)
                }
              }}
            />
            <ColorField
              colors={colors}
              valueId={tier.colorId}
              onPick={async (colorId) => {
                const result = await setTierColor(tier.id, colorId)
                if (!result.ok) toast.error(result.error)
                else router.refresh()
              }}
              onCreate={async (name, color) => {
                const created = await createVerticalColor(verticalId, name, color)
                if (!created.ok) {
                  toast.error(created.error)
                  return false
                }
                const assigned = await setTierColor(tier.id, created.data.id)
                if (!assigned.ok) {
                  toast.error(assigned.error)
                  return false
                }
                router.refresh()
                return true
              }}
            />
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                Up
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={index === ordered.length - 1}
                onClick={() => move(index, 1)}
              >
                Down
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onDelete(tier.id)}
              >
                Remove
              </Button>
            </div>
          </li>
        ))}
      </ol>

      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={onAdd}>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Add a tier at the bottom"
          className="h-10"
        />
        <Button type="submit">Add tier</Button>
      </form>
    </div>
  )
}

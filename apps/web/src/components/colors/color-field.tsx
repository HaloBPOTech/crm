"use client"

import { useState } from "react"
import { Popover } from "@base-ui/react/popover"
import { Check } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

export type NamedColor = { id: string; name: string; color: string }

export function ColorField({
  colors,
  valueId,
  onPick,
  onCreate,
}: {
  colors: NamedColor[]
  valueId: string | null
  onPick: (id: string) => void
  onCreate: (name: string, color: string) => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [hex, setHex] = useState("#1d4ed8")
  const [pending, setPending] = useState(false)
  const current = colors.find((color) => color.id === valueId)

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    const saved = await onCreate(name, hex)
    setPending(false)
    if (!saved) return
    setName("")
    setOpen(false)
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={current ? `Color: ${current.name}` : "Choose a color"}
        className={cn(
          "size-8 shrink-0 rounded-full border border-black/15 shadow-sm outline-none",
          "focus-visible:ring-3 focus-visible:ring-ring/50",
          !current && "bg-muted",
        )}
        style={current ? { backgroundColor: current.color } : undefined}
      />
      <Popover.Portal>
        <Popover.Positioner side="right" align="start" sideOffset={8} className="z-50">
          <Popover.Popup className="w-64 origin-(--transform-origin) rounded-xl bg-popover p-3 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
            <Popover.Title className="px-1 text-sm font-medium">Colors</Popover.Title>
            <Popover.Description className="sr-only">
              Choose a saved color or add a new one.
            </Popover.Description>
            <div className="mt-2 max-h-56 space-y-0.5 overflow-y-auto">
              {colors.length === 0 ? (
                <p className="px-1 py-2 text-xs text-muted-foreground">No colors yet.</p>
              ) : (
                colors.map((color) => {
                  const selected = color.id === valueId
                  return (
                    <button
                      key={color.id}
                      type="button"
                      onClick={() => {
                        onPick(color.id)
                        setOpen(false)
                      }}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-muted",
                        selected && "bg-muted",
                      )}
                    >
                      <span
                        className="size-4 shrink-0 rounded-full border border-black/10"
                        style={{ backgroundColor: color.color }}
                      />
                      <span className="min-w-0 flex-1 truncate">{color.name}</span>
                      {selected ? <Check className="size-3.5 shrink-0" /> : null}
                    </button>
                  )
                })
              )}
            </div>
            <form className="mt-3 space-y-2 border-t pt-3" onSubmit={onSubmit}>
              <p className="px-1 text-xs text-muted-foreground">New color</p>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="New color"
                  value={hex}
                  onChange={(event) => setHex(event.target.value)}
                  className="h-8 w-10 shrink-0 cursor-pointer rounded border bg-background"
                />
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Name"
                  className="h-8"
                  required
                />
              </div>
              <Button type="submit" size="sm" className="w-full" disabled={pending}>
                Save color
              </Button>
            </form>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

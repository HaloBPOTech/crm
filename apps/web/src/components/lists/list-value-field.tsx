"use client"

import { useState } from "react"
import { ChoiceSelect } from "@/components/choice-select"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export function ListValueField({
  values,
  onAdd,
}: {
  values: string[]
  onAdd: (value: string) => Promise<void>
}) {
  const [picked, setPicked] = useState<string | null>(values[0] ?? null)
  const [draft, setDraft] = useState("")
  const [pending, setPending] = useState(false)
  const trimmed = draft.trim()
  const exists = values.some((value) => value.toLowerCase() === trimmed.toLowerCase())

  async function add() {
    if (!trimmed || exists) return
    setPending(true)
    await onAdd(trimmed)
    setPending(false)
    setDraft("")
    setPicked(trimmed)
  }

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <div className="w-full sm:w-56">
        <ChoiceSelect
          value={picked}
          onChange={setPicked}
          placeholder="Choose a value"
          options={values.map((value) => ({ value, label: value }))}
          disabled={values.length === 0}
        />
      </div>
      <Input
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder="Or type a new value"
        className="h-10 sm:w-56"
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault()
            void add()
          }
        }}
      />
      {trimmed && !exists ? (
        <Button type="button" variant="outline" disabled={pending} onClick={() => void add()}>
          Add “{trimmed}”
        </Button>
      ) : null}
    </div>
  )
}

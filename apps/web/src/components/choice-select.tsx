"use client"

import { useState } from "react"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

export function ChoiceSelect({
  value,
  onChange,
  placeholder,
  options,
  disabled,
}: {
  value: string | null
  onChange: (value: string) => void
  placeholder: string
  options: { value: string; label: string }[]
  disabled?: boolean
}) {
  const [query, setQuery] = useState("")
  const current = options.find((option) => option.value === value)?.label
  const searchable = options.length > 8
  const needle = query.trim().toLowerCase()
  const shown = searchable
    ? options.filter(
        (option) =>
          option.value === value ||
          !needle ||
          option.label.toLowerCase().includes(needle),
      )
    : options

  return (
    <Select
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onChange(next)
      }}
      onOpenChange={(open) => {
        if (!open) setQuery("")
      }}
      disabled={disabled}
    >
      <SelectTrigger className="w-full min-w-40">
        <SelectValue placeholder={placeholder}>{current}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {searchable ? (
          <div className="sticky top-0 z-10 bg-popover p-1">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search"
              className="h-8"
              onPointerDown={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            />
          </div>
        ) : null}
        {shown.length === 0 ? (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">No matches.</p>
        ) : (
          shown.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))
        )}
      </SelectContent>
    </Select>
  )
}

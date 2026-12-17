"use client"

import { useEffect, useId, useRef, useState } from "react"
import { resolveAddress, searchAddresses } from "@/app/actions/addresses"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { StatusDot } from "@/components/section-outline"
import { emptyAddress, formatAddress, type StructuredAddress } from "@/lib/addresses/model"

export function AddressInput({
  id,
  label,
  required,
  value,
  disabled,
  error,
  onChange,
}: {
  id: string
  label: string
  required: boolean
  value: StructuredAddress
  disabled: boolean
  error?: string | null
  onChange: (value: StructuredAddress) => void
}) {
  const listId = useId()
  const session = useRef(crypto.randomUUID())
  const formatted = formatAddress(value)
  const [touched, setTouched] = useState(false)
  const [seen, setSeen] = useState(formatted)
  const [held, setHeld] = useState(formatted.length > 0)
  if (formatted !== seen) {
    setSeen(formatted)
    if (!touched && formatted) setHeld(true)
  }
  const locked = held && formatted.length > 0
  const mark = error ? "error" : locked ? "complete" : "pending"
  const sealed = disabled || locked
  const [query, setQuery] = useState("")
  const [result, setResult] = useState<{
    query: string
    suggestions: { id: string; label: string }[]
    notice: string | null
  }>({ query: "", suggestions: [], notice: null })
  const [active, setActive] = useState(0)
  const [pendingQuery, setPendingQuery] = useState<string | null>(null)
  const trimmed = query.trim()
  const suggestions = result.query === trimmed && trimmed.length >= 3 && !disabled ? result.suggestions : []
  const notice = result.query === trimmed ? result.notice : null
  const searching = pendingQuery === trimmed && trimmed.length >= 3 && !disabled

  useEffect(() => {
    if (locked || trimmed.length < 3 || disabled) return
    let cancelled = false
    const handle = window.setTimeout(() => {
      setPendingQuery(trimmed)
      void searchAddresses(trimmed, session.current).then((found) => {
        if (cancelled) return
        setPendingQuery((current) => (current === trimmed ? null : current))
        if (!found.ok) {
          setResult({ query: trimmed, suggestions: [], notice: found.error })
          return
        }
        setResult({ query: trimmed, suggestions: found.suggestions, notice: null })
        setActive(0)
      })
    }, 300)
    return () => {
      cancelled = true
      window.clearTimeout(handle)
    }
  }, [disabled, locked, trimmed])

  function setPart(part: keyof StructuredAddress, next: string) {
    setTouched(true)
    onChange({ ...value, [part]: next })
  }

  function clearSelection() {
    setTouched(true)
    setHeld(false)
    setQuery("")
    setResult({ query: "", suggestions: [], notice: null })
  }

  async function choose(placeId: string) {
    setQuery("")
    setResult({ query: "", suggestions: [], notice: null })
    const resolved = await resolveAddress(placeId, session.current)
    session.current = crypto.randomUUID()
    if (!resolved.ok || !resolved.address) {
      setResult({
        query: "",
        suggestions: [],
        notice: !resolved.ok ? resolved.error : "That address could not be filled in.",
      })
      return
    }
    setHeld(true)
    onChange({ ...emptyAddress(), ...resolved.address })
  }

  return (
    <div id={id} className="space-y-3 sm:col-span-2">
      <Label className="flex items-center gap-2">
        <StatusDot mark={mark} />
        <span>
          {label}
          {required ? " *" : ""}
        </span>
      </Label>
      <div className="relative">
        <Input
          value={locked ? formatted : query}
          disabled={sealed}
          tabIndex={locked ? -1 : undefined}
          placeholder="Search for an address"
          role="combobox"
          aria-expanded={suggestions.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          className={locked ? "pointer-events-none pr-16 select-none" : undefined}
          onChange={(event) => {
            if (locked) return
            setQuery(event.target.value)
          }}
          onKeyDown={(event) => {
            if (locked || suggestions.length === 0) return
            if (event.key === "ArrowDown") {
              event.preventDefault()
              setActive((current) => (current + 1) % suggestions.length)
            } else if (event.key === "ArrowUp") {
              event.preventDefault()
              setActive((current) => (current - 1 + suggestions.length) % suggestions.length)
            } else if (event.key === "Enter") {
              event.preventDefault()
              const suggestion = suggestions[active]
              if (suggestion) void choose(suggestion.id)
            } else if (event.key === "Escape") {
              setResult((current) => ({ ...current, suggestions: [] }))
            }
          }}
        />
        {locked && !disabled ? (
          <button
            type="button"
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-background hover:text-foreground"
            onClick={clearSelection}
          >
            Clear
          </button>
        ) : null}
        {!locked && suggestions.length > 0 ? (
          <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border bg-background py-1">
            {suggestions.map((suggestion, index) => (
              <li key={suggestion.id} role="option" aria-selected={index === active}>
                <button
                  type="button"
                  className={`w-full px-3 py-2 text-left text-sm ${index === active ? "bg-muted" : ""}`}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => void choose(suggestion.id)}
                >
                  {suggestion.label}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {searching ? <p className="text-xs text-muted-foreground">Searching…</p> : null}
      {notice ? <p className="text-sm text-muted-foreground">{notice}</p> : null}
      <div className="grid gap-3 rounded-lg bg-muted/45 py-3 pr-3 pl-4 sm:ml-6 sm:grid-cols-2">
        <Field label="Street" value={value.addressLine1} disabled={sealed} onChange={(next) => setPart("addressLine1", next)} />
        <Field label="Unit" value={value.addressLine2} disabled={sealed} onChange={(next) => setPart("addressLine2", next)} />
        <Field label="City" value={value.city} disabled={sealed} onChange={(next) => setPart("city", next)} />
        <Field label="State" value={value.state} disabled={sealed} onChange={(next) => setPart("state", next)} />
        <Field label="Postal code" value={value.postalCode} disabled={sealed} onChange={(next) => setPart("postalCode", next)} />
        <Field label="Country" value={value.countryCode} disabled={sealed} onChange={(next) => setPart("countryCode", next)} />
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  )
}

function Field({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <Input value={value} disabled={disabled} className="h-10" onChange={(event) => onChange(event.target.value)} />
    </div>
  )
}

"use client"

import { useState } from "react"
import { AddressInput } from "@/components/accounts/address-input"
import { fieldMark } from "@/components/accounts/intake-diff"
import { emptyAddress, type StructuredAddress } from "@/lib/addresses/model"
import { ChoiceSelect } from "@/components/choice-select"
import { StatusDot } from "@/components/section-outline"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { asOptions, type IntakeDraft } from "@/lib/crm"
import type { FieldType, Json } from "@/lib/database.types"

export type IntakeField = {
  id: string
  section_id: string
  key: string
  label: string
  field_type: FieldType
  required: boolean
  multiple: boolean
  options: Json
  position: number
}

export function FieldControl({
  field,
  value,
  address,
  disabled,
  error,
  anchorId,
  onChange,
  onAddress,
}: {
  field: IntakeField
  value: IntakeDraft[string] | undefined
  address?: StructuredAddress
  disabled: boolean
  error?: string | null
  anchorId?: string
  onChange: (value: IntakeDraft[string]) => void
  onAddress?: (value: StructuredAddress) => void
}) {
  const [localAddress, setLocalAddress] = useState(emptyAddress)
  if (field.field_type === "address") {
    return (
      <AddressInput
        id={anchorId ?? field.id}
        label={field.label}
        required={field.required}
        value={address ?? localAddress}
        disabled={disabled}
        error={error}
        onChange={onAddress ?? setLocalAddress}
      />
    )
  }
  const wide =
    field.field_type === "textarea" || (field.field_type === "select" && field.multiple)
  const text = typeof value === "string" ? value : ""
  const selected = Array.isArray(value) ? value : []
  const options = asOptions(field.options)
  const mark = fieldMark(value, error)

  return (
    <div id={anchorId} className={wide ? "space-y-2 sm:col-span-2" : "space-y-2"}>
      {field.field_type === "select" && field.multiple ? (
        <>
          <Label className="flex items-center gap-2">
            <StatusDot mark={mark} />
            <span>
              {field.label}
              {field.required ? " *" : ""}
            </span>
          </Label>
          {options.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No choices yet. Add them on the vertical.
            </p>
          ) : (
            <ChoiceList
              options={options}
              selected={selected}
              disabled={disabled}
              onChange={onChange}
            />
          )}
        </>
      ) : (
        <>
          <Label htmlFor={field.id} className="flex items-center gap-2">
            <StatusDot mark={mark} />
            <span>
              {field.label}
              {field.required ? " *" : ""}
            </span>
          </Label>
          {field.field_type === "textarea" ? (
            <Textarea
              id={field.id}
              value={text}
              disabled={disabled}
              rows={4}
              aria-invalid={Boolean(error)}
              onChange={(event) => onChange(event.target.value)}
            />
          ) : field.field_type === "select" ? (
            <ChoiceSelect
              value={text || null}
              disabled={disabled}
              placeholder="Choose"
              onChange={onChange}
              options={options.map((option) => ({
                value: option,
                label: option,
              }))}
            />
          ) : field.field_type === "boolean" ? (
            <ChoiceSelect
              value={booleanChoice(value)}
              disabled={disabled}
              placeholder="Choose"
              onChange={(next) => onChange(next === "yes")}
              options={[
                { value: "yes", label: "Yes" },
                { value: "no", label: "No" },
              ]}
            />
          ) : (
            <Input
              id={field.id}
              value={text}
              disabled={disabled}
              type={inputType(field.field_type)}
              aria-invalid={Boolean(error)}
              className="h-10"
              onChange={(event) => onChange(event.target.value)}
            />
          )}
        </>
      )}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  )
}

function ChoiceList({
  options,
  selected,
  disabled,
  onChange,
}: {
  options: string[]
  selected: string[]
  disabled: boolean
  onChange: (value: string[]) => void
}) {
  const [query, setQuery] = useState("")
  const long = options.length > 8
  const needle = query.trim().toLowerCase()
  const visible = long
    ? options.filter((option) => !needle || option.toLowerCase().includes(needle))
    : options

  return (
    <div className="rounded-lg border">
      {selected.length > 0 ? (
        <p className="border-b px-3 py-2 text-xs text-muted-foreground">{selected.join(", ")}</p>
      ) : null}
      {long ? (
        <div className="border-b p-2">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search"
            className="h-8"
          />
        </div>
      ) : null}
      <div className={long ? "max-h-60 space-y-2 overflow-y-auto px-3 py-2" : "space-y-2 px-3 py-2"}>
        {visible.length === 0 ? (
          <p className="text-sm text-muted-foreground">No matches.</p>
        ) : (
          visible.map((option) => (
            <label key={option} className="flex items-center gap-3 text-sm">
              <Checkbox
                checked={selected.includes(option)}
                disabled={disabled}
                onCheckedChange={(checked) => {
                  const next =
                    checked === true
                      ? [...selected, option]
                      : selected.filter((item) => item !== option)
                  onChange(next)
                }}
              />
              <span>{option}</span>
            </label>
          ))
        )}
      </div>
    </div>
  )
}

function booleanChoice(value: IntakeDraft[string] | undefined) {
  if (value === true) return "yes"
  if (value === false) return "no"
  if (typeof value !== "string") return null
  const normalized = value.trim().toLowerCase()
  if (["true", "yes", "y", "1"].includes(normalized)) return "yes"
  if (["false", "no", "n", "0"].includes(normalized)) return "no"
  return null
}

function inputType(fieldType: FieldType) {
  if (fieldType === "phone") return "tel"
  if (fieldType === "email") return "email"
  if (fieldType === "number") return "number"
  if (fieldType === "date") return "date"
  return "text"
}

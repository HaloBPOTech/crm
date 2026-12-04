"use client"

import { ChoiceSelect } from "@/components/choice-select"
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
  disabled,
  error,
  onChange,
}: {
  field: IntakeField
  value: IntakeDraft[string] | undefined
  disabled: boolean
  error?: string | null
  onChange: (value: IntakeDraft[string]) => void
}) {
  const wide =
    field.field_type === "textarea" ||
    field.field_type === "boolean" ||
    (field.field_type === "select" && field.multiple)
  const text = typeof value === "string" ? value : ""
  const selected = Array.isArray(value) ? value : []
  const options = asOptions(field.options)

  return (
    <div className={wide ? "space-y-2 sm:col-span-2" : "space-y-2"}>
      {field.field_type === "boolean" ? (
        <label className="flex items-center gap-3 text-sm">
          <Checkbox
            checked={value === true}
            disabled={disabled}
            onCheckedChange={(checked) => onChange(checked === true)}
          />
          <span>
            {field.label}
            {field.required ? " *" : ""}
          </span>
        </label>
      ) : field.field_type === "select" && field.multiple ? (
        <>
          <Label>
            {field.label}
            {field.required ? " *" : ""}
          </Label>
          {options.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No choices yet. Add them on the vertical.
            </p>
          ) : (
            <div className="space-y-2 rounded-lg border px-3 py-2">
              {options.map((option) => (
                <label key={option} className="flex items-center gap-3 text-sm">
                  <Checkbox
                    checked={selected.includes(option)}
                    disabled={disabled}
                    onCheckedChange={(checked) => {
                      const next = checked === true
                        ? [...selected, option]
                        : selected.filter((item) => item !== option)
                      onChange(next)
                    }}
                  />
                  <span>{option}</span>
                </label>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <Label htmlFor={field.id}>
            {field.label}
            {field.required ? " *" : ""}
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

function inputType(fieldType: FieldType) {
  if (fieldType === "phone") return "tel"
  if (fieldType === "email") return "email"
  if (fieldType === "number") return "number"
  if (fieldType === "date") return "date"
  return "text"
}

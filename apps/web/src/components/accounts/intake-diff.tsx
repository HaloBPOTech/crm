"use client"

import { useState } from "react"
import { ChoiceSelect } from "@/components/choice-select"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { IntakeDraft, IntakeValue } from "@/lib/crm"
import type { IntakeField } from "@/components/accounts/field-control"

type Section = { id: string; title: string }

export function filledAnswer(value: IntakeValue | undefined) {
  if (typeof value === "boolean") return true
  if (typeof value === "string") return value.trim().length > 0
  if (Array.isArray(value)) return value.length > 0
  return false
}

export function orphanAnswers(draft: IntakeDraft, fields: IntakeField[]) {
  const keys = new Set(fields.map((field) => field.key))
  return Object.entries(draft).filter(
    (entry): entry is [string, IntakeValue] => !keys.has(entry[0]) && filledAnswer(entry[1]),
  )
}

export type FieldMark = "pending" | "complete" | "error"

export function fieldMark(value: IntakeValue | undefined, error?: string | null): FieldMark {
  if (error) return "error"
  return filledAnswer(value) ? "complete" : "pending"
}

export function IntakeDiff({
  accountId,
  canEdit,
  draft,
  sections,
  fields,
  onMove,
}: {
  accountId: string
  canEdit: boolean
  draft: IntakeDraft
  sections: Section[]
  fields: IntakeField[]
  onMove: (fromKey: string, toKey: string, value: IntakeValue) => void
}) {
  const orphans = orphanAnswers(draft, fields)
  const [dismissedFor, setDismissedFor] = useState<string | null>(null)
  const dialogOpen = orphans.length > 0 && dismissedFor !== accountId

  return (
    <>
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) setDismissedFor(accountId)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Answers not on this form</DialogTitle>
            <DialogDescription>
              These were saved under a field the form no longer shows. Move each one onto a field that is on the form now.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[50svh] space-y-4 overflow-y-auto pr-1">
            {orphans.map(([key, value]) => (
              <OrphanRow
                key={key}
                answerKey={key}
                value={value}
                canEdit={canEdit}
                draft={draft}
                sections={sections}
                fields={fields}
                onMove={onMove}
              />
            ))}
          </div>
        </DialogContent>
      </Dialog>
      {orphans.length > 0 && !dialogOpen ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
          <p className="text-sm">
            {orphans.length} saved {orphans.length === 1 ? "answer is" : "answers are"} not on this form.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => setDismissedFor(null)}>
            Review
          </Button>
        </div>
      ) : null}
    </>
  )
}

function OrphanRow({
  answerKey,
  value,
  canEdit,
  draft,
  sections,
  fields,
  onMove,
}: {
  answerKey: string
  value: IntakeValue
  canEdit: boolean
  draft: IntakeDraft
  sections: Section[]
  fields: IntakeField[]
  onMove: (fromKey: string, toKey: string, value: IntakeValue) => void
}) {
  const [targetKey, setTargetKey] = useState<string | null>(null)
  const target = fields.find((field) => field.key === targetKey)
  const occupied = target ? filledAnswer(draft[target.key]) : false
  const sectionName = new Map(sections.map((section) => [section.id, section.title]))

  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div>
        <p className="font-medium capitalize">{answerKey.replace(/_/g, " ")}</p>
        <p className="text-sm text-muted-foreground">{formatValue(value)}</p>
      </div>
      <ChoiceSelect
        value={targetKey}
        onChange={setTargetKey}
        placeholder="Move onto a field"
        disabled={!canEdit}
        options={fields.map((field) => ({
          value: field.key,
          label: `${sectionName.get(field.section_id) || "Section"} · ${field.label}`,
        }))}
      />
      <Button
        type="button"
        size="sm"
        disabled={!canEdit || !target}
        onClick={() => {
          if (!target) return
          onMove(answerKey, target.key, placeValue(target, value))
        }}
      >
        {occupied ? "Replace that field" : "Move answer"}
      </Button>
    </div>
  )
}

function formatValue(value: IntakeValue) {
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (Array.isArray(value)) return value.join(", ")
  return value
}

function placeValue(field: IntakeField, value: IntakeValue): IntakeValue {
  if (field.field_type === "boolean") {
    if (typeof value === "boolean") return value
    if (typeof value === "string") return /^(y|yes|true|1)$/i.test(value.trim())
    return false
  }
  if (field.field_type === "select" && field.multiple) {
    if (Array.isArray(value)) return value
    if (typeof value === "string" && value.trim()) return [value.trim()]
    return []
  }
  if (Array.isArray(value)) return value.join(", ")
  if (typeof value === "boolean") return value ? "Yes" : "No"
  return value
}

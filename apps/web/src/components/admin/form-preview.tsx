"use client"

import { useState } from "react"
import { FieldControl, type IntakeField } from "@/components/accounts/field-control"
import { ChoiceSelect } from "@/components/choice-select"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import type { IntakeDraft } from "@/lib/crm"

type PreviewField = IntakeField & { on_draft: boolean; draft_required: boolean }

export function FormPreview({
  verticalName,
  sections,
  fields,
  statuses,
}: {
  verticalName: string
  sections: { id: string; title: string; position: number }[]
  fields: PreviewField[]
  statuses: { id: string; label: string; position: number }[]
}) {
  const [open, setOpen] = useState(false)
  const [stage, setStage] = useState<"draft" | "account">("draft")
  const [intake, setIntake] = useState<IntakeDraft>({})
  const [statusId, setStatusId] = useState<string | null>(null)
  const orderedSections = [...sections].sort((a, b) => a.position - b.position)
  const orderedStatuses = [...statuses].sort((a, b) => a.position - b.position)
  const visibleFields =
    stage === "draft" ? fields.filter((field) => field.on_draft) : fields
  const visibleSections = orderedSections.filter((section) =>
    visibleFields.some((field) => field.section_id === section.id),
  )

  function close(next: boolean) {
    setOpen(next)
    if (!next) {
      setIntake({})
      setStatusId(null)
      setStage("draft")
    }
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Preview
      </Button>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent className="flex max-h-[min(90dvh,52rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
          <DialogHeader className="border-b px-4 py-4 pr-12">
            <DialogTitle>{verticalName}</DialogTitle>
            <DialogDescription>
              This is the form as it is now. Nothing you type here is saved.
            </DialogDescription>
            <div className="flex gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant={stage === "draft" ? "default" : "outline"}
                onClick={() => setStage("draft")}
              >
                Draft
              </Button>
              <Button
                type="button"
                size="sm"
                variant={stage === "account" ? "default" : "outline"}
                onClick={() => setStage("account")}
              >
                Full account
              </Button>
            </div>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
            <Card>
              <CardHeader>
                <CardTitle>Status</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="max-w-sm space-y-2">
                  <Label>Status</Label>
                  <ChoiceSelect
                    value={statusId}
                    onChange={setStatusId}
                    placeholder="Status"
                    options={orderedStatuses.map((status) => ({
                      value: status.id,
                      label: status.label,
                    }))}
                  />
                </div>
              </CardContent>
            </Card>
            {visibleSections.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {stage === "draft"
                  ? "No fields are on the draft yet."
                  : "This vertical has no intake fields yet."}
              </p>
            ) : (
              visibleSections.map((section) => {
                const sectionFields = visibleFields
                  .filter((field) => field.section_id === section.id)
                  .sort((a, b) => a.position - b.position)
                return (
                  <Card key={section.id}>
                    <CardHeader>
                      <CardTitle>{section.title}</CardTitle>
                    </CardHeader>
                    <CardContent className="grid gap-4 sm:grid-cols-2">
                      {sectionFields.map((field) => (
                        <FieldControl
                          key={field.id}
                          field={{
                            ...field,
                            required: stage === "draft" ? field.draft_required : field.required,
                          }}
                          value={intake[field.key]}
                          disabled={false}
                          onChange={(value) =>
                            setIntake((current) => ({
                              ...current,
                              [field.key]: value,
                            }))
                          }
                        />
                      ))}
                    </CardContent>
                  </Card>
                )
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

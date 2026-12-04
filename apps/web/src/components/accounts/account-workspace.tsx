"use client"

import Link from "next/link"
import { useEffect, useRef } from "react"
import { toast } from "sonner"
import { saveAccount } from "@/app/actions/accounts"
import { DocumentsPanel } from "@/components/accounts/documents-panel"
import { FieldControl, type IntakeField } from "@/components/accounts/field-control"
import { ChoiceSelect } from "@/components/choice-select"
import { Label } from "@/components/ui/label"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { accountDisplayName, type IntakeDraft } from "@/lib/crm"
import { useWorkspace } from "@/stores/workspace"

type Field = IntakeField

type Section = {
  id: string
  title: string
  position: number
}

export function AccountWorkspace({
  canEdit,
  account,
  sections,
  fields,
  statuses,
  people,
  documentTypes,
  files,
}: {
  canEdit: boolean
  account: {
    id: string
    full_name: string
    intake: IntakeDraft
    status_id: string | null
    assignee_id: string | null
  }
  sections: Section[]
  fields: Field[]
  statuses: { id: string; label: string }[]
  people: { id: string; full_name: string; role: string }[]
  documentTypes: { id: string; label: string; required: boolean }[]
  files: {
    id: string
    document_type_id: string | null
    file_name: string
    created_at: string
  }[]
}) {
  const loadAccount = useWorkspace((state) => state.loadAccount)
  const draft = useWorkspace((state) => state.draft)
  const statusId = useWorkspace((state) => state.statusId)
  const assigneeId = useWorkspace((state) => state.assigneeId)
  const dirty = useWorkspace((state) => state.dirty)
  const saveState = useWorkspace((state) => state.saveState)
  const setField = useWorkspace((state) => state.setField)
  const setStatusId = useWorkspace((state) => state.setStatusId)
  const setAssigneeId = useWorkspace((state) => state.setAssigneeId)
  const loadedId = useRef<string | null>(null)

  useEffect(() => {
    if (loadedId.current === account.id) return
    loadedId.current = account.id
    loadAccount({
      id: account.id,
      intake: account.intake,
      statusId: account.status_id,
      assigneeId: account.assignee_id,
    })
  }, [account, loadAccount])

  useEffect(() => {
    if (!dirty || !canEdit) return
    const handle = window.setTimeout(async () => {
      const current = useWorkspace.getState()
      if (!current.accountId || !current.dirty) return
      current.markSaving()
      const result = await saveAccount({
        id: current.accountId,
        intake: current.draft,
        statusId: current.statusId,
        assigneeId: current.assigneeId,
      })
      const latest = useWorkspace.getState()
      if (latest.accountId !== current.accountId) return
      if (!result.ok) {
        latest.markError()
        toast.error(result.error)
        return
      }
      latest.markSaved({
        draft: current.draft,
        statusId: current.statusId,
        assigneeId: current.assigneeId,
      })
    }, 700)
    return () => window.clearTimeout(handle)
  }, [assigneeId, canEdit, dirty, draft, statusId])

  const name = accountDisplayName(draft, account.full_name || "Account")

  const assignees = people.filter(
    (person) => person.role === "sales" || person.role === "admin" || person.role === "super_admin",
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <Link
            href="/accounts"
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            Accounts
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{name}</h1>
          <p className="text-sm text-muted-foreground">
            {saveState === "saving"
              ? "Saving…"
              : saveState === "error"
                ? "Could not save. Keep typing to try again."
                : saveState === "saved"
                  ? "Saved"
                  : "Edits save automatically"}
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>Status</Label>
            <ChoiceSelect
              value={statusId}
              onChange={setStatusId}
              placeholder="Status"
              disabled={!canEdit}
              options={statuses.map((status) => ({
                value: status.id,
                label: status.label,
              }))}
            />
          </div>
          <div className="space-y-2">
            <Label>Assigned to</Label>
            <ChoiceSelect
              value={assigneeId}
              onChange={setAssigneeId}
              placeholder="Assignee"
              disabled={!canEdit}
              options={assignees.map((person) => ({
                value: person.id,
                label: person.full_name,
              }))}
            />
          </div>
        </div>
      </div>

      {sections.map((section) => {
        const sectionFields = fields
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
                  field={field}
                  value={draft[field.key]}
                  disabled={!canEdit}
                  onChange={(value) => setField(field.key, value)}
                />
              ))}
            </CardContent>
          </Card>
        )
      })}

      <DocumentsPanel
        accountId={account.id}
        canEdit={canEdit}
        documentTypes={documentTypes}
        files={files}
      />
    </div>
  )
}

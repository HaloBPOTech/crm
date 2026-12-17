"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { confirmDraft, discardDraft, saveDraft } from "@/app/actions/accounts"
import { FieldControl, type IntakeField } from "@/components/accounts/field-control"
import { ChoiceSelect } from "@/components/choice-select"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { emptyAddress, type StructuredAddress, type StoredAddress } from "@/lib/addresses/model"
import {
  accountDisplayName,
  draftProblems,
  type IntakeDraft,
} from "@/lib/crm"

export function DraftForm({
  canEdit,
  draft,
  sections,
  fields,
  statuses,
  addresses: savedAddresses,
}: {
  canEdit: boolean
  draft: {
    id: string
    intake: IntakeDraft
    status_id: string | null
  }
  sections: { id: string; title: string; position: number }[]
  fields: IntakeField[]
  statuses: { id: string; label: string }[]
  addresses: Record<string, StoredAddress>
}) {
  const router = useRouter()
  const [intake, setIntake] = useState(draft.intake)
  const [addresses, setAddresses] = useState<Record<string, StructuredAddress>>(() =>
    Object.fromEntries(
      Object.entries(savedAddresses).map(([key, value]) => [
        key,
        {
          addressLine1: value.addressLine1,
          addressLine2: value.addressLine2,
          city: value.city,
          state: value.state,
          postalCode: value.postalCode,
          countryCode: value.countryCode,
        },
      ]),
    ),
  )
  const [statusId, setStatusId] = useState(draft.status_id)
  const [dirty, setDirty] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const problems = draftProblems(
    fields.map((field) => ({
      key: field.key,
      label: field.label,
      required: field.required,
      fieldType: field.field_type,
    })),
    intake,
    addresses,
  )
  const name = accountDisplayName(intake, "New account")

  useEffect(() => {
    if (!dirty || !canEdit) return
    const handle = window.setTimeout(async () => {
      const result = await saveDraft({ id: draft.id, intake, statusId, addresses })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      setDirty(false)
    }, 700)
    return () => window.clearTimeout(handle)
  }, [addresses, canEdit, dirty, draft.id, intake, statusId])

  function errorFor(key: string) {
    const problem = problems.find((item) => item.key === key)
    if (!problem) return null
    const field = fields.find((item) => item.key === key)
    if (field?.field_type === "address") {
      const address = addresses[key]
      const started = Boolean(
        address &&
          (address.addressLine1 || address.addressLine2 || address.city || address.state || address.postalCode),
      )
      return attempted || started ? problem.message : null
    }
    const value = intake[key]
    const started = typeof value === "string" && value.length > 0
    return attempted || started ? problem.message : null
  }

  async function onConfirm() {
    setAttempted(true)
    if (problems.length > 0 || !canEdit) return
    setConfirming(true)
    const saved = await saveDraft({ id: draft.id, intake, statusId, addresses })
    if (!saved.ok) {
      setConfirming(false)
      toast.error(saved.error)
      return
    }
    const result = await confirmDraft(draft.id)
    if (!result.ok) {
      setConfirming(false)
      toast.error(result.error)
      return
    }
    router.push(`/accounts/${result.data.id}`)
  }

  async function onDiscard() {
    const result = await discardDraft(draft.id)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    router.push("/accounts")
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-1">
        <Link
          href="/accounts"
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          Accounts
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{name}</h1>
        <p className="text-sm text-muted-foreground">
          These are the basics for this vertical. Confirm the draft to open the
          full account.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Status</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="max-w-sm space-y-2">
            <Label>Status</Label>
            <ChoiceSelect
              value={statusId}
              onChange={(value) => {
                setStatusId(value)
                setDirty(true)
              }}
              placeholder="Status"
              disabled={!canEdit}
              options={statuses.map((status) => ({
                value: status.id,
                label: status.label,
              }))}
            />
          </div>
        </CardContent>
      </Card>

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
                  value={intake[field.key]}
                  address={addresses[field.key] ?? emptyAddress()}
                  disabled={!canEdit}
                  error={errorFor(field.key)}
                  onChange={(value) => {
                    setIntake((current) => ({ ...current, [field.key]: value }))
                    setDirty(true)
                  }}
                  onAddress={(value) => {
                    setAddresses((current) => ({ ...current, [field.key]: value }))
                    setDirty(true)
                  }}
                />
              ))}
            </CardContent>
          </Card>
        )
      })}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {problems.length > 0
            ? "Fill in the required fields to confirm this draft."
            : "Ready to open the account."}
        </p>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onDiscard} disabled={!canEdit || confirming}>
            Discard
          </Button>
          <Button onClick={onConfirm} disabled={!canEdit || confirming || problems.length > 0}>
            {confirming ? "Confirming…" : "Confirm draft"}
          </Button>
        </div>
      </div>
    </div>
  )
}

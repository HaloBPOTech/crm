"use client"

import { useEffect, useRef, useState } from "react"
import { confirmFormView, saveFormView } from "@/app/actions/form-view"
import { FieldControl, type IntakeField } from "@/components/accounts/field-control"
import { Button } from "@/components/ui/button"
import { emptyAddress, type StructuredAddress } from "@/lib/addresses/model"
import type { FormAccessView } from "@/lib/api/form-access"
import type { FormConfirmReport } from "@/lib/api/form-report"
import { asIntake, type IntakeDraft } from "@/lib/crm"

export function FormView({
  form,
  mode,
  apiKey,
  identifier,
  accountId,
}: {
  form: FormAccessView
  mode: "full" | "confirm"
  apiKey: string
  identifier: string
  accountId: string
}) {
  const [sections, setSections] = useState(form.sections)
  const [fullName, setFullName] = useState(form.fullName)
  const [fields, setFields] = useState<IntakeDraft>(() => asIntake(form.fields))
  const [addresses, setAddresses] = useState<Record<string, StructuredAddress>>(form.addresses)
  const [dirty, setDirty] = useState(false)
  const [status, setStatus] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [confirming, setConfirming] = useState(false)
  const [report, setReport] = useState<FormConfirmReport | null>(null)
  const hold = useRef(false)
  const saving = useRef<Promise<void> | null>(null)
  const draft = useRef({ fields, addresses })
  draft.current = { fields, addresses }

  useEffect(() => {
    if (!dirty || hold.current) return
    const snapshot = draft.current
    const handle = window.setTimeout(() => {
      void persist(snapshot)
    }, 700)
    return () => window.clearTimeout(handle)
  }, [addresses, dirty, fields])

  async function persist(snapshot: { fields: IntakeDraft; addresses: Record<string, StructuredAddress> }) {
    if (hold.current) return
    const run = saveSnapshot(snapshot)
    saving.current = run
    await run
    if (saving.current === run) saving.current = null
  }

  async function saveSnapshot(snapshot: { fields: IntakeDraft; addresses: Record<string, StructuredAddress> }) {
    setStatus("Saving…")
    const result = await saveFormView({
      apiKey,
      identifier,
      accountId,
      fields: snapshot.fields,
      addresses: snapshot.addresses,
    })
    if (hold.current) return
    if (serialize(draft.current) !== serialize(snapshot)) {
      setDirty(true)
      return
    }
    if (!result.ok) {
      setStatus(result.message)
      setErrors(fieldErrors(result.fields))
      return
    }
    setErrors({})
    setDirty(false)
    setStatus("Saved")
    setFullName(result.form.fullName)
  }

  function changeField(key: string, value: IntakeDraft[string]) {
    setFields((current) => ({ ...current, [key]: value }))
    setDirty(true)
    setStatus("")
  }

  function changeAddress(key: string, value: StructuredAddress) {
    setAddresses((current) => ({ ...current, [key]: value }))
    setDirty(true)
    setStatus("")
  }

  async function confirm() {
    if (confirming) return
    hold.current = true
    setConfirming(true)
    setStatus("Saving…")
    if (saving.current) await saving.current
    const current = draft.current
    const result = await confirmFormView({
      apiKey,
      identifier,
      accountId,
      fields: current.fields,
      addresses: current.addresses,
    })
    hold.current = false
    setConfirming(false)
    if (!result.ok) {
      setStatus(result.message)
      setErrors(fieldErrors(result.fields))
      setDirty(true)
      return
    }
    setSections(result.form.sections)
    setFullName(result.form.fullName)
    setFields(asIntake(result.form.fields))
    setAddresses(result.form.addresses)
    setDirty(false)
    setStatus("Saved")
    setReport(result.report)
    setErrors(Object.fromEntries(result.report.missing.map((item) => [item.key, item.message])))
  }

  const ordered = sections.slice().sort((a, b) => a.position - b.position || a.title.localeCompare(b.title))

  return (
    <main className={`mx-auto w-full max-w-3xl space-y-6 px-4 py-8 ${mode === "confirm" ? "pb-24" : ""}`}>
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground">{mode === "confirm" ? "Confirm form" : "Form"}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{fullName || "Account"}</h1>
        <p className="text-sm text-muted-foreground">{status || "Edits save automatically."}</p>
      </header>
      {ordered.map((section) => (
        <section key={section.id} className="rounded-xl border bg-card">
          <h2 className="border-b px-4 py-3 text-base font-medium">{section.title}</h2>
          <div className="grid gap-4 p-4 sm:grid-cols-2">
            {section.fields
              .slice()
              .sort((a, b) => a.position - b.position || a.key.localeCompare(b.key))
              .map((field) => (
                <FieldControl
                  key={field.id}
                  field={asField(section.id, field)}
                  value={fields[field.key]}
                  address={addresses[field.key] ?? emptyAddress()}
                  disabled={confirming}
                  error={errors[field.key]}
                  onChange={(value) => changeField(field.key, value)}
                  onAddress={(value) => changeAddress(field.key, value)}
                />
              ))}
          </div>
        </section>
      ))}
      {mode === "confirm" && report ? <ConfirmReport report={report} /> : null}
      {mode === "confirm" ? (
        <div className="sticky bottom-0 -mx-4 border-t bg-background/95 px-4 py-3 backdrop-blur">
          <Button type="button" className="w-full" disabled={confirming} onClick={() => void confirm()}>
            {confirming ? "Syncing…" : "Sync and confirm"}
          </Button>
        </div>
      ) : null}
    </main>
  )
}

function ConfirmReport({ report }: { report: FormConfirmReport }) {
  return (
    <section id="form-confirm-report" className="space-y-3 rounded-xl border bg-card p-4">
      <div className="space-y-1">
        <h2 className="text-base font-medium">{report.title}</h2>
        <p className="text-sm text-muted-foreground">{report.summary}</p>
        {report.syncNote !== report.summary ? <p className="text-sm">{report.syncNote}</p> : null}
      </div>
      {report.missing.length > 0 ? (
        <ReportList title={`Missing (${report.missing.length})`} rows={report.missing.map((item) => item.message)} />
      ) : null}
      {report.written.length > 0 ? (
        <ReportList
          title={`Written (${report.written.length})`}
          rows={report.written.map((item) => `${item.label}: ${item.value}`)}
        />
      ) : null}
      {report.skipped.length > 0 ? (
        <ReportList
          title={`Skipped (${report.skipped.length})`}
          rows={report.skipped.map((item) => `${item.label} ${item.reason}`)}
        />
      ) : null}
    </section>
  )
}

function ReportList({ title, rows }: { title: string; rows: string[] }) {
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-medium">{title}</h3>
      <ul className="max-h-48 space-y-1 overflow-y-auto text-sm text-muted-foreground">
        {rows.map((row) => (
          <li key={row} className="break-words">
            {row}
          </li>
        ))}
      </ul>
    </div>
  )
}

function asField(sectionId: string, field: FormAccessView["sections"][number]["fields"][number]): IntakeField {
  return {
    id: field.id,
    section_id: sectionId,
    key: field.key,
    label: field.label,
    field_type: field.fieldType,
    required: field.required,
    multiple: field.multiple,
    options: field.options,
    position: field.position,
  }
}

function fieldErrors(fields: { field: string; message: string }[]) {
  const errors: Record<string, string> = {}
  for (const field of fields) {
    const key = field.field.replace(/^fields\./, "").replace(/^addresses\./, "").split(".")[0] ?? ""
    if (key && !errors[key]) errors[key] = field.message
  }
  return errors
}

function serialize(value: { fields: IntakeDraft; addresses: Record<string, StructuredAddress> }) {
  return JSON.stringify(value)
}

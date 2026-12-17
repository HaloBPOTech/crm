"use client"

import { Children, type ReactNode } from "react"
import type { SignatureRequestRow } from "@/components/accounts/signatures-panel"
import { LocationMap } from "@/components/accounts/location-map"
import { effectiveMin, type AccountMediaFile, type DefinedMedia, type FileAssignment } from "@/lib/media"
import { chargeStatusLabel, formatDollars, formatDueOn, type AccountCharge } from "@/lib/payments/money"
import { signingMethodLabel } from "@/lib/signing/method"

type SectionProgress = { id: string; title: string; percent: number }

function agreementState(request: SignatureRequestRow | null) {
  if (!request || request.status === "flushed" || request.status === "superseded") return "Not released"
  if (request.status === "signed") return "Signed"
  if (request.status === "failed") return "Failed"
  if (request.status === "pending" || request.status === "creating") {
    return `Awaiting signature · ${signingMethodLabel(request.signingMethod)}`
  }
  return "Not released"
}

function currentRequest(templateId: string, requests: SignatureRequestRow[]) {
  return (
    requests.find(
      (request) =>
        request.templateId === templateId && request.status !== "superseded" && request.status !== "flushed",
    ) ?? null
  )
}

export function AccountOverview({
  filled,
  total,
  sections,
  documentTypes,
  files,
  assignments,
  templates,
  requests,
  signInEmail,
  charges,
  places,
  onOpenIntake,
  onOpenDocuments,
  onOpenSignatures,
  onOpenPayments,
  onOpenSignIn,
}: {
  filled: number
  total: number
  sections: SectionProgress[]
  documentTypes: DefinedMedia[]
  files: AccountMediaFile[]
  assignments: FileAssignment[]
  templates: { id: string; name: string }[]
  requests: SignatureRequestRow[]
  signInEmail: string | null
  charges: AccountCharge[]
  places?: {
    id: string
    label: string
    latitude: number | null
    longitude: number | null
    precision: string | null
  }[]
  onOpenIntake: (sectionId?: string) => void
  onOpenDocuments: () => void
  onOpenSignatures: () => void
  onOpenPayments: () => void
  onOpenSignIn: () => void
}) {
  const media = files.filter((file) => file.purpose === "media")
  const assignedIds = new Set(assignments.map((row) => row.file_id))
  const otherFiles = media.filter((file) => !assignedIds.has(file.id)).length
  const documents = [...documentTypes]
    .sort((a, b) => a.position - b.position)
    .map((type) => {
      const count = assignments.filter((row) => row.document_type_id === type.id && media.some((file) => file.id === row.file_id)).length
      const minimum = effectiveMin(type)
      return {
        id: type.id,
        label: type.label,
        count,
        needed: minimum > 0 && count < minimum,
      }
    })
  const neededDocuments = documents.filter((document) => document.needed).length
  const agreements = templates.map((template) => {
    const previous = requests.filter(
      (request) => request.templateId === template.id && request.status === "flushed",
    ).length
    return {
      id: template.id,
      name: template.name,
      state: agreementState(currentRequest(template.id, requests)),
      previous,
    }
  })
  const intakePercent = total === 0 ? 0 : Math.round((filled / total) * 100)
  const due = charges.filter((charge) => charge.status === "due")
  const processing = charges.filter((charge) => charge.status === "processing")
  const drafts = charges.filter((charge) => charge.status === "draft")

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Intake"
          value={`${intakePercent}%`}
          detail={total === 0 ? "No questions yet" : `${filled} of ${total} answers`}
          onClick={() => onOpenIntake()}
        />
        <SummaryCard
          label="Documents"
          value={neededDocuments === 0 ? "Ready" : String(neededDocuments)}
          detail={
            documents.length === 0
              ? "None defined"
              : neededDocuments === 0
                ? "Nothing still needed"
                : neededDocuments === 1
                  ? "1 still needed"
                  : `${neededDocuments} still needed`
          }
          onClick={onOpenDocuments}
        />
        <SummaryCard
          label="Agreements"
          value={agreementValue(agreements)}
          detail={agreementDetail(agreements)}
          onClick={onOpenSignatures}
        />
        <SummaryCard
          label="Payments"
          value={
            due.length > 0
              ? formatDollars(due.reduce((sum, charge) => sum + charge.amountCents, 0))
              : processing.length > 0
                ? "Processing"
                : drafts.length > 0
                  ? "Draft"
                  : "None"
          }
          detail={
            due.length > 0
              ? due.length === 1
                ? "1 due"
                : `${due.length} due`
              : processing.length > 0
                ? "Bank payment processing"
              : drafts.length > 0
                ? drafts.length === 1
                  ? "1 not released"
                  : `${drafts.length} not released`
                : "Nothing due"
          }
          onClick={onOpenPayments}
        />
        <SummaryCard
          label="Client account"
          value={signInEmail ? "Ready" : "Closed"}
          detail={signInEmail || "No sign-in email"}
          onClick={onOpenSignIn}
        />
      </div>

      {places && places.length > 0 ? (
        <section className="space-y-3 rounded-xl border bg-card p-4">
          <h2 className="text-sm font-medium">Location</h2>
          <LocationMap places={places} />
        </section>
      ) : null}

      <SummaryList title="Intake" empty="No intake sections yet.">
        {sections.map((section) => (
          <SummaryRow
            key={section.id}
            label={section.title}
            value={`${section.percent}%`}
            onClick={() => onOpenIntake(section.id)}
          />
        ))}
      </SummaryList>

      <SummaryList title="Documents" empty="No documents are defined for this vertical.">
        {documents.map((document) => (
          <SummaryRow
            key={document.id}
            label={document.label}
            value={
              document.needed
                ? "Still needed"
                : document.count === 0
                  ? "None"
                  : document.count === 1
                    ? "1 file"
                    : `${document.count} files`
            }
            onClick={onOpenDocuments}
          />
        ))}
        {otherFiles > 0 ? (
          <SummaryRow
            label="Other files"
            value={otherFiles === 1 ? "1 file" : `${otherFiles} files`}
            onClick={onOpenDocuments}
          />
        ) : null}
      </SummaryList>

      <SummaryList title="Payments" empty="No charges yet.">
        {charges
          .filter((charge) => charge.status !== "void")
          .map((charge) => (
            <SummaryRow
              key={charge.id}
              label={charge.label}
              value={`${formatDollars(charge.amountCents)} · Due by ${formatDueOn(charge.dueOn)} · ${chargeStatusLabel(charge.status, charge.paidMethod)}`}
              onClick={onOpenPayments}
            />
          ))}
      </SummaryList>

      <SummaryList title="Agreements" empty="No agreements for this vertical.">
        {agreements.map((agreement) => (
          <SummaryRow
            key={agreement.id}
            label={agreement.name}
            value={
              agreement.previous === 0
                ? agreement.state
                : `${agreement.state} · ${agreement.previous === 1 ? "1 previous version" : `${agreement.previous} previous versions`}`
            }
            onClick={onOpenSignatures}
          />
        ))}
      </SummaryList>
    </div>
  )
}

function agreementValue(agreements: { state: string }[]) {
  if (agreements.length === 0) return "None"
  const awaiting = agreements.filter((agreement) => agreement.state.startsWith("Awaiting signature")).length
  if (awaiting > 0) return String(awaiting)
  const signed = agreements.filter((agreement) => agreement.state === "Signed").length
  if (signed > 0) return String(signed)
  const failed = agreements.filter((agreement) => agreement.state === "Failed").length
  if (failed > 0 && failed === agreements.length) return String(failed)
  return String(agreements.filter((agreement) => agreement.state === "Not released").length)
}

function agreementDetail(agreements: { state: string }[]) {
  if (agreements.length === 0) return "None"
  const awaiting = agreements.filter((agreement) => agreement.state.startsWith("Awaiting signature")).length
  const signed = agreements.filter((agreement) => agreement.state === "Signed").length
  const failed = agreements.filter((agreement) => agreement.state === "Failed").length
  const waiting = agreements.filter((agreement) => agreement.state === "Not released").length
  const parts = [
    signed > 0 ? `${signed} signed` : "",
    awaiting > 0 ? `${awaiting} awaiting` : "",
    waiting > 0 ? `${waiting} not released` : "",
    failed > 0 ? `${failed} failed` : "",
  ].filter(Boolean)
  return parts.join(" · ")
}

function SummaryCard({
  label,
  value,
  detail,
  onClick,
}: {
  label: string
  value: string
  detail: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-xl border bg-card px-4 py-3 text-left hover:bg-muted/60"
    >
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-medium">{value}</p>
      <p className="mt-1 truncate text-sm text-muted-foreground">{detail}</p>
    </button>
  )
}

function SummaryList({
  title,
  empty,
  children,
}: {
  title: string
  empty: string
  children: ReactNode
}) {
  const items = Children.toArray(children)
  return (
    <section className="rounded-xl border bg-card">
      <div className="border-b px-4 py-3">
        <h2 className="font-medium">{title}</h2>
      </div>
      {items.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul>{items}</ul>
      )}
    </section>
  )
}

function SummaryRow({ label, value, onClick }: { label: string; value: string; onClick: () => void }) {
  return (
    <li className="border-b last:border-b-0">
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-muted/60"
      >
        <span>{label}</span>
        <span className="shrink-0 text-muted-foreground">{value}</span>
      </button>
    </li>
  )
}

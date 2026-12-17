"use client"

import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { saveAccount } from "@/app/actions/accounts"
import { refreshSignaturesIfStale } from "@/app/actions/signing"
import { AccountGroupPanel, type AccountGroupView } from "@/components/accounts/account-group-panel"
import { AccountSync, type AccountSyncProfile } from "@/components/accounts/account-sync"
import { AccountOverview } from "@/components/accounts/account-overview"
import { DocumentsPanel } from "@/components/accounts/documents-panel"
import { PaymentsPanel } from "@/components/accounts/payments-panel"
import { SignaturesPanel, type SignatureRequestRow } from "@/components/accounts/signatures-panel"
import { SignInPanel } from "@/components/accounts/sign-in-panel"
import { FieldControl, type IntakeField } from "@/components/accounts/field-control"
import { IntakeCards, IntakeViewToggle, type IntakeView } from "@/components/accounts/intake-cards"
import { fieldMark, IntakeDiff, type FieldMark } from "@/components/accounts/intake-diff"
import { ChoiceSelect } from "@/components/choice-select"
import { scrollingParent, scrollToNode, SectionOutline, stickOffset } from "@/components/section-outline"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { addressFilled, emptyAddress, formatAddress, type StoredAddress, type StructuredAddress } from "@/lib/addresses/model"
import { accountDisplayName, promotedColumns, type IntakeDraft } from "@/lib/crm"
import type { AccountCharge, ClientPaymentMethods } from "@/lib/payments/money"
import type { AccountMediaFile, DefinedMedia, FileAssignment } from "@/lib/media"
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
  assignments,
  uploadLink,
  signingTemplates,
  signatureRequests,
  route,
  charges,
  paymentMethods,
  addresses: savedAddresses,
  accountGroup,
  syncProfiles,
}: {
  canEdit: boolean
  account: {
    id: string
    full_name: string
    intake: IntakeDraft
    status_id: string | null
    assignee_id: string | null
    sign_in_email: string | null
  }
  addresses: Record<string, StoredAddress>
  sections: Section[]
  fields: Field[]
  statuses: { id: string; label: string }[]
  people: { id: string; full_name: string; role: string }[]
  documentTypes: DefinedMedia[]
  files: AccountMediaFile[]
  assignments: FileAssignment[]
  uploadLink: { url: string } | null
  signingTemplates: { id: string; name: string }[]
  signatureRequests: SignatureRequestRow[]
  route: { name: string | null; templateName: string | null; summary: string } | null
  charges: AccountCharge[]
  paymentMethods: ClientPaymentMethods
  accountGroup: AccountGroupView | null
  syncProfiles: AccountSyncProfile[]
}) {
  const router = useRouter()
  const loadAccount = useWorkspace((state) => state.loadAccount)
  const storedAccountId = useWorkspace((state) => state.accountId)
  const draft = useWorkspace((state) => state.draft)
  const addresses = useWorkspace((state) => state.addresses)
  const pins = useWorkspace((state) => state.pins)
  const statusId = useWorkspace((state) => state.statusId)
  const assigneeId = useWorkspace((state) => state.assigneeId)
  const dirty = useWorkspace((state) => state.dirty)
  const saveState = useWorkspace((state) => state.saveState)
  const setField = useWorkspace((state) => state.setField)
  const setAddress = useWorkspace((state) => state.setAddress)
  const moveAnswer = useWorkspace((state) => state.moveAnswer)
  const setStatusId = useWorkspace((state) => state.setStatusId)
  const setAssigneeId = useWorkspace((state) => state.setAssigneeId)
  const showingStored = storedAccountId === account.id
  const formAddresses = showingStored ? addresses : addressLines(savedAddresses)
  const formPins = showingStored ? pins : addressPins(savedAddresses)
  const loadedId = useRef<string | null>(null)
  const signatureRefreshAt = useRef(0)
  const [tab, setTab] = useState<
    "overview" | "intake" | "documents" | "signatures" | "payments" | "sign-in"
  >("overview")
  const [intakeView, setIntakeView] = useState<IntakeView>("list")
  const [activeId, setActiveId] = useState(sections[0]?.id ?? "")
  const sectionKey = sections.map((section) => section.id).join(",")
  const fieldMarks: Record<string, FieldMark> = {}
  for (const field of fields) {
    fieldMarks[field.id] =
      field.field_type === "address"
        ? addressFilled(formAddresses[field.key])
          ? "complete"
          : "pending"
        : fieldMark(draft[field.key])
  }

  useEffect(() => {
    if (tab !== "signatures") return
    if (Date.now() - signatureRefreshAt.current < 60_000) return
    signatureRefreshAt.current = Date.now()
    void refreshSignaturesIfStale(account.id).then(() => router.refresh())
  }, [tab, account.id, router])

  useEffect(() => {
    if (loadedId.current === account.id) return
    loadedId.current = account.id
    loadAccount({
      id: account.id,
      intake: account.intake,
      addresses: addressLines(savedAddresses),
      pins: addressPins(savedAddresses),
      statusId: account.status_id,
      assigneeId: account.assignee_id,
    })
  }, [account, loadAccount, savedAddresses])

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
        addresses: current.addresses,
      })
      const latest = useWorkspace.getState()
      if (latest.accountId !== current.accountId) return
      if (!result.ok) {
        latest.markError()
        toast.error(result.error)
        return
      }
      latest.setPins(
        Object.fromEntries(
          result.addresses.map((address) => [
            address.fieldKey,
            {
              latitude: address.latitude,
              longitude: address.longitude,
              precision: address.precision,
            },
          ]),
        ),
      )
      latest.markSaved({
        draft: current.draft,
        addresses: current.addresses,
        statusId: current.statusId,
        assigneeId: current.assigneeId,
      })
    }, 700)
    return () => window.clearTimeout(handle)
  }, [addresses, assigneeId, canEdit, dirty, draft, statusId])

  useEffect(() => {
    if (tab !== "intake" || intakeView !== "list") return
    const ids = sectionKey ? sectionKey.split(",") : []
    const anchor = document.getElementById(`intake-section-${ids[0]}`)
    const scrollRoot = anchor ? scrollingParent(anchor) : null
    if (!scrollRoot || ids.length === 0) return
    const root = scrollRoot

    function currentSection() {
      const edge = root.getBoundingClientRect().top + stickOffset() + 1
      for (const id of ids) {
        const node = document.getElementById(`intake-section-${id}`)
        if (!node) continue
        const rect = node.getBoundingClientRect()
        if (rect.top <= edge && rect.bottom > edge) return id
      }
      let crossed = ""
      for (const id of ids) {
        const node = document.getElementById(`intake-section-${id}`)
        if (node && node.getBoundingClientRect().top <= edge) crossed = id
      }
      return crossed || ids[0] || ""
    }

    function onScroll() {
      setActiveId(currentSection())
    }

    onScroll()
    root.addEventListener("scroll", onScroll, { passive: true })
    return () => root.removeEventListener("scroll", onScroll)
  }, [intakeView, sectionKey, tab])

  const name = accountDisplayName(draft, account.full_name || "Account")
  const contact = promotedColumns(draft)
  const ordered = sections.slice().sort((a, b) => a.position - b.position)
  const assignees = people.filter(
    (person) => person.role === "sales" || person.role === "admin" || person.role === "super_admin",
  )

  function sectionComplete(sectionFields: Field[]) {
    if (sectionFields.length === 0) return 0
    const done = sectionFields.filter((field) => fieldMarks[field.id] === "complete").length
    return Math.round((done / sectionFields.length) * 100)
  }

  function scrollWhenReady(id: string) {
    let tries = 0
    function attempt() {
      const node = document.getElementById(`intake-section-${id}`)
      if (node && node.getClientRects().length > 0) {
        scrollToNode(`intake-section-${id}`, false)
        return
      }
      if (tries++ > 40) return
      requestAnimationFrame(attempt)
    }
    requestAnimationFrame(attempt)
  }

  function jumpTo(id: string) {
    setActiveId(id)
    if (tab !== "intake") setTab("intake")
    if (intakeView === "cards") return
    scrollWhenReady(id)
  }

  function jumpToField(sectionId: string, fieldId: string) {
    setActiveId(sectionId)
    if (intakeView === "cards") {
      let tries = 0
      function attempt() {
        const node = document.getElementById(`intake-field-${fieldId}`)
        const scroller = node?.closest("[data-card-body]")
        if (node && scroller instanceof HTMLElement) {
          const top =
            node.getBoundingClientRect().top -
            scroller.getBoundingClientRect().top +
            scroller.scrollTop -
            12
          scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" })
          return
        }
        if (tries++ > 40) return
        requestAnimationFrame(attempt)
      }
      requestAnimationFrame(attempt)
      return
    }
    scrollToNode(`intake-field-${fieldId}`, true)
  }

  function fieldsFor(sectionId: string) {
    return fields
      .filter((field) => field.section_id === sectionId)
      .sort((a, b) => a.position - b.position)
  }

  function fieldGrid(sectionFields: Field[]) {
    return (
      <div className="grid gap-4 p-4 sm:grid-cols-2">
        {sectionFields.map((field) => (
          <FieldControl
            key={field.id}
            field={field}
            anchorId={`intake-field-${field.id}`}
            value={draft[field.key]}
            address={formAddresses[field.key] ?? emptyAddress()}
            disabled={!canEdit}
            onChange={(value) => setField(field.key, value)}
            onAddress={(value) => setAddress(field.key, value)}
          />
        ))}
      </div>
    )
  }

  const filled = Object.values(fieldMarks).filter((mark) => mark === "complete").length
  const addressFields = fields.filter((field) => field.field_type === "address")
  const places = [
    ...addressFields.map((field) => placeFrom(field.key, field.label, formAddresses, formPins)),
    ...Object.keys(formAddresses)
      .filter((key) => !addressFields.some((field) => field.key === key))
      .map((key) => placeFrom(key, "Address", formAddresses, formPins)),
  ].filter((place) => place.label || place.latitude != null)

  return (
    <div className="space-y-6">
      <section className="rounded-xl border bg-card p-4 md:p-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-2">
            <Link
              href="/accounts"
              className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-3" />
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
            <dl className="flex flex-wrap gap-x-6 gap-y-1 pt-1 text-sm">
              <ContactFact label="Phone" value={contact.phone} href={contact.phone ? `tel:${contact.phone}` : undefined} />
              <ContactFact label="Email" value={contact.email} href={contact.email ? `mailto:${contact.email}` : undefined} />
              <ContactFact label="State" value={contact.state} />
              {route ? (
                <>
                  <ContactFact label="Route" value={route.name ?? "No match"} />
                  <ContactFact label="Template" value={route.templateName ?? "None"} />
                  {route.summary ? <ContactFact label="Routing" value={route.summary} /> : null}
                </>
              ) : null}
            </dl>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:w-96 lg:shrink-0">
            {canEdit ? (
              <div className="sm:col-span-2">
                <AccountSync
                  accountId={account.id}
                  profiles={syncProfiles}
                  onApplied={(intake) => {
                    loadAccount({
                      id: account.id,
                      intake,
                      addresses: formAddresses,
                      pins: formPins,
                      statusId,
                      assigneeId,
                    })
                    router.refresh()
                  }}
                />
              </div>
            ) : null}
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
      </section>

      {accountGroup ? (
        <AccountGroupPanel
          accountId={account.id}
          accountName={name}
          canEdit={canEdit}
          group={accountGroup}
        />
      ) : null}

      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (
            value === "overview" ||
            value === "intake" ||
            value === "documents" ||
            value === "signatures" ||
            value === "payments" ||
            value === "sign-in"
          ) {
            setTab(value)
          }
        }}
      >
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="intake">Intake</TabsTrigger>
          <TabsTrigger value="documents">Documents & media</TabsTrigger>
          <TabsTrigger value="signatures">Signatures</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="sign-in">Sign in</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="pt-4">
          <AccountOverview
            filled={filled}
            total={fields.length}
            sections={ordered.map((section) => ({
              id: section.id,
              title: section.title,
              percent: sectionComplete(fieldsFor(section.id)),
            }))}
            documentTypes={documentTypes}
            files={files}
            assignments={assignments}
            templates={signingTemplates}
            requests={signatureRequests}
            signInEmail={account.sign_in_email}
            charges={charges}
            places={places.length > 0 ? places : undefined}
            onOpenIntake={(sectionId) => {
              if (sectionId) jumpTo(sectionId)
              else setTab("intake")
            }}
            onOpenDocuments={() => setTab("documents")}
            onOpenSignatures={() => setTab("signatures")}
            onOpenPayments={() => setTab("payments")}
            onOpenSignIn={() => setTab("sign-in")}
          />
        </TabsContent>
        <TabsContent value="documents" className="pt-4">
          <DocumentsPanel
            accountId={account.id}
            canEdit={canEdit}
            documentTypes={documentTypes}
            files={files}
            assignments={assignments}
            uploadLink={uploadLink}
          />
        </TabsContent>
        <TabsContent value="sign-in" className="pt-4">
          <SignInPanel
            accountId={account.id}
            email={account.sign_in_email}
            canEdit={canEdit}
          />
        </TabsContent>
        <TabsContent value="payments" className="pt-4">
          <PaymentsPanel
            accountId={account.id}
            canEdit={canEdit}
            charges={charges}
            paymentMethods={paymentMethods}
          />
        </TabsContent>
        <TabsContent value="signatures" className="pt-4">
          <SignaturesPanel
            accountId={account.id}
            canEdit={canEdit}
            files={files}
            templates={signingTemplates}
            requests={signatureRequests}
            emptyLabel={
              route?.name ? "No templates are allowed on this route." : "No required documents for this vertical."
            }
          />
        </TabsContent>
        <TabsContent value="intake" className="pt-4">
          <div
            className={
              ordered.length > 0
                ? "lg:grid lg:grid-cols-[minmax(0,1fr)_15rem] lg:items-start lg:gap-8"
                : undefined
            }
          >
            <div className="min-w-0 space-y-6">
              <div className="sticky top-0 z-30 space-y-2 border-b bg-background py-2 lg:hidden">
                <IntakeViewToggle value={intakeView} onChange={setIntakeView} />
                <SectionOutline
                  sections={ordered}
                  fields={fields}
                  activeId={activeId}
                  fieldMarks={fieldMarks}
                  onJump={jumpTo}
                  onJumpField={jumpToField}
                  horizontal
                />
              </div>
              <IntakeDiff
                accountId={account.id}
                canEdit={canEdit}
                draft={draft}
                sections={ordered}
                fields={fields}
                onMove={moveAnswer}
              />
              {intakeView === "cards" ? (
                <IntakeCards
                  sections={ordered.map((section) => ({
                    id: section.id,
                    title: section.title,
                    percent: sectionComplete(fieldsFor(section.id)),
                  }))}
                  activeId={activeId}
                  onSelect={setActiveId}
                  renderSlide={(sectionId) => fieldGrid(fieldsFor(sectionId))}
                />
              ) : (
                ordered.map((section) => {
                  const sectionFields = fieldsFor(section.id)
                  return (
                    <section
                      key={section.id}
                      id={`intake-section-${section.id}`}
                      className="overflow-clip rounded-xl border bg-card"
                    >
                      <div
                        data-section-header
                        className="sticky top-24 z-20 border-b bg-muted px-4 py-3 lg:top-0"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <h2 className="text-xl font-medium">{section.title}</h2>
                          <span className="text-sm tabular-nums text-muted-foreground">
                            {sectionComplete(sectionFields)}%
                          </span>
                        </div>
                      </div>
                      {fieldGrid(sectionFields)}
                    </section>
                  )
                })
              )}
            </div>
            <div className="sticky top-8 z-30 hidden lg:block">
              <IntakeViewToggle value={intakeView} onChange={setIntakeView} className="mb-3" />
              <SectionOutline
                sections={ordered}
                fields={fields}
                activeId={activeId}
                fieldMarks={fieldMarks}
                onJump={jumpTo}
                onJumpField={jumpToField}
                className="max-h-[calc(100svh-6rem)] overflow-y-auto"
              />
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

function addressLines(source: Record<string, StoredAddress>): Record<string, StructuredAddress> {
  return Object.fromEntries(
    Object.entries(source).map(([key, value]) => [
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
  )
}

function addressPins(source: Record<string, StoredAddress>) {
  return Object.fromEntries(
    Object.entries(source).map(([key, value]) => [
      key,
      {
        latitude: value.latitude,
        longitude: value.longitude,
        precision: value.precision,
      },
    ]),
  )
}

function placeFrom(
  key: string,
  fallback: string,
  addresses: Record<string, StructuredAddress>,
  pins: Record<string, { latitude: number | null; longitude: number | null; precision: string | null }>,
) {
  const address = addresses[key] ?? emptyAddress()
  const pin = pins[key]
  return {
    id: key,
    label: formatAddress(address) || fallback,
    latitude: pin?.latitude ?? null,
    longitude: pin?.longitude ?? null,
    precision: pin?.precision ?? null,
  }
}

function ContactFact({
  label,
  value,
  href,
}: {
  label: string
  value: string
  href?: string
}) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>
        {value && href ? (
          <a href={href} className="hover:underline">
            {value}
          </a>
        ) : (
          value || "—"
        )}
      </dd>
    </div>
  )
}

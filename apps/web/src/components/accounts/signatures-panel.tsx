"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { formatDistanceToNow } from "date-fns"
import { ChevronRight } from "lucide-react"
import { toast } from "sonner"
import {
  previewSignature,
  refreshSignatures,
  retrySignatureArchive,
  flushSignature,
  resendSignatureEmail,
  sendForSignature,
} from "@/app/actions/signing"
import { fileDownloadUrl } from "@/app/actions/files"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { AccountMediaFile } from "@/lib/media"
import { signingMethodLabel, type SigningMethod } from "@/lib/signing/method"

export type SignatureRequestRow = {
  id: string
  templateId: string | null
  templateName: string
  recipientName: string
  recipientEmail: string
  status: string
  deliveryStatus: string
  signingMethod: SigningMethod
  archiveStatus: string
  signingUrl: string | null
  createdAt: string
  signedAt: string | null
  flushedAt: string | null
  flushNote: string | null
  lastError: string | null
}

type DocumentStatus = "unsent" | "awaiting" | "signed" | "failed"

const DOCUMENT_STATUS: Record<DocumentStatus, string> = {
  unsent: "Not released",
  awaiting: "Awaiting signature",
  signed: "Signed",
  failed: "Failed",
}

function previousVersions(templateId: string, requests: SignatureRequestRow[]) {
  return requests
    .filter((request) => request.templateId === templateId && request.status === "flushed")
    .sort((a, b) => (b.flushedAt ?? b.signedAt ?? b.createdAt).localeCompare(a.flushedAt ?? a.signedAt ?? a.createdAt))
}

function currentRequest(templateId: string, requests: SignatureRequestRow[]) {
  return (
    requests.find(
      (request) =>
        request.templateId === templateId && request.status !== "superseded" && request.status !== "flushed",
    ) ??
    null
  )
}

function documentStatus(request: SignatureRequestRow | null): DocumentStatus {
  if (!request) return "unsent"
  if (request.status === "signed") return "signed"
  if (request.status === "failed") return "failed"
  if (request.status === "pending" || request.status === "creating") return "awaiting"
  return "unsent"
}

export function SignaturesPanel({
  accountId,
  canEdit,
  files,
  templates,
  requests,
  emptyLabel = "No required documents for this vertical.",
}: {
  accountId: string
  canEdit: boolean
  files: AccountMediaFile[]
  templates: { id: string; name: string }[]
  requests: SignatureRequestRow[]
  emptyLabel?: string
}) {
  const router = useRouter()
  const [refreshing, setRefreshing] = useState(false)
  const [sendOpen, setSendOpen] = useState(false)
  const [sendTemplateId, setSendTemplateId] = useState(templates[0]?.id ?? "")
  const [flushId, setFlushId] = useState<string | null>(null)
  const [flushNote, setFlushNote] = useState("")
  const [flushing, setFlushing] = useState(false)
  const [resendingId, setResendingId] = useState<string | null>(null)
  const [openVersions, setOpenVersions] = useState<string | null>(null)
  const flushingRequest = requests.find((request) => request.id === flushId) ?? null

  function openSend(templateId?: string) {
    setSendTemplateId(templateId || templates[0]?.id || "")
    setSendOpen(true)
  }

  async function onRefresh() {
    setRefreshing(true)
    const result = await refreshSignatures(accountId)
    setRefreshing(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    router.refresh()
  }

  async function onOpen(file: AccountMediaFile) {
    if (file.preview_url) {
      window.open(file.preview_url, "_blank", "noopener,noreferrer")
      return
    }
    const result = await fileDownloadUrl(file.id)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    window.open(result.data.url, "_blank", "noopener,noreferrer")
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border bg-card">
        <div className="flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-1.5 font-medium">
              Required documents
              <InfoNote>Choose an email invite or the client account. Only one is active. Sign now in the account replaces an email invite. Send email invite replaces account signing.</InfoNote>
            </h2>
          </div>
          <Button variant="outline" size="sm" disabled={refreshing} onClick={() => void onRefresh()}>
            {refreshing ? "Checking" : "Refresh"}
          </Button>
        </div>
        <div className="p-4">
          {templates.length === 0 ? (
            <p className="text-sm text-muted-foreground">{emptyLabel}</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {templates.map((template) => {
                const request = currentRequest(template.id, requests)
                const status = documentStatus(request)
                const preview = request
                  ? files.find((file) => file.signature_request_id === request.id)
                  : null
                const canPreview = Boolean(preview || (status === "awaiting" && request?.signingUrl))
                const previous = previousVersions(template.id, requests)
                const versionsOpen = openVersions === template.id
                return (
                  <li key={template.id} className="px-3 py-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm font-medium">{template.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {status === "awaiting" && request
                            ? `${DOCUMENT_STATUS.awaiting} · ${signingMethodLabel(request.signingMethod)}`
                            : DOCUMENT_STATUS[status]}
                        </p>
                        {request && status !== "unsent" ? (
                          <p className="text-xs text-muted-foreground">
                            {request.recipientName || request.recipientEmail}
                            {" · "}
                            {formatDistanceToNow(new Date(request.signedAt ?? request.createdAt), {
                              addSuffix: true,
                            })}
                          </p>
                        ) : null}
                        {status === "failed" && request?.lastError ? (
                          <p className="mt-1 text-xs text-destructive">{request.lastError}</p>
                        ) : null}
                        {status === "signed" && request?.archiveStatus === "failed" ? (
                          <p className="mt-1 text-xs text-destructive">
                            Signed, but the PDF was not saved
                            {request.lastError ? `: ${request.lastError}` : "."}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {canPreview ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              if (preview) {
                                void onOpen(preview)
                                return
                              }
                              if (request?.signingUrl) {
                                window.open(request.signingUrl, "_blank", "noopener,noreferrer")
                              }
                            }}
                          >
                            Preview
                          </Button>
                        ) : null}
                        {canEdit && (status === "unsent" || status === "failed") ? (
                          <Button size="sm" onClick={() => openSend(template.id)}>
                            Release
                          </Button>
                        ) : null}
                        {canEdit && status === "awaiting" && request ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={resendingId === request.id}
                            onClick={() => {
                              const replacedPortal = request.signingMethod === "portal"
                              setResendingId(request.id)
                              void resendSignatureEmail(request.id).then((result) => {
                                setResendingId(null)
                                if (!result.ok) {
                                  toast.error(result.error)
                                  return
                                }
                                toast.success(
                                  replacedPortal
                                    ? "Email invite sent. That replaces portal signing."
                                    : "Email resent.",
                                )
                                router.refresh()
                              })
                            }}
                          >
                            {resendingId === request.id
                              ? "Sending"
                              : request.signingMethod === "email"
                                ? "Resend email"
                                : "Send email invite"}
                          </Button>
                        ) : null}
                        {canEdit && status === "signed" && request ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setFlushNote("")
                              setFlushId(request.id)
                            }}
                          >
                            Flush
                          </Button>
                        ) : null}
                        {canEdit && status === "signed" && request && request.archiveStatus !== "completed" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              void retrySignatureArchive(request.id).then((result) => {
                                if (!result.ok) toast.error(result.error)
                                router.refresh()
                              })
                            }
                          >
                            Save PDF
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    {previous.length > 0 ? (
                      <div className="mt-2">
                        <button
                          type="button"
                          aria-expanded={versionsOpen}
                          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                          onClick={() => setOpenVersions(versionsOpen ? null : template.id)}
                        >
                          <ChevronRight
                            className={`size-3.5 transition-transform ${versionsOpen ? "rotate-90" : ""}`}
                          />
                          Previous versions
                          <span>{previous.length}</span>
                        </button>
                        {versionsOpen ? (
                          <ul className="mt-2 space-y-2 border-l pl-3">
                            {previous.map((copy) => {
                              const copies = files.filter((file) => file.signature_request_id === copy.id)
                              return (
                                <li key={copy.id} className="space-y-1">
                                  <p className="text-xs text-muted-foreground">
                                    Signed{" "}
                                    {formatDistanceToNow(new Date(copy.signedAt ?? copy.createdAt), {
                                      addSuffix: true,
                                    })}
                                    {copy.flushedAt
                                      ? ` · Flushed ${formatDistanceToNow(new Date(copy.flushedAt), { addSuffix: true })}`
                                      : ""}
                                  </p>
                                  {copy.flushNote ? (
                                    <p className="text-sm text-muted-foreground">{copy.flushNote}</p>
                                  ) : null}
                                  {copies.length > 0 ? (
                                    <div className="flex flex-wrap gap-2">
                                      {copies.map((file) => (
                                        <Button
                                          key={file.id}
                                          variant="outline"
                                          size="sm"
                                          onClick={() => void onOpen(file)}
                                        >
                                          Open {file.file_name}
                                        </Button>
                                      ))}
                                    </div>
                                  ) : copy.archiveStatus !== "completed" && canEdit ? (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() =>
                                        void retrySignatureArchive(copy.id).then((result) => {
                                          if (!result.ok) toast.error(result.error)
                                          router.refresh()
                                        })
                                      }
                                    >
                                      Save PDF
                                    </Button>
                                  ) : (
                                    <p className="text-xs text-muted-foreground">The signed PDF was not saved.</p>
                                  )}
                                </li>
                              )
                            })}
                          </ul>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>

      <Dialog
        open={Boolean(flushingRequest)}
        onOpenChange={(open) => {
          if (!open && !flushing) setFlushId(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Flush {flushingRequest?.templateName ?? "this agreement"}?</DialogTitle>
            <DialogDescription>
              This signed copy is set aside and the agreement can be sent again. The PDF stays under Previous versions.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="flush-note">Note</Label>
            <Textarea
              id="flush-note"
              value={flushNote}
              placeholder="What was wrong with this copy?"
              onChange={(event) => setFlushNote(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={flushing} onClick={() => setFlushId(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={flushing || !flushingRequest}
              onClick={() => {
                if (!flushingRequest) return
                setFlushing(true)
                void flushSignature(flushingRequest.id, flushNote).then((result) => {
                  setFlushing(false)
                  if (!result.ok) {
                    toast.error(result.error)
                    return
                  }
                  setFlushId(null)
                  toast.success("Signed copy flushed")
                  router.refresh()
                })
              }}
            >
              {flushing ? "Flushing" : "Flush"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SendDialog
        key={sendTemplateId}
        open={sendOpen}
        accountId={accountId}
        templates={templates}
        initialTemplateId={sendTemplateId}
        onOpenChange={setSendOpen}
        onSent={() => router.refresh()}
      />
    </div>
  )
}

function SendDialog({
  open,
  accountId,
  templates,
  initialTemplateId,
  onOpenChange,
  onSent,
}: {
  open: boolean
  accountId: string
  templates: { id: string; name: string }[]
  initialTemplateId: string
  onOpenChange: (open: boolean) => void
  onSent: () => void
}) {
  const [templateId, setTemplateId] = useState(initialTemplateId || templates[0]?.id || "")
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [method, setMethod] = useState<SigningMethod>("portal")
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewSignature>> | null>(null)

  useEffect(() => {
    if (!open || !templateId) return
    let cancelled = false
    setLoading(true)
    void previewSignature(accountId, templateId).then((result) => {
      if (cancelled) return
      setLoading(false)
      setPreview(result)
    })
    return () => {
      cancelled = true
    }
  }, [open, accountId, templateId])

  async function send() {
    setSending(true)
    const result = await sendForSignature(accountId, templateId, method)
    setSending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    if (result.replaced) {
      toast.warning("The previous copy was replaced in the client's account.")
    }
    toast.success(method === "email" ? "Email invite sent" : "Released to the account")
    if (result.warnings.length > 0) toast.message(result.warnings[0])
    onOpenChange(false)
    setPreview(null)
    onSent()
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) setPreview(null)
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Release</DialogTitle>
          <DialogDescription>
            {method === "email"
              ? "This emails a signing invite to the sign-in address. The account will not be the way to sign until they choose Sign now."
              : "This puts the agreement in the client's account so they can sign it. No email is sent."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-2">
            <Label>How they sign</Label>
            <select
              value={method}
              className="flex h-10 w-full rounded-lg border bg-background px-2"
              onChange={(event) => setMethod(event.target.value === "email" ? "email" : "portal")}
            >
              <option value="portal">Show in portal</option>
              <option value="email">Send email invite</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label>Template</Label>
            <select
              value={templateId}
              className="flex h-10 w-full rounded-lg border bg-background px-2"
              onChange={(event) => setTemplateId(event.target.value)}
            >
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                </option>
              ))}
            </select>
          </div>
          {loading ? <p className="text-sm text-muted-foreground">Checking fields…</p> : null}
          {preview && !preview.ok ? <p className="text-sm text-destructive">{preview.error}</p> : null}
          {preview && preview.ok ? (
            <div className="space-y-2 text-sm">
              <p>
                {preview.data.recipientName || "Recipient"} · {preview.data.recipientEmail || "No sign-in email"}
              </p>
              {preview.data.recipientEmail ? null : (
                <p className="text-destructive">Set a sign-in email before releasing this agreement.</p>
              )}
              {preview.data.documents.map((document, index) => (
                <ul key={index} className="space-y-1">
                  {document.fields.map((field) => (
                    <li key={field.field_name}>
                      {field.field_name}: {field.prefilled_text}
                    </li>
                  ))}
                </ul>
              ))}
              {preview.data.missing.length > 0 ? (
                <p className="text-destructive">
                  Missing required values: {preview.data.missing.join(", ")}
                </p>
              ) : null}
              {preview.data.warnings.map((warning) => (
                <p key={warning} className="text-muted-foreground">
                  {warning}
                </p>
              ))}
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button
            disabled={
              sending ||
              loading ||
              !preview ||
              !preview.ok ||
              preview.data.missing.length > 0 ||
              !preview.data.recipientEmail
            }
            onClick={() => void send()}
          >
            {sending ? "Releasing" : method === "email" ? "Send email invite" : "Show in portal"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { formatDistanceToNow } from "date-fns"
import { Eye } from "lucide-react"
import { toast } from "sonner"
import { createUploadLink, emailUploadLink, ensureUploadLink } from "@/app/actions/admin"
import { assignMedia, deleteAccountFile, fileDownloadUrl, unassignMedia, uploadAccountFile } from "@/app/actions/files"
import { InfoNote } from "@/components/info-note"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  effectiveMin,
  fileMatchesKind,
  formatBytes,
  isImage,
  isVideo,
  type AccountMediaFile,
  type DefinedMedia,
  type FileAssignment,
} from "@/lib/media"

export function DocumentsPanel({
  accountId,
  canEdit,
  documentTypes,
  files,
  assignments,
  uploadLink,
}: {
  accountId: string
  canEdit: boolean
  documentTypes: DefinedMedia[]
  files: AccountMediaFile[]
  assignments: FileAssignment[]
  uploadLink: { url: string } | null
}) {
  const router = useRouter()
  const media = files.filter((file) => file.purpose === "media")
  const ordered = [...documentTypes].sort((a, b) => a.position - b.position)
  const [preview, setPreview] = useState<AccountMediaFile | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)

  async function onUnassign(fileId: string, documentTypeId: string) {
    setRemoving(`${fileId}:${documentTypeId}`)
    const result = await unassignMedia(accountId, fileId, documentTypeId)
    setRemoving(null)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    if (preview?.id === fileId) setPreview(null)
    router.refresh()
  }

  return (
    <div className="space-y-8">
      <section className="overflow-clip rounded-xl border bg-card">
        <div className="border-b px-4 py-3">
          <h2 className="font-medium">Documents</h2>
        </div>
        {ordered.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">No documents are defined for this vertical yet.</p>
        ) : (
          <ul>
            {ordered.map((type) => {
              const count = assignments.filter(
                (row) => row.document_type_id === type.id && media.some((file) => file.id === row.file_id),
              ).length
              const assigned = media.filter((file) =>
                assignments.some((row) => row.file_id === file.id && row.document_type_id === type.id),
              )
              return (
                <li key={type.id} className="border-b last:border-b-0">
                  <div className="flex items-center justify-between gap-3 bg-muted px-4 py-3">
                    <p className="font-medium">{type.label}</p>
                    <span className="shrink-0 text-sm text-muted-foreground">{documentStatus(type, count)}</span>
                  </div>
                  {assigned.length > 0 ? (
                    <ul className="my-1 ml-6 border-l">
                      {assigned.map((file) => (
                        <li key={file.id} className="flex items-center gap-1 py-1 pr-2 pl-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`View ${file.file_name}`}
                            onClick={() => setPreview(file)}
                          >
                            <Eye />
                          </Button>
                          <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{file.file_name}</p>
                          {canEdit ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={removing === `${file.id}:${type.id}`}
                              onClick={() => void onUnassign(file.id, type.id)}
                            >
                              Remove
                            </Button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <Dialog open={preview !== null} onOpenChange={(open) => { if (!open) setPreview(null) }}>
        <DialogContent className="flex max-h-[min(90dvh,52rem)] flex-col gap-3 overflow-hidden sm:max-w-3xl">
          <DialogHeader className="pr-10">
            <div className="flex items-center justify-between gap-3">
              <DialogTitle className="min-w-0 truncate">{preview?.file_name ?? "File"}</DialogTitle>
              {preview ? (
                <Button type="button" variant="outline" size="sm" onClick={() => void openAssigned(preview)}>
                  Open in new tab
                </Button>
              ) : null}
            </div>
            <DialogDescription className="sr-only">Preview of the selected file.</DialogDescription>
          </DialogHeader>
          {preview ? <FilePreview file={preview} /> : null}
        </DialogContent>
      </Dialog>

      <MediaSection
        accountId={accountId}
        canEdit={canEdit}
        media={media}
        documentTypes={ordered}
        assignments={assignments}
        uploadLink={uploadLink}
      />
    </div>
  )
}

async function openAssigned(file: AccountMediaFile) {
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

function documentStatus(type: DefinedMedia, count: number) {
  const minimum = effectiveMin(type)
  if (minimum > 0 && count < minimum) return count === 0 ? "Still needed" : `${count} of ${minimum}`
  if (count === 0) return "None"
  return count === 1 ? "1 file" : `${count} files`
}

function MediaSection({
  accountId,
  canEdit,
  media,
  documentTypes,
  assignments,
  uploadLink,
}: {
  accountId: string
  canEdit: boolean
  media: AccountMediaFile[]
  documentTypes: DefinedMedia[]
  assignments: FileAssignment[]
  uploadLink: { url: string } | null
}) {
  const router = useRouter()
  const [link, setLink] = useState(uploadLink?.url ?? "")
  const [email, setEmail] = useState("")
  const [busy, setBusy] = useState<"link" | "email" | "upload" | "file" | null>(null)
  const [preview, setPreview] = useState<AccountMediaFile | null>(null)
  const names = new Map(documentTypes.map((type) => [type.id, type.label]))

  useEffect(() => {
    setLink(uploadLink?.url ?? "")
  }, [uploadLink?.url])

  useEffect(() => {
    if (!canEdit || link) return
    let cancelled = false
    void ensureUploadLink(accountId).then((result) => {
      if (cancelled || !result.ok) return
      setLink(result.data.url)
    })
    return () => {
      cancelled = true
    }
  }, [accountId, canEdit, link])

  async function onNewLink() {
    setBusy("link")
    const result = await createUploadLink(accountId)
    setBusy(null)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setLink(result.data.url)
    toast.success("New upload link ready")
    router.refresh()
  }

  async function onEmail(event: React.FormEvent) {
    event.preventDefault()
    setBusy("email")
    const result = await emailUploadLink(accountId, email)
    setBusy(null)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setLink(result.data.url)
    if (result.data.emailed) toast.success("Upload link emailed")
    else if (result.data.emailError) toast.error(result.data.emailError)
    else toast.success("Link ready to copy")
  }

  async function copyLink() {
    if (!link) return
    await navigator.clipboard.writeText(link)
    toast.success("Link copied")
  }

  async function onUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const picked = form.elements.namedItem("file")
    const list = picked instanceof HTMLInputElement && picked.files ? Array.from(picked.files) : []
    if (list.length === 0) return
    setBusy("upload")
    for (const file of list) {
      const data = new FormData()
      data.set("accountId", accountId)
      data.set("purpose", "media")
      data.set("file", file)
      const result = await uploadAccountFile(data)
      if (!result.ok) {
        toast.error(`${file.name}: ${result.error}`)
        setBusy(null)
        router.refresh()
        return
      }
    }
    setBusy(null)
    form.reset()
    toast.success(list.length === 1 ? "Media added" : `${list.length} files added`)
    router.refresh()
  }

  async function onDelete(fileId: string) {
    setBusy("file")
    const result = await deleteAccountFile(fileId, accountId)
    setBusy(null)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    if (preview?.id === fileId) setPreview(null)
    router.refresh()
  }

  async function onAssign(fileId: string, documentTypeId: string) {
    if (!documentTypeId) return
    setBusy("file")
    const result = await assignMedia(accountId, fileId, documentTypeId)
    setBusy(null)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    router.refresh()
  }

  async function onUnassign(fileId: string, documentTypeId: string) {
    setBusy("file")
    const result = await unassignMedia(accountId, fileId, documentTypeId)
    setBusy(null)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    router.refresh()
  }

  async function openFile(file: AccountMediaFile) {
    if (file.preview_url) {
      setPreview(file)
      return
    }
    const result = await fileDownloadUrl(file.id)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setPreview({ ...file, preview_url: result.data.url })
  }

  return (
    <section className="space-y-4">
      <div>
        <h2 className="flex items-center gap-1.5 font-medium">
          Media
          <InfoNote>Files on this account. Assign one to a document from its card.</InfoNote>
        </h2>
      </div>

      {canEdit ? (
        <div className="space-y-4 rounded-xl border bg-card p-4">
          <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={onUpload}>
            <div className="min-w-0 flex-1 space-y-2">
              <Label htmlFor="account-media">Upload</Label>
              <Input id="account-media" name="file" type="file" multiple required className="h-10" />
            </div>
            <Button type="submit" disabled={busy === "upload"}>
              {busy === "upload" ? "Uploading" : "Upload"}
            </Button>
          </form>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1 space-y-2">
              <Label htmlFor="upload-link">Client upload link</Label>
              <Input id="upload-link" readOnly value={link} placeholder="Creating link…" className="h-10" />
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => void copyLink()} disabled={!link}>
                Copy
              </Button>
              <Button type="button" variant="outline" onClick={() => void onNewLink()} disabled={busy === "link"}>
                {busy === "link" ? "Creating" : "New link"}
              </Button>
            </div>
          </div>
          <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={onEmail}>
            <div className="min-w-0 flex-1 space-y-2">
              <Label htmlFor="upload-email">Email the link</Label>
              <Input
                id="upload-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@email.com"
                className="h-10"
              />
            </div>
            <Button type="submit" variant="outline" disabled={busy === "email" || !email.trim()}>
              {busy === "email" ? "Sending" : "Email"}
            </Button>
          </form>
        </div>
      ) : null}

      {media.length === 0 ? (
        <p className="text-sm text-muted-foreground">No media yet.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {media.map((file) => {
            const used = assignments.filter((row) => row.file_id === file.id)
            const options = documentTypes.filter((type) => {
              if (!fileMatchesKind(file.mime_type, type.media_kind)) return false
              if (used.some((row) => row.document_type_id === type.id)) return false
              if (type.max_count == null) return true
              const count = assignments.filter((row) => row.document_type_id === type.id).length
              return count < type.max_count
            })
            const size = formatBytes(file.size_bytes)
            return (
              <li key={file.id} className="overflow-hidden rounded-xl border bg-card">
                <button type="button" className="block w-full" onClick={() => void openFile(file)}>
                  {isImage(file.mime_type) && file.preview_url ? (
                    <img src={file.preview_url} alt="" className="aspect-square w-full object-cover" />
                  ) : (
                    <span className="flex aspect-square w-full items-center justify-center bg-muted text-sm text-muted-foreground">
                      {extension(file.file_name)}
                    </span>
                  )}
                </button>
                <div className="space-y-2 p-3">
                  <div>
                    <p className="truncate text-sm font-medium">{file.file_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {size ? `${size} · ` : ""}
                      {formatDistanceToNow(new Date(file.created_at), { addSuffix: true })}
                    </p>
                  </div>
                  {used.length > 0 ? (
                    <ul className="flex flex-wrap gap-1">
                      {used.map((row) => (
                        <li key={row.document_type_id}>
                          {canEdit ? (
                            <button
                              type="button"
                              className="rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground hover:text-foreground"
                              disabled={busy === "file"}
                              onClick={() => void onUnassign(file.id, row.document_type_id)}
                            >
                              {names.get(row.document_type_id) ?? "Document"} ×
                            </button>
                          ) : (
                            <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                              {names.get(row.document_type_id) ?? "Document"}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted-foreground">Not assigned</p>
                  )}
                  {canEdit ? (
                    <div className="flex items-center gap-2">
                      {options.length > 0 ? (
                        <select
                          aria-label={`Assign ${file.file_name}`}
                          className="h-8 min-w-0 flex-1 rounded-lg border bg-background px-2 text-xs"
                          value=""
                          disabled={busy === "file"}
                          onChange={(event) => {
                            const typeId = event.target.value
                            event.target.value = ""
                            void onAssign(file.id, typeId)
                          }}
                        >
                          <option value="">Assign…</option>
                          {options.map((type) => (
                            <option key={type.id} value={type.id}>
                              {type.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="flex-1" />
                      )}
                      <Button variant="ghost" size="sm" disabled={busy === "file"} onClick={() => void onDelete(file.id)}>
                        Remove
                      </Button>
                    </div>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <Dialog open={preview !== null} onOpenChange={(open) => { if (!open) setPreview(null) }}>
        <DialogContent className="flex max-h-[min(90dvh,52rem)] flex-col gap-3 overflow-hidden sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="pr-8">{preview?.file_name ?? "File"}</DialogTitle>
            <DialogDescription className="sr-only">Preview of the selected file.</DialogDescription>
          </DialogHeader>
          {preview ? <FilePreview file={preview} /> : null}
        </DialogContent>
      </Dialog>
    </section>
  )
}

function FilePreview({ file }: { file: AccountMediaFile }) {
  if (!file.preview_url) {
    return <p className="text-sm text-muted-foreground">This file cannot be previewed.</p>
  }
  if (isImage(file.mime_type)) {
    return <img src={file.preview_url} alt={file.file_name} className="mx-auto max-h-[70vh] max-w-full object-contain" />
  }
  if (isVideo(file.mime_type)) {
    return <video src={file.preview_url} controls playsInline className="max-h-[70vh] w-full bg-black" />
  }
  return <iframe title={file.file_name} src={file.preview_url} className="h-[70vh] w-full rounded-md bg-background" />
}

function extension(name: string) {
  const part = name.split(".").pop()
  if (!part || part === name) return "File"
  return part.slice(0, 4).toUpperCase()
}

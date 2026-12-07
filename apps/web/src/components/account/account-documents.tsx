"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { uploadPortalFile } from "@/app/actions/account-files"
import { InfoNote } from "@/components/info-note"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { CustomerAccount } from "@/lib/account-portal"
import { isImage, isVideo, type MediaKind } from "@/lib/media"

type PreviewFile = {
  id: string
  name: string
  href: string
  mime: string | null
}

function acceptFor(kind: MediaKind) {
  if (kind === "photo") return "image/*"
  if (kind === "video") return "video/*"
  return undefined
}

function fileExtension(name: string) {
  const part = name.split(".").pop()
  if (!part || part === name) return "File"
  return part.slice(0, 4).toUpperCase()
}

function isPdf(file: { name: string; mime: string | null }) {
  return file.mime === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
}

function UploadControl({
  documentTypeId,
  accept,
  label,
}: {
  documentTypeId?: string
  accept?: string
  label: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState(false)
  const router = useRouter()

  async function uploadAll(list: File[]) {
    if (list.length === 0) return
    setPending(true)
    let uploaded = 0
    for (const file of list) {
      const data = new FormData()
      data.set("file", file)
      if (documentTypeId) data.set("documentTypeId", documentTypeId)
      const result = await uploadPortalFile(data)
      if (!result.ok) {
        toast.error(`${file.name}: ${result.error}`)
        break
      }
      uploaded += 1
    }
    setPending(false)
    if (inputRef.current) inputRef.current.value = ""
    if (uploaded > 0) {
      toast.success(uploaded === 1 ? "Uploaded" : `${uploaded} files uploaded`)
      router.refresh()
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple
        className="sr-only"
        onChange={(event) => {
          const list = event.target.files ? Array.from(event.target.files) : []
          void uploadAll(list)
        }}
      />
      <Button type="button" size="sm" disabled={pending} onClick={() => inputRef.current?.click()}>
        {pending ? "Uploading" : label}
      </Button>
    </>
  )
}

function FileButton({
  file,
  children,
  className,
  onOpen,
}: {
  file: { id: string; name: string; href: string | null; mime: string | null }
  children: React.ReactNode
  className?: string
  onOpen: (file: PreviewFile) => void
}) {
  if (!file.href) {
    return (
      <div title={file.name} className={className}>
        {children}
      </div>
    )
  }
  return (
    <button
      type="button"
      title={file.name}
      className={className}
      onClick={() => onOpen({ id: file.id, name: file.name, href: file.href as string, mime: file.mime })}
    >
      {children}
    </button>
  )
}

export function AccountDocumentsView({ account }: { account: CustomerAccount }) {
  const [preview, setPreview] = useState<PreviewFile | null>(null)
  const empty = account.documents.length === 0 && account.otherFiles.length === 0

  return (
    <div>
      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5">
            Upload a document
            <InfoNote>Add any photo or file. Use the button on a needed document when it belongs to that one.</InfoNote>
          </CardTitle>
          <CardAction>
            <UploadControl label="Upload" />
          </CardAction>
        </CardHeader>
      </Card>
      {empty ? (
        <p className="text-sm text-muted-foreground">No documents yet.</p>
      ) : (
        <div className="space-y-3">
          {account.documents.map((document) => (
            <Card key={document.id}>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <CardTitle>{document.label}</CardTitle>
                  {document.needed ? <Badge variant="outline">Still needed</Badge> : null}
                </div>
                {document.canUpload ? (
                  <CardAction>
                    <UploadControl
                      documentTypeId={document.id}
                      accept={acceptFor(document.mediaKind)}
                      label="Upload"
                    />
                  </CardAction>
                ) : null}
              </CardHeader>
              {document.files.length > 0 ? (
                <CardContent>
                  <ul className="space-y-1">
                    {document.files.map((file) => (
                      <li key={file.id}>
                        <FileButton
                          file={file}
                          onOpen={setPreview}
                          className="text-sm font-medium underline-offset-4 hover:underline"
                        >
                          {file.name}
                        </FileButton>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              ) : null}
            </Card>
          ))}
          {account.otherFiles.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Other files</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="grid w-fit max-w-full grid-cols-3 gap-2">
                  {account.otherFiles.map((file) => {
                    const thumb =
                      file.href && isImage(file.mime) ? (
                        <img src={file.href} alt="" className="size-16 rounded-md object-cover" />
                      ) : (
                        <span className="flex size-16 items-center justify-center rounded-md bg-muted text-[10px] font-medium text-muted-foreground">
                          {fileExtension(file.name)}
                        </span>
                      )
                    return (
                      <li key={file.id}>
                        <FileButton file={file} onOpen={setPreview} className="block text-left">
                          {thumb}
                          <span className="block w-16 truncate text-[10px] text-muted-foreground">{file.name}</span>
                        </FileButton>
                      </li>
                    )
                  })}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
      <Dialog open={preview !== null} onOpenChange={(open) => { if (!open) setPreview(null) }}>
        <DialogContent className="flex max-h-[min(90dvh,52rem)] flex-col gap-3 overflow-hidden sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="pr-8">{preview?.name ?? "File"}</DialogTitle>
            <DialogDescription className="sr-only">Preview of the selected file.</DialogDescription>
          </DialogHeader>
          {preview && isImage(preview.mime) ? (
            <img src={preview.href} alt={preview.name} className="mx-auto max-h-[70vh] max-w-full object-contain" />
          ) : null}
          {preview && isVideo(preview.mime) ? (
            <video src={preview.href} controls playsInline className="max-h-[70vh] w-full bg-black" />
          ) : null}
          {preview && !isImage(preview.mime) && !isVideo(preview.mime) && isPdf(preview) ? (
            <iframe title={preview.name} src={preview.href} className="h-[70vh] w-full rounded-md bg-background" />
          ) : null}
          {preview && !isImage(preview.mime) && !isVideo(preview.mime) && !isPdf(preview) ? (
            <p className="text-sm text-muted-foreground">This file cannot be previewed here.</p>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}

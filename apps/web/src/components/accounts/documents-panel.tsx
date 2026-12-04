"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { formatDistanceToNow } from "date-fns"
import { toast } from "sonner"
import { createUploadLink } from "@/app/actions/admin"
import {
  deleteAccountFile,
  fileDownloadUrl,
  uploadAccountFile,
} from "@/app/actions/files"
import { ChoiceSelect } from "@/components/choice-select"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

type DocumentType = {
  id: string
  label: string
  required: boolean
}

type AccountFile = {
  id: string
  document_type_id: string | null
  file_name: string
  created_at: string
}

export function DocumentsPanel({
  accountId,
  canEdit,
  documentTypes,
  files,
}: {
  accountId: string
  canEdit: boolean
  documentTypes: DocumentType[]
  files: AccountFile[]
}) {
  const router = useRouter()
  const [documentTypeId, setDocumentTypeId] = useState<string | null>(
    documentTypes[0]?.id ?? null,
  )
  const [email, setEmail] = useState("")
  const [link, setLink] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [sending, setSending] = useState(false)

  const typeName = new Map(documentTypes.map((type) => [type.id, type.label]))

  async function onUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    data.set("accountId", accountId)
    if (documentTypeId) data.set("documentTypeId", documentTypeId)
    setUploading(true)
    const result = await uploadAccountFile(data)
    setUploading(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    form.reset()
    toast.success("Document added")
    router.refresh()
  }

  async function onDelete(fileId: string) {
    const result = await deleteAccountFile(fileId, accountId)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    router.refresh()
  }

  async function onDownload(fileId: string) {
    const result = await fileDownloadUrl(fileId)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    window.open(result.data.url, "_blank", "noopener,noreferrer")
  }

  async function onLink(event: React.FormEvent) {
    event.preventDefault()
    setSending(true)
    const result = await createUploadLink(accountId, email)
    setSending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setLink(result.data.url)
    if (result.data.emailed) toast.success("Upload link emailed")
    else if (result.data.emailError) toast.error(result.data.emailError)
    else toast.success("Link ready to copy")
    router.refresh()
  }

  async function copyLink() {
    if (!link) return
    await navigator.clipboard.writeText(link)
    toast.success("Link copied")
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Documents</CardTitle>
        <CardDescription>
          Loan agreements, installation agreements, and bills stay on this
          account.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <ul className="space-y-2">
          {files.length === 0 ? (
            <li className="text-sm text-muted-foreground">No documents yet.</li>
          ) : (
            files.map((file) => (
              <li
                key={file.id}
                className="flex flex-col gap-2 rounded-lg border px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-medium">{file.file_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {(file.document_type_id &&
                      typeName.get(file.document_type_id)) ||
                      "Uncategorized"}{" "}
                    ·{" "}
                    {formatDistanceToNow(new Date(file.created_at), {
                      addSuffix: true,
                    })}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onDownload(file.id)}
                  >
                    Open
                  </Button>
                  {canEdit ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onDelete(file.id)}
                    >
                      Remove
                    </Button>
                  ) : null}
                </div>
              </li>
            ))
          )}
        </ul>

        <div className="flex flex-wrap gap-2">
          {documentTypes.map((type) => (
            <Badge key={type.id} variant={type.required ? "default" : "secondary"}>
              {type.label}
              {type.required ? "" : " · optional"}
            </Badge>
          ))}
        </div>

        {canEdit ? (
          <>
            <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={onUpload}>
              <div className="space-y-2">
                <Label>Document type</Label>
                <ChoiceSelect
                  value={documentTypeId}
                  onChange={setDocumentTypeId}
                  placeholder="Type"
                  options={documentTypes.map((type) => ({
                    value: type.id,
                    label: type.label,
                  }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="account-file">File</Label>
                <Input id="account-file" name="file" type="file" required className="h-10" />
              </div>
              <Button type="submit" disabled={uploading}>
                {uploading ? "Uploading…" : "Upload"}
              </Button>
            </form>

            <form className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end" onSubmit={onLink}>
              <div className="space-y-2">
                <Label htmlFor="upload-email">Email a customer upload link</Label>
                <Input
                  id="upload-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="homeowner@email.com"
                  className="h-10"
                />
              </div>
              <Button type="submit" variant="outline" disabled={sending}>
                {sending ? "Creating…" : "Create link"}
              </Button>
            </form>
            {link ? (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input readOnly value={link} className="h-10" />
                <Button type="button" variant="outline" onClick={copyLink}>
                  Copy
                </Button>
              </div>
            ) : null}
            <p className="text-xs text-muted-foreground">
              Without a Resend key, the link is created and you can copy it.
              The customer page needs the service role key to store their file.
            </p>
          </>
        ) : null}
      </CardContent>
    </Card>
  )
}

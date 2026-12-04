"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { uploadWithToken } from "@/app/actions/files"
import { ChoiceSelect } from "@/components/choice-select"
import { ThemeToggle } from "@/components/theme-toggle"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export function PublicUpload({
  token,
  accountName,
  documentTypes,
  files,
}: {
  token: string
  accountName: string
  documentTypes: { id: string; label: string; required: boolean }[]
  files: { id: string; file_name: string; document_type_id: string | null }[]
}) {
  const router = useRouter()
  const [documentTypeId, setDocumentTypeId] = useState<string | null>(
    documentTypes[0]?.id ?? null,
  )
  const [pending, setPending] = useState(false)
  const typeName = new Map(documentTypes.map((type) => [type.id, type.label]))

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    data.set("token", token)
    if (documentTypeId) data.set("documentTypeId", documentTypeId)
    setPending(true)
    const result = await uploadWithToken(data)
    setPending(false)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    event.currentTarget.reset()
    toast.success("Uploaded")
    router.refresh()
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 py-10">
      <div className="mb-6 flex items-center justify-between">
        <p className="text-sm font-semibold">yourCRM</p>
        <ThemeToggle />
      </div>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">
        Upload documents
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        These files are added to {accountName}.
      </p>

      <ul className="mt-6 space-y-2 text-sm">
        {documentTypes.map((type) => (
          <li key={type.id} className="flex justify-between gap-3">
            <span>{type.label}</span>
            <span className="text-muted-foreground">
              {type.required ? "Needed" : "If you have it"}
            </span>
          </li>
        ))}
      </ul>

      <form className="mt-6 space-y-4" onSubmit={onSubmit}>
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
          <Label htmlFor="public-file">File</Label>
          <Input id="public-file" name="file" type="file" required className="h-10" />
        </div>
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? "Uploading…" : "Upload"}
        </Button>
      </form>

      {files.length > 0 ? (
        <div className="mt-8">
          <h2 className="text-sm font-medium">Already uploaded</h2>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            {files.map((file) => (
              <li key={file.id}>
                {file.file_name}
                {file.document_type_id
                  ? ` · ${typeName.get(file.document_type_id) ?? ""}`
                  : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </main>
  )
}

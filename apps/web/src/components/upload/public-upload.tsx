"use client"

import { useState } from "react"
import { toast } from "sonner"
import { uploadWithToken } from "@/app/actions/files"
import { InfoNote } from "@/components/info-note"
import { ThemeToggle } from "@/components/theme-toggle"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  countRule,
  mediaKindLabel,
  type DefinedMedia,
} from "@/lib/media"

export function PublicUpload({
  token,
  accountName,
  brandName,
  requests,
}: {
  token: string
  accountName: string
  brandName: string
  requests: DefinedMedia[]
}) {
  const [pending, setPending] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [received, setReceived] = useState<string[]>([])

  async function uploadAll(list: File[]) {
    if (list.length === 0) return
    setPending(true)
    const added: string[] = []
    for (const file of list) {
      const data = new FormData()
      data.set("token", token)
      data.set("file", file)
      const result = await uploadWithToken(data)
      if (!result.ok) {
        toast.error(`${file.name}: ${result.error}`)
        break
      }
      added.push(file.name)
    }
    setPending(false)
    if (added.length > 0) {
      setReceived((current) => [...added, ...current])
      toast.success(added.length === 1 ? "Uploaded" : `${added.length} files uploaded`)
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col px-4 py-10">
      <div className="mb-6 flex items-center justify-between">
        <p className="text-sm font-semibold">{brandName}</p>
        <ThemeToggle />
      </div>
      <h1 className="flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
        Upload media
        <InfoNote>{`These photos and files are added to ${accountName}.`}</InfoNote>
      </h1>

      {requests.length > 0 ? (
        <ul className="mt-6 space-y-2 text-sm">
          {requests.map((type) => (
            <li key={type.id} className="flex justify-between gap-3">
              <span>{type.label}</span>
              <span className="text-right text-muted-foreground">
                {mediaKindLabel(type.media_kind)} · {countRule(type)}
                {type.required ? " · needed" : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <form
        className="mt-6 space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          const form = event.currentTarget
          const picked = form.elements.namedItem("file")
          const list =
            picked instanceof HTMLInputElement && picked.files
              ? Array.from(picked.files)
              : []
          void uploadAll(list).then(() => form.reset())
        }}
        onDragEnter={(event) => {
          event.preventDefault()
          setDragActive(true)
        }}
        onDragOver={(event) => {
          event.preventDefault()
          setDragActive(true)
        }}
        onDragLeave={(event) => {
          event.preventDefault()
          setDragActive(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          setDragActive(false)
          void uploadAll(Array.from(event.dataTransfer.files))
        }}
      >
        <div className="space-y-2">
          <div className="flex items-center gap-1.5">
            <Label htmlFor="public-file">Photos, videos, or files</Label>
            <InfoNote>Drop files here, or choose them. Each file needs to be 50MB or smaller.</InfoNote>
          </div>
          <div
            className={
              dragActive
                ? "rounded-xl border border-foreground bg-muted/50 p-4"
                : "rounded-xl border border-dashed p-4"
            }
          >
            <Input id="public-file" name="file" type="file" multiple className="h-10" />
          </div>
        </div>
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? "Uploading…" : "Upload"}
        </Button>
      </form>

      {received.length > 0 ? (
        <div className="mt-8">
          <h2 className="text-sm font-medium">Uploaded just now</h2>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            {received.map((name, index) => (
              <li key={`${name}-${index}`}>{name}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </main>
  )
}

"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { finishAccountSigning, openAccountSigning } from "@/app/actions/account-signing"
import { buttonVariants } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { CustomerAccount } from "@/lib/account-portal"

export function AgreementCard({ agreement }: { agreement: CustomerAccount["agreements"][number] }) {
  const router = useRouter()
  const [link, setLink] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function signNow() {
    setPending(true)
    setError(null)
    const result = await openAccountSigning(agreement.id)
    setPending(false)
    if (!result.ok || !result.link) {
      const message = !result.ok ? result.error : "The agreement could not be opened."
      setError(message || "Could not open the agreement.")
      return
    }
    if (result.noticeError) setNotice(result.noticeError)
    if (result.link.startsWith("/sign/")) {
      if (result.noticeError) {
        setLink(result.link)
        return
      }
      window.location.assign(result.link)
      return
    }
    setLink(result.link)
  }

  async function done() {
    setPending(true)
    await finishAccountSigning(agreement.id)
    setLink(null)
    setPending(false)
    router.refresh()
  }

  if (link && !link.startsWith("/sign/")) {
    return (
      <div className="fixed inset-x-0 bottom-0 top-14 z-20 flex flex-col bg-background md:top-0 md:left-60">
        <div className="flex items-center justify-between gap-3 border-b px-4 py-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{agreement.name}</p>
            <p className="truncate text-xs text-muted-foreground">{notice || agreement.status}</p>
          </div>
          <button
            type="button"
            className={buttonVariants({ variant: "outline" })}
            disabled={pending}
            onClick={() => void done()}
          >
            {pending ? "Checking" : "Done"}
          </button>
        </div>
        <iframe title={`Sign ${agreement.name}`} src={link} className="min-h-0 w-full flex-1 bg-background" />
      </div>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{agreement.name}</CardTitle>
        <CardDescription>{agreement.status}</CardDescription>
        {link?.startsWith("/sign/") ? (
          <CardAction>
            <a className={buttonVariants()} href={link}>
              Continue
            </a>
          </CardAction>
        ) : null}
        {!link && agreement.kind === "waiting" && (agreement.embed || agreement.signingMethod === "email") ? (
          <CardAction>
            <button type="button" className={buttonVariants()} disabled={pending} onClick={() => void signNow()}>
              {pending ? "Opening" : "Sign now"}
            </button>
          </CardAction>
        ) : null}
        {!link &&
        agreement.kind === "waiting" &&
        !agreement.embed &&
        agreement.signingMethod !== "email" &&
        agreement.href &&
        agreement.hrefLabel ? (
          <CardAction>
            <a className={buttonVariants()} href={agreement.href} target="_blank" rel="noopener noreferrer">
              {agreement.hrefLabel}
            </a>
          </CardAction>
        ) : null}
      </CardHeader>
      {error || notice ? (
        <CardContent>
          <p className="text-sm text-destructive">{error || notice}</p>
        </CardContent>
      ) : null}
    </Card>
  )
}

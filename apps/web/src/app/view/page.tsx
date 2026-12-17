import { z } from "zod"
import { FormView } from "@/components/accounts/form-view"
import { loadFormAccess } from "@/lib/api/form-access"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "Form",
  referrer: "no-referrer" as const,
}

export default async function ViewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const mode = formMode(first(params.mode))
  if (!mode) {
    return <Notice message="Pass mode=form_full or mode=form_confirm." />
  }

  const apiKey = first(params.apiKey)
  const identifier = first(params.identifier)
  const accountId = first(params.account)
  if (!apiKey || !identifier || !accountId) {
    return <Notice message="Pass an API key, an identifier, and an account." />
  }
  if (!z.uuid().safeParse(accountId).success) {
    return <Notice message="Account not found." />
  }

  const result = await loadFormAccess({ apiKey, identifier, accountId })
  if (!result.ok) return <Notice message={result.message} />
  return (
    <FormView
      form={result.form}
      mode={mode}
      apiKey={apiKey}
      identifier={identifier}
      accountId={accountId}
    />
  )
}

function formMode(value: string | null) {
  if (value === "form" || value === "form_full") return "full" as const
  if (value === "form_confirm") return "confirm" as const
  return null
}

function first(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value
  const trimmed = raw?.trim() ?? ""
  return trimmed || null
}

function Notice({ message }: { message: string }) {
  return (
    <main className="mx-auto flex min-h-full w-full max-w-lg items-center px-4 py-16">
      <p className="text-sm text-muted-foreground">{message}</p>
    </main>
  )
}

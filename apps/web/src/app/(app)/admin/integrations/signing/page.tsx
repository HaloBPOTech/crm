import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { redirect } from "next/navigation"
import { DocuSignConnectionForm } from "@/components/admin/docusign-connection-form"
import { InfoNote } from "@/components/info-note"
import { SigningConnectionForm } from "@/components/admin/signing-connection-form"
import { isManager, requireProfile } from "@/lib/auth"
import { appUrl } from "@/lib/crm"
import { openCredentials } from "@/lib/signing/credentials"
import { createAdminClient } from "@/lib/supabase/admin"

export default async function SigningIntegrationPage({
  searchParams,
}: {
  searchParams: Promise<{ docusign?: string; message?: string }>
}) {
  const profile = await requireProfile()
  if (!isManager(profile.role)) redirect("/")
  const query = await searchParams

  const admin = createAdminClient()
  const { data: rows } = admin
    ? await admin
        .from("signing_connections")
        .select("id, provider, name, enabled, credentials_ciphertext")
        .eq("organization_id", profile.organization_id)
        .in("provider", ["signnow", "docusign"])
        .order("created_at", { ascending: true })
    : { data: [] }

  const signNow = (rows ?? []).find((row) => row.provider === "signnow") ?? null
  const docusign = (rows ?? []).find((row) => row.provider === "docusign") ?? null
  const signNowCredentials = signNow ? openCredentials(signNow.credentials_ciphertext) : null
  const docusignCredentials = docusign ? openCredentials(docusign.credentials_ciphertext) : null
  const key = process.env.SIGNING_CREDENTIALS_KEY?.trim()
  const keyReady = Boolean(key && Buffer.from(key, "base64").length === 32)
  const notice =
    query.docusign === "connected"
      ? { tone: "ok" as const, text: "DocuSign is connected. Enable it when you want templates to use it." }
      : query.docusign === "error"
        ? { tone: "error" as const, text: (query.message || "DocuSign did not connect.").slice(0, 200) }
        : null

  return (
    <div className="space-y-6">
      <Link
        href="/admin/integrations"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3" />
        Integrations
      </Link>
      <h1 className="flex items-center gap-1.5 text-lg font-medium">
        Signing
        <InfoNote>Connect SignNow, DocuSign, or both. A template uses one connection.</InfoNote>
      </h1>
      <SigningConnectionForm
        keyReady={keyReady}
        connection={
          signNow && signNowCredentials?.provider === "signnow"
            ? {
                id: signNow.id,
                name: signNow.name,
                enabled: signNow.enabled,
                webhookUrl: `${appUrl()}/api/webhooks/signnow/${signNow.id}`,
              }
            : null
        }
      />
      <DocuSignConnectionForm
        keyReady={keyReady}
        redirectUri={`${appUrl()}/api/signing/docusign/callback`}
        notice={notice}
        connection={
          docusign && docusignCredentials?.provider === "docusign"
            ? {
                id: docusign.id,
                name: docusign.name,
                enabled: docusign.enabled,
                connected: Boolean(docusignCredentials.refreshToken && docusignCredentials.accountId),
                environment: docusignCredentials.environment,
              }
            : null
        }
      />
    </div>
  )
}

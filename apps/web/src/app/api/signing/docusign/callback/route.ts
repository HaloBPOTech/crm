import { NextResponse } from "next/server"
import { appUrl } from "@/lib/crm"
import {
  credentialsKey,
  openCredentials,
  sealCredentials,
} from "@/lib/signing/credentials"
import { clearDocuSignToken, exchangeDocuSignCode } from "@/lib/signing/providers/docusign/client"
import { openDocuSignState } from "@/lib/signing/providers/docusign/oauth"
import { createAdminClient } from "@/lib/supabase/admin"

export async function GET(request: Request) {
  const url = new URL(request.url)
  const destination = new URL("/admin/integrations/signing", appUrl())
  const failed = (message: string) => {
    destination.searchParams.set("docusign", "error")
    destination.searchParams.set("message", message)
    return NextResponse.redirect(destination)
  }

  const key = credentialsKey()
  const admin = createAdminClient()
  if (!key || !admin) return failed("The signing credentials key is not configured.")

  const state = url.searchParams.get("state") ?? ""
  const connectionId = openDocuSignState(state, key)
  if (!connectionId) return failed("The DocuSign login expired. Connect again.")
  if (url.searchParams.get("error")) return failed("DocuSign did not complete the login.")

  const code = url.searchParams.get("code") ?? ""
  if (!code) return failed("DocuSign did not return a login code.")

  const { data: connection } = await admin
    .from("signing_connections")
    .select("id, credentials_ciphertext")
    .eq("id", connectionId)
    .maybeSingle()
  const credentials = connection ? openCredentials(connection.credentials_ciphertext) : null
  if (!connection || credentials?.provider !== "docusign") {
    return failed("Save the DocuSign connection first.")
  }

  try {
    const exchanged = await exchangeDocuSignCode(
      credentials,
      code,
      `${appUrl()}/api/signing/docusign/callback`,
    )
    const sealed = sealCredentials({ ...credentials, ...exchanged })
    if (!sealed) return failed("The signing credentials key is not configured.")
    clearDocuSignToken(connection.id)
    const { error } = await admin
      .from("signing_connections")
      .update({ credentials_ciphertext: sealed, updated_at: new Date().toISOString() })
      .eq("id", connection.id)
    if (error) return failed("The DocuSign connection could not be saved.")
  } catch {
    return failed("DocuSign did not accept the login.")
  }

  destination.searchParams.set("docusign", "connected")
  return NextResponse.redirect(destination)
}

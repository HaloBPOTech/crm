import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/database.types"
import {
  credentialsKeyMissingMessage,
  openCredentials,
  sealCredentials,
  type DocuSignCredentials,
} from "@/lib/signing/credentials"
import { DocuSignClient } from "@/lib/signing/providers/docusign/client"
import { SignNowClient } from "@/lib/signing/providers/signnow/client"

type Admin = SupabaseClient<Database>

export async function openSigningClient(
  admin: Admin,
  connection: { id: string; credentials_ciphertext: string },
) {
  const credentials = openCredentials(connection.credentials_ciphertext)
  if (!credentials) return { credentials: null, client: null, error: credentialsKeyMissingMessage() }
  if (credentials.provider === "signnow") {
    return { credentials, client: new SignNowClient(connection.id, credentials), error: null }
  }
  if (credentials.provider !== "docusign") {
    return { credentials: null, client: null, error: "This connection is not a signing provider." }
  }
  return {
    credentials,
    client: new DocuSignClient(connection.id, credentials, (refreshToken) =>
      persistDocuSignRefresh(admin, connection.id, credentials, refreshToken),
    ),
    error: null,
  }
}

async function persistDocuSignRefresh(
  admin: Admin,
  connectionId: string,
  credentials: DocuSignCredentials,
  refreshToken: string,
) {
  const sealed = sealCredentials({ ...credentials, refreshToken })
  if (!sealed) return
  await admin
    .from("signing_connections")
    .update({ credentials_ciphertext: sealed, updated_at: new Date().toISOString() })
    .eq("id", connectionId)
}

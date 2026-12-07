import { NextResponse } from "next/server"
import { openCredentials, secretsMatch } from "@/lib/signing/credentials"
import { readDocuSignWebhook } from "@/lib/signing/providers/docusign/oauth"
import { openSigningClient } from "@/lib/signing/providers/open"
import { markSignedFromProvider } from "@/lib/signing/workflow"
import { createAdminClient } from "@/lib/supabase/admin"

export async function POST(
  request: Request,
  context: { params: Promise<{ connectionId: string }> },
) {
  const { connectionId } = await context.params
  const admin = createAdminClient()
  if (!admin) return NextResponse.json({ ok: false }, { status: 500 })

  const { data: connection } = await admin
    .from("signing_connections")
    .select("id, credentials_ciphertext")
    .eq("id", connectionId)
    .maybeSingle()
  if (!connection) return NextResponse.json({ ok: false }, { status: 404 })

  const credentials = openCredentials(connection.credentials_ciphertext)
  if (credentials?.provider !== "docusign") return NextResponse.json({ ok: false }, { status: 500 })

  const provided = new URL(request.url).searchParams.get("key") ?? ""
  if (!provided || !secretsMatch(credentials.webhookSecret, provided)) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  let body: unknown = null
  try {
    body = await request.json()
  } catch {
    body = null
  }
  const event = readDocuSignWebhook(body)
  if (event.event !== "envelope-completed" || !event.envelopeId) {
    return NextResponse.json({ ok: true })
  }

  const { data: match } = await admin
    .from("signature_requests")
    .select("id, external_id, status, archive_status")
    .eq("connection_id", connectionId)
    .eq("external_id", event.envelopeId)
    .maybeSingle()
  if (
    !match?.external_id ||
    match.status === "creating" ||
    match.status === "failed" ||
    match.status === "flushed" ||
    match.status === "superseded"
  ) {
    return NextResponse.json({ ok: true })
  }
  if (match.status === "signed" && match.archive_status === "completed") {
    return NextResponse.json({ ok: true })
  }

  try {
    const opened = await openSigningClient(admin, connection)
    if (!opened.client) return NextResponse.json({ ok: false }, { status: 500 })
    const status = await opened.client.status(match.external_id)
    if (!status.signed) return NextResponse.json({ ok: true })
    await markSignedFromProvider(admin, match.id)
  } catch {
    return NextResponse.json({ ok: false }, { status: 502 })
  }

  return NextResponse.json({ ok: true })
}

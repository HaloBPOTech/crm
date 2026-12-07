import { NextResponse } from "next/server"
import { openCredentials, secretsMatch } from "@/lib/signing/credentials"
import { isSignatureEvent, readWebhookIds, webhookKey } from "@/lib/signing/events"
import { SignNowClient } from "@/lib/signing/providers/signnow/client"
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
  if (credentials?.provider !== "signnow") return NextResponse.json({ ok: false }, { status: 500 })

  const provided = webhookKey(request.headers)
  if (!provided || !secretsMatch(credentials.webhookSecret, provided)) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  let body: unknown = null
  try {
    body = await request.json()
  } catch {
    body = null
  }
  const ids = readWebhookIds(body, new URL(request.url).searchParams)
  if (!isSignatureEvent(ids.event)) {
    return NextResponse.json({ ok: true })
  }

  const columns = "id, external_id, status, archive_status"
  let match: { id: string; external_id: string | null; status: string; archive_status: string } | null =
    null
  if (ids.documentGroupId) {
    const { data } = await admin
      .from("signature_requests")
      .select(columns)
      .eq("connection_id", connectionId)
      .eq("external_id", ids.documentGroupId)
      .maybeSingle()
    match = data
  }
  if (!match && ids.documentId) {
    const { data } = await admin
      .from("signature_requests")
      .select(columns)
      .eq("connection_id", connectionId)
      .contains("external_metadata", { documentIds: [ids.documentId] })
      .limit(1)
    match = data?.[0] ?? null
  }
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
    const status = await new SignNowClient(connection.id, credentials).status(match.external_id)
    if (!status.signed) return NextResponse.json({ ok: true })
    await markSignedFromProvider(admin, match.id)
  } catch {
    return NextResponse.json({ ok: false }, { status: 502 })
  }

  return NextResponse.json({ ok: true })
}

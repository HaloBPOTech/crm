import { NextResponse } from "next/server"
import { appUrl } from "@/lib/crm"
import type { Json } from "@/lib/database.types"
import { DocuSignClient } from "@/lib/signing/providers/docusign/client"
import { openSigningClient } from "@/lib/signing/providers/open"
import { SignNowClient } from "@/lib/signing/providers/signnow/client"
import {
  embeddedInviteIdFrom,
  signingDocuments,
} from "@/lib/signing/request-documents"
import { createAdminClient } from "@/lib/supabase/admin"

function record(value: Json) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ requestId: string }> },
) {
  const { requestId } = await context.params
  const admin = createAdminClient()
  if (!admin) return NextResponse.json({ ok: false }, { status: 500 })

  const { data: request } = await admin
    .from("signature_requests")
    .select(
      "id, provider, status, signing_method, external_id, external_metadata, template_snapshot, connection_id, recipient_email, recipient_name",
    )
    .eq("id", requestId)
    .maybeSingle()
  if (
    !request ||
    (request.provider !== "docusign" && request.provider !== "signnow") ||
    request.status !== "pending" ||
    !request.external_id
  ) {
    return new NextResponse("This signing link is no longer available.", { status: 404 })
  }
  if (request.signing_method === "email") {
    return new NextResponse("This agreement is using an email invite.", { status: 404 })
  }

  const { data: connection } = await admin
    .from("signing_connections")
    .select("id, credentials_ciphertext")
    .eq("id", request.connection_id)
    .maybeSingle()
  if (!connection) return new NextResponse("This signing link is no longer available.", { status: 404 })

  const opened = await openSigningClient(admin, connection)
  if (!opened.client) {
    return new NextResponse("This document could not be opened. Ask the sender to try again.", { status: 502 })
  }

  try {
    if (opened.client instanceof SignNowClient) {
      const session = await opened.client.openEmbeddedSigning({
        groupId: request.external_id,
        embeddedInviteId: embeddedInviteIdFrom(request.external_metadata),
        email: request.recipient_email,
        name: request.recipient_name,
        documents: signingDocuments(request.external_metadata, request.template_snapshot),
      })
      const { error } = await admin
        .from("signature_requests")
        .update({
          external_metadata: {
            ...record(request.external_metadata),
            embeddedInviteId: session.embeddedInviteId,
          } as Json,
          updated_at: new Date().toISOString(),
        })
        .eq("id", request.id)
        .eq("status", "pending")
      if (error) {
        return new NextResponse("This document could not be opened. Ask the sender to try again.", { status: 502 })
      }
      return NextResponse.redirect(session.link)
    }

    if (!(opened.client instanceof DocuSignClient)) {
      return new NextResponse("This signing link is no longer available.", { status: 404 })
    }
    const url = await opened.client.recipientView({
      envelopeId: request.external_id,
      recipientEmail: request.recipient_email,
      recipientName: request.recipient_name,
      clientUserId: request.id,
      returnUrl: `${appUrl()}/sign/${request.id}/done`,
    })
    return NextResponse.redirect(url)
  } catch {
    return new NextResponse("This document could not be opened. Ask the sender to try again.", { status: 502 })
  }
}

import { NextResponse } from "next/server"
import { appUrl } from "@/lib/crm"
import { DocuSignClient } from "@/lib/signing/providers/docusign/client"
import { openSigningClient } from "@/lib/signing/providers/open"
import { createAdminClient } from "@/lib/supabase/admin"

export async function GET(
  _request: Request,
  context: { params: Promise<{ requestId: string }> },
) {
  const { requestId } = await context.params
  const admin = createAdminClient()
  if (!admin) return NextResponse.json({ ok: false }, { status: 500 })

  const { data: request } = await admin
    .from("signature_requests")
    .select("id, provider, status, external_id, connection_id, recipient_email, recipient_name")
    .eq("id", requestId)
    .maybeSingle()
  if (!request || request.provider !== "docusign" || request.status !== "pending" || !request.external_id) {
    return new NextResponse("This signing link is no longer available.", { status: 404 })
  }

  const { data: connection } = await admin
    .from("signing_connections")
    .select("id, credentials_ciphertext")
    .eq("id", request.connection_id)
    .maybeSingle()
  if (!connection) return new NextResponse("This signing link is no longer available.", { status: 404 })

  const opened = await openSigningClient(admin, connection)
  if (!(opened.client instanceof DocuSignClient)) {
    return new NextResponse("This signing link is no longer available.", { status: 404 })
  }

  try {
    const url = await opened.client.recipientView({
      envelopeId: request.external_id,
      recipientEmail: request.recipient_email,
      recipientName: request.recipient_name,
      clientUserId: request.id,
      returnUrl: `${appUrl()}/sign/${request.id}/done`,
    })
    return NextResponse.redirect(url)
  } catch {
    return new NextResponse("DocuSign could not open this document. Ask the sender to try again.", {
      status: 502,
    })
  }
}

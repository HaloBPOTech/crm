import { requireApiKey } from "@/lib/api/dispatch"
import { readSignatureRequestId } from "@/lib/api/operation"
import { presentSignature } from "@/lib/api/signing-link"

type Context = { params: Promise<{ requestId: string }> }

export async function GET(request: Request, context: Context) {
  const auth = await requireApiKey(request)
  if (!auth.ok) return auth.response
  const { requestId } = await context.params
  const id = readSignatureRequestId(request, requestId)
  if (!id.ok) return id.response
  return presentSignature(
    request,
    await auth.admin.rpc("api_get_signature_request", {
      p_key_id: auth.keyId,
      p_identifier: auth.identifier,
      p_request: id.requestId,
    }),
  )
}

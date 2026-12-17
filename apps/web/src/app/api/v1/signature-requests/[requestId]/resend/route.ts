import { requireApiKey } from "@/lib/api/dispatch"
import { problemResponse } from "@/lib/api/http"
import { readSignatureRequestId } from "@/lib/api/operation"
import { presentSignature } from "@/lib/api/signing-link"
import { resendSignature } from "@/lib/api/signing-release"

type Context = { params: Promise<{ requestId: string }> }

export async function POST(request: Request, context: Context) {
  const auth = await requireApiKey(request)
  if (!auth.ok) return auth.response
  const { requestId } = await context.params
  const id = readSignatureRequestId(request, requestId)
  if (!id.ok) return id.response
  const resent = await resendSignature(auth.admin, {
    keyId: auth.keyId,
    identifier: auth.identifier,
    requestId: id.requestId,
  })
  if (resent.type === "problem") return problemResponse(request, resent.problem)
  return presentSignature(request, resent.result)
}

import { requireApiKey } from "@/lib/api/dispatch"
import { problemResponse } from "@/lib/api/http"
import { readAccountId, readIdempotencyKey, readSignatureRelease } from "@/lib/api/operation"
import { presentSignature } from "@/lib/api/signing-link"
import { releaseSignature } from "@/lib/api/signing-release"

type Context = { params: Promise<{ accountId: string }> }

export async function GET(request: Request, context: Context) {
  const auth = await requireApiKey(request)
  if (!auth.ok) return auth.response
  const { accountId } = await context.params
  const id = readAccountId(request, accountId)
  if (!id.ok) return id.response
  return presentSignature(
    request,
    await auth.admin.rpc("api_list_signature_requests", {
      p_key_id: auth.keyId,
      p_identifier: auth.identifier,
      p_account: id.accountId,
    }),
  )
}

export async function POST(request: Request, context: Context) {
  const auth = await requireApiKey(request)
  if (!auth.ok) return auth.response
  const idempotency = readIdempotencyKey(request)
  if (!idempotency.ok) return idempotency.response
  const { accountId } = await context.params
  const id = readAccountId(request, accountId)
  if (!id.ok) return id.response
  const body = await readSignatureRelease(request)
  if (!body.ok) return body.response
  const released = await releaseSignature(auth.admin, {
    keyId: auth.keyId,
    identifier: auth.identifier,
    idempotencyKey: idempotency.key,
    accountId: id.accountId,
    templateId: body.value.templateId,
    method: body.value.method,
  })
  if (released.type === "problem") return problemResponse(request, released.problem)
  return presentSignature(request, released.result)
}

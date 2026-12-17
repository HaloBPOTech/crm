import { finishOperation, requireApiKey } from "@/lib/api/dispatch"
import { ifMatch } from "@/lib/api/http"
import { readAccountId, readAccountWrite } from "@/lib/api/operation"

type Context = { params: Promise<{ accountId: string }> }

export async function GET(request: Request, context: Context) {
  const auth = await requireApiKey(request)
  if (!auth.ok) return auth.response
  const { accountId } = await context.params
  const id = readAccountId(request, accountId)
  if (!id.ok) return id.response
  return finishOperation(
    request,
    await auth.admin.rpc("api_get_account", {
      p_key_id: auth.keyId,
      p_identifier: auth.identifier,
      p_account_id: id.accountId,
    }),
  )
}

export async function PATCH(request: Request, context: Context) {
  const auth = await requireApiKey(request)
  if (!auth.ok) return auth.response
  const { accountId } = await context.params
  const id = readAccountId(request, accountId)
  if (!id.ok) return id.response
  const body = await readAccountWrite(request)
  if (!body.ok) return body.response
  return finishOperation(
    request,
    await auth.admin.rpc("api_update_account", {
      p_key_id: auth.keyId,
      p_identifier: auth.identifier,
      p_account_id: id.accountId,
      p_if_match: ifMatch(request),
      p_body: body.value,
    }),
  )
}

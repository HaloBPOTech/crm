import { finishOperation, requireApiKey } from "@/lib/api/dispatch"
import { accountCreateSchema } from "@/lib/api/openapi"
import { readAccountListQuery, readAccountWrite, readIdempotencyKey } from "@/lib/api/operation"

export async function GET(request: Request) {
  const auth = await requireApiKey(request)
  if (!auth.ok) return auth.response
  const query = readAccountListQuery(request)
  if (!query.ok) return query.response
  return finishOperation(
    request,
    await auth.admin.rpc("api_list_accounts", {
      p_key_id: auth.keyId,
      p_identifier: auth.identifier,
      p_limit: query.limit,
      p_cursor: query.cursor,
      p_status_id: query.statusId,
      p_assignee_id: query.assigneeId,
    }),
  )
}

export async function POST(request: Request) {
  const auth = await requireApiKey(request)
  if (!auth.ok) return auth.response
  const idempotency = readIdempotencyKey(request)
  if (!idempotency.ok) return idempotency.response
  const body = await readAccountWrite(request, accountCreateSchema)
  if (!body.ok) return body.response
  return finishOperation(
    request,
    await auth.admin.rpc("api_create_account", {
      p_key_id: auth.keyId,
      p_identifier: auth.identifier,
      p_idempotency_key: idempotency.key,
      p_body: body.value,
    }),
  )
}

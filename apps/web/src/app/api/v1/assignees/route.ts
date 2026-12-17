import { finishOperation, requireApiKey } from "@/lib/api/dispatch"

export async function GET(request: Request) {
  const auth = await requireApiKey(request)
  if (!auth.ok) return auth.response
  return finishOperation(
    request,
    await auth.admin.rpc("api_list_assignees", {
      p_key_id: auth.keyId,
      p_identifier: auth.identifier,
    }),
  )
}

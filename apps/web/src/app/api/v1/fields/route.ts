import { finishOperation, requireApiKey } from "@/lib/api/dispatch"
import { readFieldShape } from "@/lib/api/operation"

export async function GET(request: Request) {
  const auth = await requireApiKey(request)
  if (!auth.ok) return auth.response
  const shape = readFieldShape(request)
  if (!shape.ok) return shape.response
  return finishOperation(
    request,
    await auth.admin.rpc("api_list_fields", {
      p_key_id: auth.keyId,
      p_identifier: auth.identifier,
      p_shape: shape.shape,
    }),
  )
}

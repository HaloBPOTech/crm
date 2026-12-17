import { requireApiKey } from "@/lib/api/dispatch"
import { presentSignature } from "@/lib/api/signing-link"

export async function GET(request: Request) {
  const auth = await requireApiKey(request)
  if (!auth.ok) return auth.response
  return presentSignature(
    request,
    await auth.admin.rpc("api_list_signing_templates", {
      p_key_id: auth.keyId,
      p_identifier: auth.identifier,
    }),
  )
}

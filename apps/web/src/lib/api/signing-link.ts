import { appUrl } from "@/lib/crm"
import type { Json } from "@/lib/database.types"
import { envelopeResponse } from "@/lib/api/operation"
import { finishOperation } from "@/lib/api/dispatch"
import { rewriteSigningLinks } from "@/lib/api/signing-links"

export function signingOrigin() {
  return appUrl().replace(/\/$/, "")
}

export function presentSignature(
  request: Request,
  result: { data: Json | null; error: { message: string } | null },
) {
  if (result.error || result.data === null) return finishOperation(request, result)
  return envelopeResponse(request, rewriteSigningLinks(result.data, signingOrigin()) as Json)
}

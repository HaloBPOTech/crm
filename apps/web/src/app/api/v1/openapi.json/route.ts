import { jsonResponse } from "@/lib/api/http"
import { openApiDocument } from "@/lib/api/openapi"

export function GET(request: Request) {
  return jsonResponse(request, openApiDocument())
}

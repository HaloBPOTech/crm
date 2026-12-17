import { z } from "zod"
import {
  apiHeaders,
  problem,
  problemResponse,
  readCursor,
  readJsonBody,
  readLimit,
  jsonResponse,
} from "./http"
import { accountCreateSchema, accountWriteSchema, signatureReleaseSchema } from "./openapi"
import type { Json } from "../database.types"

const optionalId = z.uuid()

export function envelopeResponse(request: Request, value: Json | null) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return internal(request)
  const status = value.status
  const body = "body" in value ? value.body : null
  const etag = value.etag
  if (typeof status !== "number" || !Number.isInteger(status) || status < 100 || status > 599) {
    return internal(request)
  }
  if (status >= 400) {
    const headers = apiHeaders(request)
    headers.set("content-type", "application/problem+json")
    return new Response(JSON.stringify(body), { status, headers })
  }
  return jsonResponse(request, body, {
    status,
    etag: typeof etag === "string" && etag ? etag : null,
  })
}

export function readFieldShape(request: Request) {
  const shape = new URL(request.url).searchParams.get("shape")
  if (shape !== "flat" && shape !== "grouped") {
    return fail(request, 400, "invalid-query", "Invalid query", "shape must be flat or grouped.")
  }
  return { ok: true as const, shape }
}

export function readAccountListQuery(request: Request) {
  const url = new URL(request.url)
  const limit = readLimit(url.searchParams.get("limit"))
  if (limit === "invalid") {
    return fail(
      request,
      400,
      "invalid-limit",
      "Invalid limit",
      "Limit must be from 1 to 100.",
    )
  }
  const cursor = readCursor(url.searchParams.get("cursor"))
  if (cursor === "invalid") {
    return fail(request, 400, "invalid-cursor", "Invalid cursor", "That cursor is not valid.")
  }
  const statusId = readOptionalId(url.searchParams.get("statusId"))
  if (statusId === "invalid") {
    return fail(request, 400, "invalid-query", "Invalid query", "statusId must be an id.")
  }
  const assigneeId = readOptionalId(url.searchParams.get("assigneeId"))
  if (assigneeId === "invalid") {
    return fail(request, 400, "invalid-query", "Invalid query", "assigneeId must be an id.")
  }
  return { ok: true as const, limit, cursor, statusId, assigneeId }
}

export function readAccountId(request: Request, accountId: string) {
  if (!z.uuid().safeParse(accountId).success) {
    return fail(request, 404, "not-found", "Not found", "Account not found.")
  }
  return { ok: true as const, accountId }
}

export function readSignatureRequestId(request: Request, requestId: string) {
  if (!z.uuid().safeParse(requestId).success) {
    return fail(request, 404, "not-found", "Not found", "Signature request not found.")
  }
  return { ok: true as const, requestId }
}

export function readIdempotencyKey(request: Request) {
  const key = request.headers.get("idempotency-key")?.trim() ?? ""
  if (!key || key.length > 200) {
    return fail(
      request,
      400,
      "idempotency-required",
      "Idempotency key required",
      "Pass an Idempotency-Key.",
    )
  }
  return { ok: true as const, key }
}

export async function readAccountWrite(
  request: Request,
  schema: typeof accountWriteSchema | typeof accountCreateSchema = accountWriteSchema,
) {
  const body = await readJsonBody(request)
  if (!body.ok) return body
  const parsed = schema.safeParse(body.value)
  if (!parsed.success) {
    return {
      ok: false as const,
      response: problemResponse(
        request,
        problem(
          422,
          "validation",
          "Validation failed",
          "The account did not pass validation.",
          parsed.error.issues.map((issue) => ({
            field: issue.path.length > 0 ? issue.path.join(".") : "body",
            code: issue.code,
            message: issue.message,
          })),
        ),
      ),
    }
  }
  return { ok: true as const, value: parsed.data satisfies Json }
}

export async function readSignatureRelease(request: Request) {
  const body = await readJsonBody(request)
  if (!body.ok) return body
  const parsed = signatureReleaseSchema.safeParse(body.value)
  if (!parsed.success) {
    return {
      ok: false as const,
      response: problemResponse(
        request,
        problem(
          422,
          "validation",
          "Validation failed",
          "The signature request did not pass validation.",
          parsed.error.issues.map((issue) => ({
            field: issue.path.length > 0 ? issue.path.join(".") : "body",
            code: issue.code,
            message: issue.message,
          })),
        ),
      ),
    }
  }
  return { ok: true as const, value: parsed.data }
}

function readOptionalId(value: string | null) {
  if (value === null || value.trim() === "") return null
  const parsed = optionalId.safeParse(value.trim())
  return parsed.success ? parsed.data : ("invalid" as const)
}

function fail(request: Request, status: number, code: string, title: string, detail: string) {
  return { ok: false as const, response: problemResponse(request, problem(status, code, title, detail)) }
}

function internal(request: Request) {
  return problemResponse(
    request,
    problem(500, "internal", "Internal error", "The request could not be completed."),
  )
}

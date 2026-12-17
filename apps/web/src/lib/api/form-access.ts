import { z } from "zod"
import { findApiKey } from "@/lib/api/dispatch"
import type { Json } from "@/lib/database.types"

const fieldTypes = [
  "text",
  "phone",
  "email",
  "number",
  "date",
  "textarea",
  "select",
  "boolean",
  "address",
] as const

const formSchema = z.object({
  fullName: z.string(),
  sections: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      position: z.number(),
      fields: z.array(
        z.object({
          id: z.string(),
          key: z.string(),
          label: z.string(),
          fieldType: z.enum(fieldTypes),
          required: z.boolean(),
          multiple: z.boolean(),
          options: z.array(z.string()),
          position: z.number(),
        }),
      ),
    }),
  ),
  fields: z.record(z.string(), z.unknown()),
  addresses: z.record(
    z.string(),
    z.object({
      addressLine1: z.string(),
      addressLine2: z.string(),
      city: z.string(),
      state: z.string(),
      postalCode: z.string(),
      countryCode: z.string(),
    }),
  ),
})

export type FormAccessView = z.infer<typeof formSchema>

export async function loadFormAccess(input: {
  apiKey: string
  identifier: string
  accountId: string
}) {
  const found = await findApiKey(input.apiKey)
  if (!found.ok) {
    return {
      ok: false as const,
      message: found.reason === "config" ? "API access is not configured." : "Invalid API key.",
    }
  }

  const { data, error } = await found.admin.rpc("api_form_access", {
    p_key_id: found.keyId,
    p_identifier: input.identifier,
    p_account: input.accountId,
  })
  if (error || data === null) {
    return { ok: false as const, message: "The form could not be opened." }
  }
  return readFormRpc(data, "The form could not be opened.")
}

export function readFormRpc(data: Json, fallback: string) {
  const problem = problemDetail(data, fallback)
  if (problem) return { ok: false as const, message: problem.message, fields: problem.fields }

  const parsed = formSchema.safeParse(recordBody(data))
  if (!parsed.success) return { ok: false as const, message: fallback, fields: [] as FormFieldError[] }
  return { ok: true as const, form: parsed.data }
}

export type FormFieldError = { field: string; message: string }

function recordBody(value: Json) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const body = value.body
  return body && typeof body === "object" && !Array.isArray(body) ? body : null
}

function problemDetail(value: Json, fallback: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { message: fallback, fields: [] as FormFieldError[] }
  }
  const status = value.status
  if (status === 200) return null
  const body = value.body
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const detail = body.detail
    const message = typeof detail === "string" && detail.trim() ? detail : fallback
    const errors = body.errors
    const fields = Array.isArray(errors)
      ? errors.flatMap((error) => {
          if (!error || typeof error !== "object" || Array.isArray(error)) return []
          const field = "field" in error && typeof error.field === "string" ? error.field : ""
          const text = "message" in error && typeof error.message === "string" ? error.message : ""
          if (!field || !text) return []
          return [{ field, message: text }]
        })
      : []
    return { message, fields }
  }
  return { message: fallback, fields: [] as FormFieldError[] }
}

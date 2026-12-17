import {
  OpenApiGeneratorV31,
  OpenAPIRegistry,
  extendZodWithOpenApi,
} from "@asteasolutions/zod-to-openapi"
import { z } from "zod"

extendZodWithOpenApi(z)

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

const problemError = z
  .object({
    field: z.string(),
    code: z.string(),
    message: z.string(),
  })
  .openapi("ProblemError")

export const problemSchema = z
  .object({
    type: z.string().openapi({ example: "urn:yourcrm:error:validation" }),
    title: z.string(),
    status: z.number().int(),
    detail: z.string(),
    errors: z.array(problemError),
  })
  .openapi("Problem")

const intakeValue = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())])

export const addressSchema = z
  .object({
    addressLine1: z.string(),
    addressLine2: z.string(),
    city: z.string(),
    state: z.string(),
    postalCode: z.string(),
    countryCode: z.string().regex(/^[A-Z]{2}$/),
  })
  .openapi("Address")

const addressPatchSchema = z
  .strictObject({
    addressLine1: z.string().nullable().optional(),
    addressLine2: z.string().nullable().optional(),
    city: z.string().nullable().optional(),
    state: z.string().nullable().optional(),
    postalCode: z.string().nullable().optional(),
    countryCode: z.string().regex(/^[A-Z]{2}$/).nullable().optional(),
  })
  .openapi("AddressPatch")

const routingKey = z.string().regex(/^[a-z][a-z0-9_]{0,79}$/, "Routing keys use lowercase letters, numbers, and underscores.")
const routingText = z.string().trim().min(1, "Routing text must be 1 to 200 characters.").max(200, "Routing text must be 1 to 200 characters.")
const routingValue = z.union([routingText, z.boolean(), z.array(routingText).min(1).max(20)])
const routingBagSchema = z.record(routingKey, routingValue).openapi({
  description: "Values used to match a route. Keys are lowercase. Values are text, yes or no, or a list of text.",
})

export const accountSchema = z
  .object({
    id: z.uuid(),
    statusId: z.uuid().nullable(),
    assigneeId: z.uuid().nullable(),
    routeId: z.uuid().nullable(),
    signingTemplateId: z.uuid().nullable(),
    routing: routingBagSchema,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    fields: z.record(z.string(), intakeValue),
    addresses: z.record(z.string(), addressSchema),
  })
  .openapi("Account")

export const accountWriteSchema = z
  .strictObject({
    fields: z.record(z.string(), intakeValue.nullable()).optional(),
    addresses: z.record(z.string(), addressPatchSchema.nullable()).optional(),
    statusId: z.uuid().nullable().optional(),
    assigneeId: z.uuid().nullable().optional(),
  })
  .openapi("AccountWrite")

export const accountCreateSchema = z
  .strictObject({
    ...accountWriteSchema.shape,
    externalId: z
      .string()
      .trim()
      .max(200, "The outside id must be 200 characters or fewer.")
      .nullable()
      .optional()
      .openapi({
        description:
          "Outside id for this vertical's sync profile. Omit it, or send null, to create the account without one.",
      }),
    routing: routingBagSchema.nullable().optional().openapi({
      description:
        "Routing bag. When it has values, the account is matched to one route and one signing template. Omit it, or send null, to leave the account without a route.",
    }),
  })
  .openapi("AccountCreate")

export const signatureReleaseSchema = z
  .strictObject({
    templateId: z.uuid().openapi({
      description:
        "Signing template on this vertical. When the account has a route, the template must be allowed on that route.",
    }),
    method: z.enum(["portal", "email"]).openapi({
      description: "portal opens a signing link. email sends an invite.",
    }),
  })
  .openapi("SignatureRelease")

const signingTemplateSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    provider: z.enum(["signnow", "docusign"]),
    methods: z.array(z.enum(["portal", "email"])),
  })
  .openapi("SigningTemplate")

const signingTemplateListSchema = z
  .object({ data: z.array(signingTemplateSchema) })
  .openapi("SigningTemplateList")

const signatureRequestSchema = z
  .object({
    id: z.uuid(),
    accountId: z.uuid(),
    templateId: z.uuid().nullable(),
    templateName: z.string(),
    provider: z.enum(["signnow", "docusign"]),
    method: z.enum(["portal", "email"]),
    status: z.enum(["creating", "pending", "signed", "superseded", "failed", "flushed"]),
    deliveryStatus: z.enum(["pending", "sent", "failed"]),
    archiveStatus: z.enum(["not_ready", "pending", "completed", "failed"]),
    signingLink: z.string().nullable().openapi({
      description:
        "Portal link on this server. Null for an email invite, and null until the request is waiting for a signature.",
    }),
    createdAt: z.string(),
    sentAt: z.string().nullable(),
    signedAt: z.string().nullable(),
    lastError: z.string().nullable(),
  })
  .openapi("SignatureRequest")

const signatureRequestListSchema = z
  .object({ data: z.array(signatureRequestSchema) })
  .openapi("SignatureRequestList")

export const accountListSchema = z
  .object({
    data: z.array(accountSchema),
    nextCursor: z.string().nullable(),
  })
  .openapi("AccountList")

export const fieldSchema = z
  .object({
    key: z.string(),
    label: z.string(),
    fieldType: z.enum(fieldTypes),
    required: z.boolean().openapi({
      description: "Required on an update.",
    }),
    draftRequired: z.boolean().openapi({
      description: "Required when creating an account.",
    }),
    multiple: z.boolean(),
    options: z.array(z.string()),
    position: z.number().int(),
  })
  .openapi("Field")

const flatFieldSchema = fieldSchema
  .extend({
    sectionName: z.string(),
  })
  .openapi("FlatField")

export const fieldListSchema = z
  .object({
    revision: z.string(),
    data: z.array(flatFieldSchema),
  })
  .openapi("FieldList")

export const fieldSectionSchema = z
  .object({
    title: z.string(),
    position: z.number().int(),
    fields: z.array(fieldSchema),
  })
  .openapi("FieldSection")

export const groupedFieldListSchema = z
  .object({
    revision: z.string(),
    data: z.array(fieldSectionSchema),
  })
  .openapi("GroupedFieldList")

const fieldCatalogSchema = z.union([fieldListSchema, groupedFieldListSchema])

const fieldListQuery = z.object({
  shape: z.enum(["flat", "grouped"]).openapi({
    description: "flat is one list of fields. grouped is sections, each with its fields.",
  }),
})

export const statusSchema = z
  .object({
    id: z.uuid(),
    label: z.string(),
    position: z.number().int(),
    isClosed: z.boolean(),
  })
  .openapi("Status")

export const statusListSchema = z
  .object({ data: z.array(statusSchema) })
  .openapi("StatusList")

export const assigneeSchema = z
  .object({
    id: z.uuid(),
    fullName: z.string(),
  })
  .openapi("Assignee")

export const assigneeListSchema = z
  .object({ data: z.array(assigneeSchema) })
  .openapi("AssigneeList")

const personHeaders = z.object({
  "x-identifier": z.string().min(1).max(80).openapi({
    description: "Internal or external identifier for the person this call acts as.",
  }),
})

const createHeaders = personHeaders.extend({
  "Idempotency-Key": z.string().min(1).max(200).openapi({
    description: "Required. The same key and body return the first response. A different body returns 409.",
  }),
})

const updateHeaders = personHeaders.extend({
  "If-Match": z.string().optional().openapi({
    description: "When present, the account is written only if this matches its ETag.",
  }),
})

const accountListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional().openapi({
    description: "Page size. Defaults to 50.",
  }),
  cursor: z.string().optional().openapi({
    description: "Opaque cursor from the previous page.",
  }),
  statusId: z.uuid().optional(),
  assigneeId: z.uuid().optional(),
})

const registry = new OpenAPIRegistry()

registry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
  description: "API key, sent as Authorization: Bearer.",
})

registry.registerComponent("securitySchemes", "apiKey", {
  type: "apiKey",
  in: "header",
  name: "x-api-key",
  description: "API key, sent as x-api-key.",
})

const security: Array<Record<string, string[]>> = [{ bearerAuth: [] }, { apiKey: [] }]

function problemContent() {
  return {
    "application/problem+json": { schema: problemSchema },
  }
}

function jsonContent(schema: z.ZodType) {
  return { "application/json": { schema } }
}

function denied() {
  return {
    401: { description: "The API key is missing or not valid.", content: problemContent() },
    403: { description: "The key cannot perform this operation as that person.", content: problemContent() },
  }
}

registry.registerPath({
  method: "get",
  path: "/api/v1/fields",
  operationId: "listFields",
  summary: "List intake fields",
  description:
    "The field catalog for this key's vertical. shape=flat returns one list of fields, and each field includes sectionName. shape=grouped returns sections, each with its fields. The revision hashes the catalog and is the same for both shapes.",
  tags: ["Catalog"],
  security,
  "x-scopes": ["fields:read"],
  request: { headers: personHeaders, query: fieldListQuery },
  responses: {
    200: { description: "The field catalog.", content: jsonContent(fieldCatalogSchema) },
    400: { description: "shape is missing or is not flat or grouped.", content: problemContent() },
    ...denied(),
  },
})

registry.registerPath({
  method: "get",
  path: "/api/v1/statuses",
  operationId: "listStatuses",
  summary: "List statuses",
  description: "Statuses on this key's vertical, in display order.",
  tags: ["Catalog"],
  security,
  "x-scopes": ["fields:read"],
  request: { headers: personHeaders },
  responses: {
    200: { description: "The statuses.", content: jsonContent(statusListSchema) },
    ...denied(),
  },
})

registry.registerPath({
  method: "get",
  path: "/api/v1/assignees",
  operationId: "listAssignees",
  summary: "List assignees",
  description:
    "People who can be assigned an account on this vertical. A sales caller only sees their reporting tree.",
  tags: ["Catalog"],
  security,
  "x-scopes": ["accounts:read"],
  request: { headers: personHeaders },
  responses: {
    200: { description: "The assignees.", content: jsonContent(assigneeListSchema) },
    ...denied(),
  },
})

registry.registerPath({
  method: "get",
  path: "/api/v1/accounts",
  operationId: "listAccounts",
  summary: "List accounts",
  description: "Accounts this person can see, newest update first.",
  tags: ["Accounts"],
  security,
  "x-scopes": ["accounts:read"],
  request: { headers: personHeaders, query: accountListQuery },
  responses: {
    200: { description: "A page of accounts.", content: jsonContent(accountListSchema) },
    400: { description: "The cursor or limit is not valid.", content: problemContent() },
    ...denied(),
  },
})

registry.registerPath({
  method: "get",
  path: "/api/v1/accounts/{accountId}",
  operationId: "getAccount",
  summary: "Get an account",
  description: "One account. The response ETag covers the account and its addresses.",
  tags: ["Accounts"],
  security,
  "x-scopes": ["accounts:read"],
  request: {
    headers: personHeaders,
    params: z.object({ accountId: z.uuid() }),
  },
  responses: {
    200: {
      description: "The account.",
      headers: z.object({
        ETag: z.string().openapi({ description: "Quoted revision of the account and its addresses." }),
      }),
      content: jsonContent(accountSchema),
    },
    404: { description: "That account is not visible to this person.", content: problemContent() },
    ...denied(),
  },
})

registry.registerPath({
  method: "post",
  path: "/api/v1/accounts",
  operationId: "createAccount",
  summary: "Create an account",
  description:
    "Creates the primary account for a new account group. Fields marked draft-required must be present. A missing status uses the first status on the vertical. A missing assignee uses the named person. An optional externalId stores the outside id on this vertical's sync profile. An optional routing object matches the account to one route and one signing template. Changing the route does not release an agreement.",
  tags: ["Accounts"],
  security,
  "x-scopes": ["accounts:create"],
  request: {
    headers: createHeaders,
    body: {
      required: true,
      content: { "application/json": { schema: accountCreateSchema } },
    },
  },
  responses: {
    201: {
      description: "The created account.",
      headers: z.object({ ETag: z.string() }),
      content: jsonContent(accountSchema),
    },
    400: { description: "The body or Idempotency-Key is not valid.", content: problemContent() },
    409: {
      description:
        "That Idempotency-Key was already used with a different body, that outside id is already used on another account, or more than one route or template matches.",
      content: problemContent(),
    },
    413: { description: "The JSON body is larger than 256 KB.", content: problemContent() },
    422: { description: "The account did not pass validation.", content: problemContent() },
    ...denied(),
  },
})

registry.registerPath({
  method: "patch",
  path: "/api/v1/accounts/{accountId}",
  operationId: "updateAccount",
  summary: "Update an account",
  description:
    "Omitted properties stay. Null clears a property. A value replaces it. The merged account must include every field marked required.",
  tags: ["Accounts"],
  security,
  "x-scopes": ["accounts:update"],
  request: {
    headers: updateHeaders,
    params: z.object({ accountId: z.uuid() }),
    body: {
      required: true,
      content: { "application/json": { schema: accountWriteSchema } },
    },
  },
  responses: {
    200: {
      description: "The updated account.",
      headers: z.object({ ETag: z.string() }),
      content: jsonContent(accountSchema),
    },
    400: { description: "The body is not valid JSON.", content: problemContent() },
    404: { description: "That account is not visible to this person.", content: problemContent() },
    412: { description: "If-Match does not match the current account.", content: problemContent() },
    413: { description: "The JSON body is larger than 256 KB.", content: problemContent() },
    422: { description: "The merged account did not pass validation.", content: problemContent() },
    ...denied(),
  },
})

registry.registerPath({
  method: "get",
  path: "/api/v1/signing-templates",
  operationId: "listSigningTemplates",
  summary: "List signing templates",
  description:
    "Enabled templates on this key's vertical. methods lists portal, email, or both. The template chooses the signing platform.",
  tags: ["Signing"],
  security,
  "x-scopes": ["signing:access"],
  request: { headers: personHeaders },
  responses: {
    200: { description: "The signing templates.", content: jsonContent(signingTemplateListSchema) },
    ...denied(),
  },
})

registry.registerPath({
  method: "get",
  path: "/api/v1/accounts/{accountId}/signature-requests",
  operationId: "listSignatureRequests",
  summary: "List signature requests",
  description: "Signature requests on this account, newest first.",
  tags: ["Signing"],
  security,
  "x-scopes": ["signing:access"],
  request: {
    headers: personHeaders,
    params: z.object({ accountId: z.uuid() }),
  },
  responses: {
    200: { description: "The signature requests.", content: jsonContent(signatureRequestListSchema) },
    404: { description: "That account is not visible to this person.", content: problemContent() },
    ...denied(),
  },
})

registry.registerPath({
  method: "post",
  path: "/api/v1/accounts/{accountId}/signature-requests",
  operationId: "releaseSignatureRequest",
  summary: "Release an agreement",
  description:
    "Sends the template to the account's signer. method is portal or email. When the account has a route, the template must be the one selected for the account or another template allowed on that route. An account with no route can use any enabled template on the vertical. The same Idempotency-Key and request return the first response.",
  tags: ["Signing"],
  security,
  "x-scopes": ["signing:access"],
  request: {
    headers: createHeaders,
    params: z.object({ accountId: z.uuid() }),
    body: {
      required: true,
      content: { "application/json": { schema: signatureReleaseSchema } },
    },
  },
  responses: {
    201: { description: "The signature request.", content: jsonContent(signatureRequestSchema) },
    400: { description: "The body or Idempotency-Key is not valid.", content: problemContent() },
    404: { description: "That account or template is not available.", content: problemContent() },
    409: {
      description: "That Idempotency-Key was already used with a different request, or a request is already being created.",
      content: problemContent(),
    },
    413: { description: "The JSON body is larger than 256 KB.", content: problemContent() },
    422: {
      description: "The agreement could not be released. A template that is not on the account's route is rejected.",
      content: problemContent(),
    },
    502: { description: "The signing platform did not accept the request.", content: problemContent() },
    ...denied(),
  },
})

registry.registerPath({
  method: "get",
  path: "/api/v1/signature-requests/{requestId}",
  operationId: "getSignatureRequest",
  summary: "Get a signature request",
  description: "One signature request, including status, delivery, and archive state.",
  tags: ["Signing"],
  security,
  "x-scopes": ["signing:access"],
  request: {
    headers: personHeaders,
    params: z.object({ requestId: z.uuid() }),
  },
  responses: {
    200: { description: "The signature request.", content: jsonContent(signatureRequestSchema) },
    404: { description: "That request is not visible to this person.", content: problemContent() },
    ...denied(),
  },
})

registry.registerPath({
  method: "post",
  path: "/api/v1/signature-requests/{requestId}/resend",
  operationId: "resendSignatureRequest",
  summary: "Resend an email invite",
  description: "Sends the email invite again. A portal request returns 422.",
  tags: ["Signing"],
  security,
  "x-scopes": ["signing:access"],
  request: {
    headers: personHeaders,
    params: z.object({ requestId: z.uuid() }),
  },
  responses: {
    200: { description: "The signature request.", content: jsonContent(signatureRequestSchema) },
    404: { description: "That request is not visible to this person.", content: problemContent() },
    409: { description: "This agreement is not waiting for a signature.", content: problemContent() },
    422: { description: "This request uses the portal, or it is not waiting for a signature.", content: problemContent() },
    502: { description: "The signing platform did not resend the invite.", content: problemContent() },
    ...denied(),
  },
})

let documentCache: ReturnType<OpenApiGeneratorV31["generateDocument"]> | null = null

export function openApiDocument() {
  documentCache ??= new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: "3.1.0",
    info: {
      title: "yourCRM API",
      version: "1.0.0",
      description:
        "Account operations for one vertical. The key chooses the vertical. Send the key as Authorization: Bearer or x-api-key, and name the person with x-identifier. Responses send Cache-Control: no-store and X-Request-Id.",
    },
    servers: [{ url: "/" }],
  })
  return documentCache
}

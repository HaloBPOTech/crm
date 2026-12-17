import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { accountCreateSchema, accountWriteSchema, openApiDocument, signatureReleaseSchema } from "./openapi.ts"

describe("openapi document", () => {
  const document = openApiDocument()
  const paths = document.paths ?? {}

  it("registers the account and signing operations", () => {
    assert.deepEqual(Object.keys(paths).sort(), [
      "/api/v1/accounts",
      "/api/v1/accounts/{accountId}",
      "/api/v1/accounts/{accountId}/signature-requests",
      "/api/v1/assignees",
      "/api/v1/fields",
      "/api/v1/signature-requests/{requestId}",
      "/api/v1/signature-requests/{requestId}/resend",
      "/api/v1/signing-templates",
      "/api/v1/statuses",
    ])
    assert.equal(paths["/api/v1/accounts"]?.get?.operationId, "listAccounts")
    assert.equal(paths["/api/v1/accounts"]?.post?.operationId, "createAccount")
    assert.equal(paths["/api/v1/accounts/{accountId}"]?.get?.operationId, "getAccount")
    assert.equal(paths["/api/v1/accounts/{accountId}"]?.patch?.operationId, "updateAccount")
    assert.equal(paths["/api/v1/signing-templates"]?.get?.operationId, "listSigningTemplates")
    assert.equal(
      paths["/api/v1/accounts/{accountId}/signature-requests"]?.post?.operationId,
      "releaseSignatureRequest",
    )
    assert.equal(paths["/api/v1/signature-requests/{requestId}"]?.get?.operationId, "getSignatureRequest")
    assert.equal(paths["/api/v1/signature-requests/{requestId}/resend"]?.post?.operationId, "resendSignatureRequest")
  })

  it("records the scope on each operation", () => {
    assert.deepEqual(paths["/api/v1/fields"]?.get?.["x-scopes"], ["fields:read"])
    assert.deepEqual(paths["/api/v1/assignees"]?.get?.["x-scopes"], ["accounts:read"])
    assert.deepEqual(paths["/api/v1/accounts"]?.post?.["x-scopes"], ["accounts:create"])
    assert.deepEqual(paths["/api/v1/accounts/{accountId}"]?.patch?.["x-scopes"], ["accounts:update"])
    assert.deepEqual(paths["/api/v1/signing-templates"]?.get?.["x-scopes"], ["signing:access"])
    assert.deepEqual(paths["/api/v1/signature-requests/{requestId}/resend"]?.post?.["x-scopes"], ["signing:access"])
  })

  it("requires flat or grouped on the field catalog", () => {
    const parameters = paths["/api/v1/fields"]?.get?.parameters ?? []
    const shape = parameters.find((parameter) => "name" in parameter && parameter.name === "shape")
    assert.ok(shape && "required" in shape && shape.required)
    assert.ok(shape && "schema" in shape && shape.schema && "enum" in shape.schema)
    if (shape && "schema" in shape && shape.schema && "enum" in shape.schema) {
      assert.deepEqual(shape.schema.enum, ["flat", "grouped"])
    }
  })

  it("accepts an optional outside id on create only", () => {
    assert.equal(accountCreateSchema.safeParse({}).success, true)
    assert.equal(accountCreateSchema.safeParse({ externalId: null }).success, true)
    assert.equal(accountCreateSchema.safeParse({ externalId: "  101935779  " }).success, true)
    assert.equal(accountCreateSchema.parse({ externalId: "  101935779  " }).externalId, "101935779")
    assert.equal(accountCreateSchema.safeParse({ externalId: "x".repeat(201) }).success, false)
    assert.equal(accountCreateSchema.safeParse({ externalId: "101", extra: true }).success, false)
    assert.equal(accountWriteSchema.safeParse({ externalId: "101" }).success, false)
    const schemas = document.components?.schemas ?? {}
    const createSchema = schemas.AccountCreate
    const writeSchema = schemas.AccountWrite
    assert.ok(createSchema && "properties" in createSchema && createSchema.properties && "externalId" in createSchema.properties)
    assert.ok(writeSchema && "properties" in writeSchema && writeSchema.properties && !("externalId" in writeSchema.properties))
    if (createSchema && "required" in createSchema && Array.isArray(createSchema.required)) {
      assert.equal(createSchema.required.includes("externalId"), false)
    }
  })

  it("accepts a routing bag on create and returns the matched route", () => {
    assert.equal(accountCreateSchema.safeParse({ routing: null }).success, true)
    assert.equal(accountCreateSchema.safeParse({ routing: {} }).success, true)
    assert.equal(accountCreateSchema.safeParse({ routing: { segment_id: "101" } }).success, true)
    assert.equal(accountCreateSchema.parse({ routing: { segment_id: " 101 " } }).routing?.segment_id, "101")
    assert.equal(accountCreateSchema.safeParse({ routing: { segment_id: ["101", "102"] } }).success, true)
    assert.equal(accountCreateSchema.safeParse({ routing: { catastrophic: true } }).success, true)
    assert.equal(accountCreateSchema.safeParse({ routing: { segment_id: 101 } }).success, false)
    assert.equal(accountCreateSchema.safeParse({ routing: { Segment: "101" } }).success, false)
    assert.equal(accountWriteSchema.safeParse({ routing: { segment_id: "101" } }).success, false)
    const schemas = document.components?.schemas ?? {}
    const account = schemas.Account
    const createSchema = schemas.AccountCreate
    const writeSchema = schemas.AccountWrite
    assert.ok(account && "properties" in account && account.properties && "routeId" in account.properties)
    assert.ok(account && "properties" in account && account.properties && "signingTemplateId" in account.properties)
    assert.ok(account && "properties" in account && account.properties && "routing" in account.properties)
    assert.ok(createSchema && "properties" in createSchema && createSchema.properties && "routing" in createSchema.properties)
    assert.ok(writeSchema && "properties" in writeSchema && writeSchema.properties && !("routing" in writeSchema.properties))
  })

  it("releases an agreement with a template and a method", () => {
    assert.equal(signatureReleaseSchema.safeParse({ templateId: "6f1e1b4a-6b1a-4c2a-9c1a-1b1a1c1d1e1f", method: "portal" }).success, true)
    assert.equal(signatureReleaseSchema.safeParse({ templateId: "6f1e1b4a-6b1a-4c2a-9c1a-1b1a1c1d1e1f", method: "email" }).success, true)
    assert.equal(signatureReleaseSchema.safeParse({ templateId: "6f1e1b4a-6b1a-4c2a-9c1a-1b1a1c1d1e1f", method: "sms" }).success, false)
    assert.equal(
      signatureReleaseSchema.safeParse({
        templateId: "6f1e1b4a-6b1a-4c2a-9c1a-1b1a1c1d1e1f",
        method: "portal",
        provider: "signnow",
      }).success,
      false,
    )
  })

  it("accepts a bearer token or an API key header", () => {
    const schemes = document.components?.securitySchemes ?? {}
    assert.equal(schemes.bearerAuth && "type" in schemes.bearerAuth && schemes.bearerAuth.type, "http")
    assert.equal(schemes.apiKey && "type" in schemes.apiKey && schemes.apiKey.type, "apiKey")
  })
})

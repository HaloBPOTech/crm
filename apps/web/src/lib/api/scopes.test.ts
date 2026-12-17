import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { canNameOnVertical, normalizeApiScopes } from "./scopes.ts"

describe("api scopes", () => {
  it("keeps a chosen scope in catalog order", () => {
    assert.deepEqual(normalizeApiScopes(["fields:read", "accounts:read", "accounts:read"]), [
      "accounts:read",
      "fields:read",
    ])
  })

  it("accepts form access after the account scopes", () => {
    assert.deepEqual(normalizeApiScopes(["form:access", "accounts:update"]), [
      "accounts:update",
      "form:access",
    ])
  })

  it("accepts signing access", () => {
    assert.deepEqual(normalizeApiScopes(["signing:access", "accounts:read"]), [
      "accounts:read",
      "signing:access",
    ])
  })

  it("rejects an empty list and an unknown scope", () => {
    assert.equal(normalizeApiScopes([]), null)
    assert.equal(normalizeApiScopes(null), null)
    assert.equal(normalizeApiScopes(["accounts:read", "accounts:delete"]), null)
  })

  it("lets a manager or accounting user be named without a membership", () => {
    assert.equal(canNameOnVertical("admin", false), true)
    assert.equal(canNameOnVertical("super_admin", false), true)
    assert.equal(canNameOnVertical("accounting", false), true)
  })

  it("requires a salesperson to still be on the vertical", () => {
    assert.equal(canNameOnVertical("sales", true), true)
    assert.equal(canNameOnVertical("sales", false), false)
  })
})

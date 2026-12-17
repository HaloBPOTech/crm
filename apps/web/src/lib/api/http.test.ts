import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  JSON_BODY_LIMIT,
  ifMatch,
  problem,
  quotedEtag,
  readCursor,
  readJsonBody,
  readLimit,
  requestId,
} from "./http.ts"

describe("api http", () => {
  it("builds a problem document", () => {
    const body = problem(422, "validation", "Validation failed", "One or more fields are invalid.", [
      { field: "fields.first_name", code: "required", message: "First name must be at least 2 characters." },
    ])
    assert.equal(body.type, "urn:yourcrm:error:validation")
    assert.equal(body.status, 422)
    assert.equal(body.errors.length, 1)
  })

  it("keeps a safe request id and replaces anything else", () => {
    const kept = new Request("http://localhost/api/v1/accounts", {
      headers: { "x-request-id": "req-1" },
    })
    assert.equal(requestId(kept), "req-1")
    const replaced = new Request("http://localhost/api/v1/accounts", {
      headers: { "x-request-id": "has spaces" },
    })
    assert.notEqual(requestId(replaced), "has spaces")
  })

  it("quotes an etag and reads If-Match without the quotes", () => {
    assert.equal(quotedEtag("abc"), '"abc"')
    const request = new Request("http://localhost/api/v1/accounts/1", {
      headers: { "if-match": '"abc"' },
    })
    assert.equal(ifMatch(request), "abc")
    assert.equal(ifMatch(new Request("http://localhost/api/v1/accounts/1")), null)
  })

  it("accepts a cursor from the database format", () => {
    const raw = "2026-12-10 17:19:00.123456|57843fe4-fa67-4491-9454-8213fa9b3a5f"
    const cursor = Buffer.from(raw, "utf8").toString("base64")
    assert.equal(readCursor(cursor), cursor)
    assert.equal(readCursor(null), null)
    assert.equal(readCursor("not-a-cursor"), "invalid")
  })

  it("defaults the page size and rejects a page outside 1 to 100", () => {
    assert.equal(readLimit(null), 50)
    assert.equal(readLimit("25"), 25)
    assert.equal(readLimit("0"), "invalid")
    assert.equal(readLimit("101"), "invalid")
  })

  it("reads a small JSON body", async () => {
    const request = new Request("http://localhost/api/v1/accounts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fields: { first_name: "Ada" } }),
    })
    const result = await readJsonBody(request)
    assert.equal(result.ok, true)
    if (result.ok) assert.deepEqual(result.value, { fields: { first_name: "Ada" } })
  })

  it("rejects a JSON body over 256 KB", async () => {
    const request = new Request("http://localhost/api/v1/accounts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "x".repeat(JSON_BODY_LIMIT + 1),
    })
    const result = await readJsonBody(request)
    assert.equal(result.ok, false)
    if (!result.ok) {
      assert.equal(result.response.status, 413)
      assert.equal(result.response.headers.get("content-type"), "application/problem+json")
      assert.equal(result.response.headers.get("cache-control"), "no-store")
    }
  })

  it("rejects JSON that does not parse", async () => {
    const request = new Request("http://localhost/api/v1/accounts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    })
    const result = await readJsonBody(request)
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.response.status, 400)
  })
})

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { rewriteSigningLinks } from "./signing-links.ts"

describe("signing links", () => {
  it("turns a portal path into a link on this server", () => {
    const rewritten = rewriteSigningLinks(
      {
        status: 201,
        body: { id: "request", signingLink: "/sign/request" },
        etag: null,
      },
      "http://localhost:3000",
    )
    assert.equal(
      rewritten && typeof rewritten === "object" && !Array.isArray(rewritten) && rewritten.body &&
        typeof rewritten.body === "object" && !Array.isArray(rewritten.body) &&
        rewritten.body.signingLink,
      "http://localhost:3000/sign/request",
    )
  })

  it("drops a provider url and leaves errors unchanged", () => {
    const dropped = rewriteSigningLinks(
      {
        status: 200,
        body: { data: [{ signingLink: "https://example.test/invite" }, { signingLink: null }] },
        etag: null,
      },
      "http://localhost:3000",
    )
    const body = dropped && typeof dropped === "object" && !Array.isArray(dropped) ? dropped.body : null
    const data = body && typeof body === "object" && !Array.isArray(body) ? body.data : null
    assert.ok(Array.isArray(data))
    assert.equal(data[0] && typeof data[0] === "object" && !Array.isArray(data[0]) && data[0].signingLink, null)
    assert.equal(data[1] && typeof data[1] === "object" && !Array.isArray(data[1]) && data[1].signingLink, null)

    const error = {
      status: 422,
      body: { detail: "This request uses the portal.", signingLink: "/sign/request" },
      etag: null,
    }
    assert.equal(rewriteSigningLinks(error, "http://localhost:3000"), error)
  })
})

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { apiSecretPrefix, hashApiSecret, newApiSecret } from "./secret.ts"

describe("api secrets", () => {
  it("builds a prefix from the start of the secret", () => {
    const { secret, prefix } = newApiSecret()
    assert.equal(secret.startsWith("ycrm_"), true)
    assert.equal(prefix, apiSecretPrefix(secret))
    assert.equal(prefix.length, "ycrm_".length + 8)
  })

  it("hashes the same secret to the same value", () => {
    const { secret } = newApiSecret()
    assert.equal(hashApiSecret(secret), hashApiSecret(secret))
    assert.notEqual(hashApiSecret(secret), hashApiSecret(`${secret}x`))
  })

  it("rejects a secret without the key mark", () => {
    assert.equal(apiSecretPrefix("id_abc12345"), null)
  })
})

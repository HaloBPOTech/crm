import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { chargeStatusLabel, dollarsToCents, formatDollars, formatDueOn, parseDueOn } from "./money.ts"

describe("charge amounts", () => {
  it("reads dollars and cents", () => {
    assert.equal(dollarsToCents("1500"), 150_000)
    assert.equal(dollarsToCents("$1,500.50"), 150_050)
    assert.equal(dollarsToCents("0"), null)
    assert.equal(dollarsToCents("12.345"), null)
  })

  it("formats cents as dollars", () => {
    assert.equal(formatDollars(150_050), "$1,500.50")
  })

  it("names a paid charge by how it was paid", () => {
    assert.equal(chargeStatusLabel("paid", "check"), "Paid · Check")
    assert.equal(chargeStatusLabel("processing"), "Bank payment processing")
  })

  it("keeps a calendar due date", () => {
    assert.equal(parseDueOn("2026-12-31"), "2026-12-31")
    assert.equal(parseDueOn("2026-02-31"), null)
    assert.equal(formatDueOn("2026-12-31"), "Dec 31, 2026")
  })
})

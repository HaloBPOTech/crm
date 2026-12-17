import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { applyMappings, blockedHostname, extractValues, fillTemplate, requestUrl } from "./model.ts"

describe("sync templates", () => {
  it("fills the outside id and a field", () => {
    const filled = fillTemplate(
      "https://example.com/leads/{{external_id}}?state={{field:incident_state}}",
      "lead-9",
      { incident_state: "tn" },
    )
    assert.equal(filled, "https://example.com/leads/lead-9?state=tn")
  })

  it("refuses local and private addresses", () => {
    assert.equal(requestUrl("http://example.com/a", "1", {}).error, "Use an https address.")
    assert.equal(requestUrl("https://localhost/a", "1", {}).error, "That address is not allowed.")
    assert.equal(requestUrl("https://10.1.1.1/a", "1", {}).error, "That address is not allowed.")
    assert.equal(requestUrl("https://192.168.1.8/a", "1", {}).error, "That address is not allowed.")
    assert.equal(blockedHostname("127.0.0.1"), true)
    assert.equal(requestUrl("https://example.com/a", "1", {}).error, null)
  })
})

describe("sync mapping", () => {
  const targets = [
    { key: "full_name", label: "Full name", fieldType: "text", multiple: false, options: [] },
    { key: "incident_state", label: "Incident state", fieldType: "select", multiple: false, options: ["TN", "MD"] },
    { key: "phone", label: "Phone", fieldType: "phone", multiple: false, options: [] },
  ]

  it("writes mapped values and skips a choice that is not allowed", () => {
    const extracted = extractValues(
      { lead: { name: " ada ", state: "tn" } },
      [
        { key: "name", selector: "lead.name", fallback: "" },
        { key: "state", selector: "lead.state", fallback: "TN" },
      ],
    )
    const result = applyMappings({
      current: { phone: "555" },
      extracted,
      mappings: [
        { sourceKey: "name", fieldKey: "full_name", overwrite: "always", transform: "trim" },
        { sourceKey: "state", fieldKey: "incident_state", overwrite: "always", transform: "upper" },
        { sourceKey: "missing", fieldKey: "phone", overwrite: "only_empty", transform: "direct" },
      ],
      targets,
    })
    assert.equal(result.intake.full_name, "ada")
    assert.equal(result.intake.incident_state, "TN")
    assert.equal(result.intake.phone, "555")
    assert.equal(result.skipped.some((row) => row.key === "phone" && row.reason === "was empty"), true)
  })

  it("stores yes, no, and 1 as booleans", () => {
    const extracted = extractValues(
      { flags: { attorney: true, cited: 0, work: "YES", settlement: "no" } },
      [
        { key: "attorney", selector: "flags.attorney", fallback: "" },
        { key: "cited", selector: "flags.cited", fallback: "" },
        { key: "work", selector: "flags.work", fallback: "" },
        { key: "settlement", selector: "flags.settlement", fallback: "" },
      ],
    )
    const result = applyMappings({
      current: {},
      extracted,
      mappings: [
        { sourceKey: "attorney", fieldKey: "has_attorney", overwrite: "always", transform: "direct" },
        { sourceKey: "cited", fieldKey: "cited", overwrite: "always", transform: "direct" },
        { sourceKey: "work", fieldKey: "missed_work", overwrite: "always", transform: "direct" },
        { sourceKey: "settlement", fieldKey: "accepted_a_settlement", overwrite: "always", transform: "lower" },
      ],
      targets: [
        { key: "has_attorney", label: "Has attorney", fieldType: "boolean", multiple: false, options: [] },
        { key: "cited", label: "Cited", fieldType: "boolean", multiple: false, options: [] },
        { key: "missed_work", label: "Missed work", fieldType: "boolean", multiple: false, options: [] },
        { key: "accepted_a_settlement", label: "Accepted a settlement", fieldType: "boolean", multiple: false, options: [] },
      ],
    })
    assert.equal(result.intake.has_attorney, true)
    assert.equal(result.intake.cited, false)
    assert.equal(result.intake.missed_work, true)
    assert.equal(result.intake.accepted_a_settlement, false)
  })

  it("leaves a filled field alone when overwrite is only empty", () => {
    const result = applyMappings({
      current: { full_name: "Kept" },
      extracted: { name: "Ada" },
      mappings: [{ sourceKey: "name", fieldKey: "full_name", overwrite: "only_empty", transform: "direct" }],
      targets,
    })
    assert.equal(result.intake.full_name, "Kept")
    assert.equal(result.written.length, 0)
  })
})

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { formConfirmReport } from "./form-report.ts"

describe("form confirm report", () => {
  it("is ready only after a sync and a complete form", () => {
    const ready = formConfirmReport({
      syncOk: true,
      syncNote: "Synced from Omni Real Sync.",
      written: [{ label: "Phone", value: "555" }],
      skipped: [],
      missing: [],
    })
    assert.equal(ready.ready, true)
    assert.equal(ready.title, "Form is complete")

    const gaps = formConfirmReport({
      syncOk: true,
      syncNote: "Synced from Omni Real Sync.",
      written: [],
      skipped: [],
      missing: [{ key: "email", label: "Email", message: "Email is required." }],
    })
    assert.equal(gaps.ready, false)
    assert.equal(gaps.summary, "Fill the required fields, then confirm again.")

    const failed = formConfirmReport({
      syncOk: false,
      syncNote: "No outside id is saved, so the sync did not run.",
      written: [],
      skipped: [],
      missing: [{ key: "email", label: "Email", message: "Email is required." }],
    })
    assert.equal(failed.ready, false)
    assert.equal(failed.summary, "No outside id is saved, so the sync did not run.")
  })
})
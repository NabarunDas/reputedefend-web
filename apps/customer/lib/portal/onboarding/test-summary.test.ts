import { describe, expect, it } from "vitest"
import { currentTestSummary, type TestSummary } from "./test-summary"

const older: TestSummary = {
  summaryId: "11111111-1111-4111-8111-111111111111",
  locationId: "22222222-2222-4222-8222-222222222222",
  createdAt: "2026-12-01T00:00:00.000Z",
  summary: "Older summary",
  label: "controlled_test",
}
const newer: TestSummary = {
  ...older,
  summaryId: "33333333-3333-4333-8333-333333333333",
  createdAt: "2026-12-10T00:00:00.000Z",
  summary: "Newer summary",
}

describe("currentTestSummary", () => {
  it("shows the newest summary at the location and leaves another location alone", () => {
    const other: TestSummary = { ...newer, locationId: "44444444-4444-4444-8444-444444444444", summary: "Other location" }
    expect(currentTestSummary([older, newer, other], older.locationId)?.summaryId).toBe(newer.summaryId)
    expect(currentTestSummary([newer, older], older.locationId)?.summary).toBe("Newer summary")
    expect(currentTestSummary([other], older.locationId)).toBeNull()
  })
})

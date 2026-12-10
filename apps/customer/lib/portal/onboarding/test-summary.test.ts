import { describe, expect, it } from "vitest"
import { composeSummary } from "../../../../telloya/lib/voice/lead"
import { currentTestSummary, testSummaryRows, type TestSummary } from "./test-summary"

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

const captured = {
  callerName: "Sam Rivera",
  callbackNumber: "+447700900111",
  serviceRequested: "Fix a leak",
  jobLocation: "12 High Street",
  callbackWindow: "Tomorrow morning",
}

const labelledSummary = composeSummary({
  ...captured,
  summary: null,
  enquiryKind: "actionable_enquiry",
  followUpRequested: true,
  captureComplete: true,
  capturedAnswers: [],
}, "Controlled test summary.")

function row(summary: string): TestSummary {
  return {
    ...older,
    ...captured,
    summary,
  }
}

function valueCount(rows: { label: string; value: string }[], value: string): number {
  return rows.filter(item => item.value === value || item.value.split("\n").includes(value)).length
}

describe("currentTestSummary", () => {
  it("shows the newest summary at the location and leaves another location alone", () => {
    const other: TestSummary = { ...newer, locationId: "44444444-4444-4444-8444-444444444444", summary: "Other location" }
    expect(currentTestSummary([older, newer, other], older.locationId)?.summaryId).toBe(newer.summaryId)
    expect(currentTestSummary([newer, older], older.locationId)?.summary).toBe("Newer summary")
    expect(currentTestSummary([other], older.locationId)).toBeNull()
  })
})

describe("testSummaryRows", () => {
  it("shows labelled captured fields once and keeps follow-up plus other residual narrative", () => {
    expect(labelledSummary).toContain("Follow-up requested.")
    const rows = testSummaryRows(row(labelledSummary))
    expect(rows).toEqual([
      { label: "Caller", value: "Sam Rivera" },
      { label: "Confirmed callback number", value: "+447700900111" },
      { label: "Request", value: "Fix a leak" },
      { label: "Job location", value: "12 High Street" },
      { label: "Callback preference", value: "Tomorrow morning" },
      { label: "Summary", value: "Follow-up requested." },
    ])
    expect(valueCount(rows, "Sam Rivera")).toBe(1)
    expect(valueCount(rows, "+447700900111")).toBe(1)
    expect(valueCount(rows, "Fix a leak")).toBe(1)
    expect(valueCount(rows, "12 High Street")).toBe(1)
    expect(valueCount(rows, "Tomorrow morning")).toBe(1)
    expect(rows.some(item => item.value.includes("Caller: Sam Rivera"))).toBe(false)
    expect(rows.some(item => item.value === labelledSummary)).toBe(false)
  })

  it("keeps the full stored summary for unknown narrative formats", () => {
    const narrative = "Caller asked about a leak.\nPlease ring back."
    const rows = testSummaryRows(row(narrative))
    expect(rows.find(item => item.label === "Summary")?.value).toBe(narrative)
    expect(rows.find(item => item.label === "Caller")?.value).toBe("Sam Rivera")
  })
})

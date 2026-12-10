export type TestSummary = {
  locationId: string
  summary: string
  label: "controlled_test"
  viewed?: boolean
  callerName?: string | null
  callbackNumber?: string | null
  serviceRequested?: string | null
  jobLocation?: string | null
  callbackWindow?: string | null
}

export function testSummaryRows(summary: TestSummary): { label: string; value: string }[] {
  const optional = [
    ["Caller", summary.callerName],
    ["Confirmed callback number", summary.callbackNumber],
    ["Request", summary.serviceRequested],
    ["Job location", summary.jobLocation],
    ["Callback preference", summary.callbackWindow],
  ] as const
  const rows = optional.flatMap(([label, value]) =>
    typeof value === "string" && value.trim().length > 0 ? [{ label, value: value.trim() }] : [],
  )
  return [...rows, { label: "Summary", value: summary.summary }]
}

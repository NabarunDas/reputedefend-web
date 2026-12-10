export type TestSummary = {
  summaryId?: string
  locationId: string
  createdAt?: string | null
  summary: string
  label: "controlled_test"
  viewed?: boolean
  callerName?: string | null
  callbackNumber?: string | null
  serviceRequested?: string | null
  jobLocation?: string | null
  callbackWindow?: string | null
}

/** The summary on screen for one location. The newest createdAt wins. */
export function currentTestSummary(summaries: readonly TestSummary[], locationId: string): TestSummary | null {
  const matches = summaries.filter(item => item.locationId === locationId && item.label === "controlled_test")
  if (matches.length === 0) return null
  return matches.reduce((latest, item) => (item.createdAt ?? "") >= (latest.createdAt ?? "") ? item : latest)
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

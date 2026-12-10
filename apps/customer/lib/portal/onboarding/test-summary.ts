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

const STRUCTURED_FIELDS = [
  { key: "callerName", labels: ["Caller"] },
  { key: "callbackNumber", labels: ["Confirmed callback number", "Callback number"] },
  { key: "serviceRequested", labels: ["Request"] },
  { key: "jobLocation", labels: ["Job location"] },
  { key: "callbackWindow", labels: ["Callback preference"] },
] as const

/** The summary on screen for one location. The newest createdAt wins. */
export function currentTestSummary(summaries: readonly TestSummary[], locationId: string): TestSummary | null {
  const matches = summaries.filter(item => item.locationId === locationId && item.label === "controlled_test")
  if (matches.length === 0) return null
  return matches.reduce((latest, item) => (item.createdAt ?? "") >= (latest.createdAt ?? "") ? item : latest)
}

function fieldValue(summary: TestSummary, key: (typeof STRUCTURED_FIELDS)[number]["key"]): string | null {
  const value = summary[key]
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
}

function isExactLabelledDuplicate(line: string, summary: TestSummary): boolean {
  const trimmed = line.trim()
  if (trimmed.length === 0) return false
  return STRUCTURED_FIELDS.some(field => {
    const value = fieldValue(summary, field.key)
    if (!value) return false
    return field.labels.some(label => trimmed === `${label}: ${value}`)
  })
}

/**
 * Structured captured fields once, then only residual summary lines that are not
 * an exact labelled duplicate. Unknown formats keep the stored summary in full.
 */
export function testSummaryRows(summary: TestSummary): { label: string; value: string }[] {
  const structured = STRUCTURED_FIELDS.flatMap(field => {
    const value = fieldValue(summary, field.key)
    return value ? [{ label: field.labels[0], value }] : []
  })
  const lines = summary.summary.split("\n")
  const recognised = lines.some(line => isExactLabelledDuplicate(line, summary))
  if (!recognised) {
    const stored = summary.summary
    return stored.trim().length > 0 ? [...structured, { label: "Summary", value: stored }] : structured
  }
  const residual = lines.filter(line => line.trim().length > 0 && !isExactLabelledDuplicate(line, summary))
  if (residual.length === 0) return structured
  return [...structured, { label: "Summary", value: residual.join("\n") }]
}

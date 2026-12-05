/**
 * Customer-facing Telloya workspace projections.
 * Selectors are opaque. Provider refs, receipts, recordings and transcripts
 * are never part of this contract.
 */

export type TelloyaServiceStatus =
  | "active"
  | "pilot"
  | "setup"
  | "pending"
  | "suspended"
  | "ended"
  | "unavailable"

export type TelloyaMetricState = "ready" | "zero" | "unavailable" | "pending"

export type TelloyaLocationOption = {
  selector: string
  name: string
  businessName: string
}

export type TelloyaWorkspaceScope = {
  asOf: string
  status: TelloyaServiceStatus
  statusLabel: string
  nextAction: string | null
  businessName: string
  locations: TelloyaLocationOption[]
  selectedLocationSelector: string | null
  planLabel: string | null
}

export type TelloyaOverview = TelloyaWorkspaceScope & {
  callsHandled: { state: TelloyaMetricState; value: number | null; label: string }
  enquiriesCaptured: { state: TelloyaMetricState; value: number | null; label: string }
  minutesRemaining: { state: TelloyaMetricState; value: number | null; label: string }
  recentEnquiries: TelloyaEnquirySummary[]
  periodLabel: string | null
}

export type TelloyaCallStatus = "completed" | "incomplete" | "failed" | "unavailable"

export type TelloyaCallSummary = {
  selector: string
  occurredAt: string
  durationSeconds: number | null
  locationName: string
  status: TelloyaCallStatus
  statusLabel: string
}

export type TelloyaEnquiryKind =
  | "actionable_enquiry"
  | "information"
  | "incomplete"
  | "failed"
  | "unknown"

export type TelloyaCapturedAnswer = {
  key: string
  label: string
  value: string
}

export type TelloyaEnquirySummary = {
  selector: string
  createdAt: string
  callerName: string | null
  serviceRequested: string | null
  incomplete: boolean
  locationName: string
  summaryPreview: string | null
}

export type TelloyaEnquiryDetail = TelloyaEnquirySummary & {
  callbackNumber: string | null
  jobLocation: string | null
  callbackWindow: string | null
  summary: string | null
  enquiryKind: TelloyaEnquiryKind | null
  followUpRequested: boolean | null
  captureComplete: boolean | null
  analysisPending: boolean | null
  capturedAnswers: TelloyaCapturedAnswer[]
}

export type TelloyaListPage<T> = {
  items: T[]
  total: number
  limit: number
  offset: number
  hasMore: boolean
}

export type TelloyaUsageView = {
  asOf: string
  periodLabel: string
  includedMinutes: number | null
  usedMinutes: number | null
  remainingMinutes: number | null
  metricState: TelloyaMetricState
  overageOptIn: boolean | null
  overageRateMinor: number | null
  overageCapMinor: number | null
  notes: string[]
}

export type TelloyaSettingsView = {
  asOf: string
  status: TelloyaServiceStatus
  statusLabel: string
  planLabel: string | null
  businessName: string
  locations: TelloyaLocationOption[]
  forwardingStatus: string | null
  receptionistCapabilities: string[]
  billingHref: string
  supportHref: string
  notes: string[]
}

export type TelloyaWorkspaceRead<T> =
  | { status: "ready"; data: T }
  | { status: "unavailable"; reason?: string }
  | { status: "unauthorized" }
  | { status: "unauthenticated" }
  | { status: "closed" }

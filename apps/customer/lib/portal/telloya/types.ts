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

export type TelloyaActivityPoint = {
  label: string
  calls: number
}

export type TelloyaOverview = TelloyaWorkspaceScope & {
  receptionistName: string | null
  callsHandled: { state: TelloyaMetricState; value: number | null; label: string }
  enquiriesCaptured: { state: TelloyaMetricState; value: number | null; label: string }
  minutesRemaining: { state: TelloyaMetricState; value: number | null; label: string }
  recentEnquiries: TelloyaEnquirySummary[]
  periodLabel: string | null
  /** Present only when a caller supplied real daily counts. Authenticated reads leave this null. */
  activity: TelloyaActivityPoint[] | null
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

export type TelloyaEnquiryReviewStatus = "new" | "reviewed" | "resolved"

export type TelloyaEnquirySummary = {
  selector: string
  createdAt: string
  callerName: string | null
  serviceRequested: string | null
  incomplete: boolean
  locationName: string
  summaryPreview: string | null
  reviewStatus: TelloyaEnquiryReviewStatus | null
  reviewNote: string | null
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
  includedSeconds?: number | null
  usedSeconds?: number | null
  remainingSeconds?: number | null
  metricState: TelloyaMetricState
  overageOptIn: boolean | null
  overageRateMinor: number | null
  overageCapMinor: number | null
  notes: string[]
  connectionMethod?: "existing_forwarding" | "managed_business_number" | "unknown"
  managedNumberDisplay?: string | null
  managedNumberStatus?: "pending" | "configured" | "connected" | null
  routingIncludedMinutes?: number | null
  routingUsedMinutes?: number | null
  routingRemainingMinutes?: number | null
  routingIncludedSeconds?: number | null
  routingUsedSeconds?: number | null
  routingRemainingSeconds?: number | null
  routingPeriodEnd?: string | null
  destinationMobileMasked?: string | null
}

export type TelloyaPublishedReceptionist = {
  greeting: string
  voice: string
  language: string
  accent: string
  hoursNote: string
}

export type TelloyaSettingsView = {
  asOf: string
  status: TelloyaServiceStatus
  statusLabel: string
  planLabel: string | null
  businessName: string
  locations: TelloyaLocationOption[]
  forwardingStatus: string | null
  receptionistName: string | null
  published: TelloyaPublishedReceptionist | null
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

import type {
  TelloyaCallSummary,
  TelloyaEnquiryDetail,
  TelloyaEnquirySummary,
  TelloyaLocationOption,
  TelloyaOverview,
  TelloyaSettingsView,
  TelloyaUsageView,
} from "./types"

const locations: TelloyaLocationOption[] = [
  { selector: "loc-workshop", name: "Workshop", businessName: "ABC Plumbing" },
  { selector: "loc-depot", name: "Depot", businessName: "ABC Plumbing" },
]

const enquiries: TelloyaEnquiryDetail[] = [
  {
    selector: "enq-1001",
    createdAt: "2026-12-01T14:22:00.000Z",
    callerName: "Sam Rivera",
    callbackNumber: "+44 7700 900123",
    serviceRequested: "Boiler service",
    jobLocation: "12 High Street",
    callbackWindow: "Tomorrow morning",
    incomplete: false,
    locationName: "Workshop",
    summaryPreview: "Caller asked for a boiler service and left a morning callback window.",
    summary: "Caller asked for a boiler service.\nThey left a morning callback window.",
    enquiryKind: "actionable_enquiry",
    followUpRequested: true,
    captureComplete: true,
    analysisPending: false,
    capturedAnswers: [{ key: "preferred_time", label: "Preferred time", value: "Tomorrow morning" }],
    reviewStatus: "new",
    reviewNote: null,
  },
  {
    selector: "enq-1002",
    createdAt: "2026-12-01T11:05:00.000Z",
    callerName: null,
    callbackNumber: "+44 7700 900456",
    serviceRequested: "Emergency leak",
    jobLocation: null,
    callbackWindow: null,
    incomplete: true,
    locationName: "Depot",
    summaryPreview: "Callback number captured. Name and job details were incomplete.",
    summary: "Callback number captured. Name and job details were incomplete.",
    enquiryKind: "incomplete",
    followUpRequested: null,
    captureComplete: false,
    analysisPending: false,
    capturedAnswers: [],
    reviewStatus: "new",
    reviewNote: null,
  },
]

const calls: TelloyaCallSummary[] = [
  {
    selector: "call-9001",
    occurredAt: "2026-12-01T14:20:00.000Z",
    durationSeconds: 186,
    locationName: "Workshop",
    status: "completed",
    statusLabel: "Completed",
  },
  {
    selector: "call-9002",
    occurredAt: "2026-12-01T11:03:00.000Z",
    durationSeconds: 74,
    locationName: "Depot",
    status: "incomplete",
    statusLabel: "Incomplete capture",
  },
  {
    selector: "call-9003",
    occurredAt: "2026-11-30T16:40:00.000Z",
    durationSeconds: null,
    locationName: "Workshop",
    status: "unavailable",
    statusLabel: "Duration unavailable",
  },
]

export type TelloyaFixtureState = "active" | "empty" | "pending" | "suspended" | "multi"

function enquirySummaries(): TelloyaEnquirySummary[] {
  return enquiries.map(({
    selector, createdAt, callerName, serviceRequested, incomplete, locationName, summaryPreview,
    reviewStatus, reviewNote,
  }) => ({
    selector, createdAt, callerName, serviceRequested, incomplete, locationName, summaryPreview,
    reviewStatus, reviewNote,
  }))
}

function resolveLocation(locationSelector?: string | null): TelloyaLocationOption {
  if (locationSelector) {
    const match = locations.find(item => item.selector === locationSelector)
    if (match) return match
  }
  return locations[0]
}

function filterCalls(locationName: string) {
  return calls.filter(item => item.locationName === locationName)
}

function filterEnquiries(locationName: string) {
  return enquirySummaries().filter(item => item.locationName === locationName)
}

function periodCountLabel(count: number, singular: string, plural: string) {
  if (count === 1) return `1 ${singular} this period`
  return `${count} ${plural} this period`
}

function forwardingFor(state: TelloyaFixtureState) {
  if (state === "pending") return "Call forwarding is not active yet."
  if (state === "suspended") return "Call forwarding is paused while this service is suspended. Historical records remain available."
  return "Forwarding from your own number is still outstanding and is not verified. A direct test and a delivered test notice do not verify it."
}

const SUSPENDED_NEXT_ACTION = "This Telloya service is suspended. New calls are paused. Historical calls, enquiries and usage remain available."

export function telloyaOverviewFixture(
  state: TelloyaFixtureState = "active",
  locationSelector?: string | null,
): TelloyaOverview {
  if (state === "empty") {
    return {
      asOf: "2026-12-01T18:00:00.000Z",
      status: "active",
      statusLabel: "Active",
      nextAction: "No incomplete enquiry captures for this location.",
      businessName: "ABC Plumbing",
      receptionistName: null,
      locations: [locations[0]],
      selectedLocationSelector: locations[0].selector,
      planLabel: "Basic plan",
      callsHandled: { state: "zero", value: 0, label: "This period" },
      enquiriesCaptured: { state: "zero", value: 0, label: "This period" },
      minutesRemaining: { state: "ready", value: 120, label: "120 min of 120 min remaining" },
      recentEnquiries: [],
      periodLabel: "1–31 Dec 2026",
      activity: null,
    }
  }
  if (state === "pending") {
    return {
      asOf: "2026-12-01T18:00:00.000Z",
      status: "setup",
      statusLabel: "Setup in progress",
      nextAction: "Finish setup with ProfileRelaunch before Telloya can take live calls.",
      businessName: "ABC Plumbing",
      receptionistName: null,
      locations: [locations[0]],
      selectedLocationSelector: locations[0].selector,
      planLabel: "Basic plan",
      callsHandled: { state: "unavailable", value: null, label: "Available once live" },
      enquiriesCaptured: { state: "unavailable", value: null, label: "Available once live" },
      minutesRemaining: { state: "pending", value: null, label: "Included minutes appear after activation" },
      recentEnquiries: [],
      periodLabel: null,
      activity: null,
    }
  }
  const selected = resolveLocation(locationSelector)
  const locationCalls = filterCalls(selected.name)
  const locationEnquiries = filterEnquiries(selected.name)
  const incomplete = locationEnquiries.find(item => item.incomplete)
  const historical = {
    asOf: "2026-12-01T18:00:00.000Z",
    businessName: "ABC Plumbing",
    receptionistName: "Suzzane" as string | null,
    locations: [...locations],
    selectedLocationSelector: selected.selector,
    planLabel: "Basic plan",
    callsHandled: {
      state: locationCalls.length === 0 ? "zero" as const : "ready" as const,
      value: locationCalls.length,
      label: periodCountLabel(locationCalls.length, "call", "calls"),
    },
    enquiriesCaptured: {
      state: locationEnquiries.length === 0 ? "zero" as const : "ready" as const,
      value: locationEnquiries.length,
      label: periodCountLabel(locationEnquiries.length, "enquiry", "enquiries"),
    },
    minutesRemaining: { state: "ready" as const, value: 94, label: "94 min of 120 min remaining" },
    recentEnquiries: locationEnquiries,
    periodLabel: "1–31 Dec 2026",
    activity: null as TelloyaOverview["activity"],
  }

  if (state === "suspended") {
    return {
      ...historical,
      status: "suspended",
      statusLabel: "Suspended",
      nextAction: SUSPENDED_NEXT_ACTION,
    }
  }

  return {
    ...historical,
    status: "active",
    statusLabel: "Active",
    nextAction: incomplete
      ? `Review the incomplete enquiry capture at ${selected.name}.`
      : "No incomplete enquiry captures for this location.",
  }
}

/** Labelled synthetic dashboard for visual review. Not an authenticated customer projection. */
export function telloyaShowcaseFixture(): TelloyaOverview {
  const base = telloyaOverviewFixture("active")
  return {
    ...base,
    status: "active",
    statusLabel: "Live",
    receptionistName: "Suzzane",
    callsHandled: { state: "ready", value: 48, label: "This month" },
    enquiriesCaptured: { state: "ready", value: 19, label: "This month" },
    minutesRemaining: { state: "ready", value: 34, label: "34 min of 120 min remaining" },
    activity: [
      { label: "Mon", calls: 4 },
      { label: "Tue", calls: 9 },
      { label: "Wed", calls: 5 },
      { label: "Thu", calls: 11 },
      { label: "Fri", calls: 8 },
      { label: "Sat", calls: 6 },
      { label: "Sun", calls: 5 },
    ],
  }
}

export function telloyaCallsFixture(
  state: TelloyaFixtureState = "active",
  locationSelector?: string | null,
): TelloyaCallSummary[] {
  if (state === "empty" || state === "pending") return []
  if (!locationSelector) return calls
  return filterCalls(resolveLocation(locationSelector).name)
}

export function telloyaEnquiriesFixture(
  state: TelloyaFixtureState = "active",
  locationSelector?: string | null,
): TelloyaEnquirySummary[] {
  if (state === "empty" || state === "pending") return []
  if (!locationSelector) return enquirySummaries()
  return filterEnquiries(resolveLocation(locationSelector).name)
}

export function telloyaEnquiryDetailFixture(selector: string): TelloyaEnquiryDetail | null {
  return enquiries.find(item => item.selector === selector) ?? null
}

export function telloyaUsageFixture(state: TelloyaFixtureState = "active"): TelloyaUsageView {
  if (state === "pending") {
    return {
      asOf: "2026-12-01T18:00:00.000Z",
      periodLabel: "Not started",
      includedMinutes: 120,
      usedMinutes: null,
      remainingMinutes: null,
      includedSeconds: 7200,
      usedSeconds: null,
      remainingSeconds: null,
      metricState: "pending",
      overageOptIn: false,
      overageRateMinor: 25,
      overageCapMinor: null,
      notes: [
        "Included minutes come from your accepted offer.",
        "Usage totals appear after Telloya is live and eligible calls are recorded.",
      ],
    }
  }
  if (state === "suspended") {
    return {
      asOf: "2026-12-01T18:00:00.000Z",
      periodLabel: "1–31 Dec 2026",
      includedMinutes: 120,
      usedMinutes: 26,
      remainingMinutes: 94,
      includedSeconds: 7200,
      usedSeconds: 1560,
      remainingSeconds: 5640,
      metricState: "ready",
      overageOptIn: true,
      overageRateMinor: 25,
      overageCapMinor: 1000,
      notes: [
        "New calls are paused while this Telloya service is suspended. Recorded usage is unchanged.",
        "Usage minutes are counted across your subscription.",
      ],
    }
  }
  if (state === "empty") {
    return {
      asOf: "2026-12-01T18:00:00.000Z",
      periodLabel: "1–31 Dec 2026",
      includedMinutes: 120,
      usedMinutes: 0,
      remainingMinutes: 120,
      includedSeconds: 7200,
      usedSeconds: 0,
      remainingSeconds: 7200,
      metricState: "zero",
      overageOptIn: false,
      overageRateMinor: 25,
      overageCapMinor: null,
      notes: [
        "Unused minutes do not roll over to the next period.",
        "Additional minutes are not included on this plan.",
      ],
    }
  }
  return {
    asOf: "2026-12-01T18:00:00.000Z",
    periodLabel: "1–31 Dec 2026",
    includedMinutes: 120,
    usedMinutes: 26,
    remainingMinutes: 94,
    includedSeconds: 7200,
    usedSeconds: 1560,
    remainingSeconds: 5640,
    metricState: "ready",
    overageOptIn: true,
    overageRateMinor: 25,
    overageCapMinor: 1000,
    notes: [
      "Usage minutes are counted across your subscription.",
      "Call and enquiry totals on the dashboard follow the selected location.",
      "Additional minutes are recorded only up to the accepted monthly limit. No payment is taken on this page.",
    ],
  }
}

export function telloyaSettingsFixture(state: TelloyaFixtureState = "active"): TelloyaSettingsView {
  const overview = telloyaOverviewFixture(state)
  return {
    asOf: overview.asOf,
    status: overview.status,
    statusLabel: overview.statusLabel,
    planLabel: overview.planLabel,
    businessName: overview.businessName,
    locations: overview.locations,
    forwardingStatus: forwardingFor(state),
    receptionistName: state === "active" || state === "multi" ? "Suzzane" : null,
    published: state === "active" || state === "multi" ? {
      greeting: "Good morning, ABC Plumbing, Suzzane speaking. How can I help?",
      voice: "Female",
      language: "English",
      accent: "British",
      hoursNote: "Monday to Friday, 8am to 5pm. Closed on bank holidays.",
    } : null,
    receptionistCapabilities: [
      "Capture caller name and callback number",
      "Record the service requested and preferred callback window",
      "Save a short enquiry summary when details are captured",
    ],
    billingHref: "/portal/payments",
    supportHref: "/portal/messages",
    notes: [
      "These capabilities describe what Telloya can capture for your business.",
      "Plan changes and cancellation are arranged through ProfileRelaunch support. This page cannot change your plan or cancel the service.",
      "Telephone and receptionist changes are handled with ProfileRelaunch.",
    ],
  }
}

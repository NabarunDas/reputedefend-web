import type {
  TelloyaCallSummary,
  TelloyaEnquiryDetail,
  TelloyaEnquirySummary,
  TelloyaOverview,
  TelloyaSettingsView,
  TelloyaUsageView,
} from "./types"

const locations = [
  { selector: "loc-workshop", name: "Workshop", businessName: "ABC Plumbing" },
  { selector: "loc-depot", name: "Depot", businessName: "ABC Plumbing" },
] as const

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
    summary: "Caller asked for a boiler service and left a morning callback window.",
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
  }) => ({
    selector, createdAt, callerName, serviceRequested, incomplete, locationName, summaryPreview,
  }))
}

export function telloyaOverviewFixture(state: TelloyaFixtureState = "active"): TelloyaOverview {
  if (state === "empty") {
    return {
      asOf: "2026-12-01T18:00:00.000Z",
      status: "active",
      statusLabel: "Active",
      nextAction: "No new enquiries need your attention.",
      businessName: "ABC Plumbing",
      locations: [locations[0]],
      selectedLocationSelector: locations[0].selector,
      planLabel: "Basic plan",
      callsHandled: { state: "zero", value: 0, label: "0 calls this period" },
      enquiriesCaptured: { state: "zero", value: 0, label: "0 enquiries this period" },
      minutesRemaining: { state: "ready", value: 120, label: "120 of 120 minutes remaining" },
      recentEnquiries: [],
      periodLabel: "1–31 Dec 2026",
    }
  }
  if (state === "pending") {
    return {
      asOf: "2026-12-01T18:00:00.000Z",
      status: "setup",
      statusLabel: "Setup in progress",
      nextAction: "Finish setup before Telloya can take live calls. Payment does not activate the service by itself.",
      businessName: "ABC Plumbing",
      locations: [locations[0]],
      selectedLocationSelector: locations[0].selector,
      planLabel: "Basic plan",
      callsHandled: { state: "unavailable", value: null, label: "Call counts unavailable until the service is live" },
      enquiriesCaptured: { state: "unavailable", value: null, label: "Enquiry counts unavailable until the service is live" },
      minutesRemaining: { state: "pending", value: null, label: "Included minutes will appear after activation" },
      recentEnquiries: [],
      periodLabel: null,
    }
  }
  if (state === "suspended") {
    return {
      asOf: "2026-12-01T18:00:00.000Z",
      status: "suspended",
      statusLabel: "Suspended",
      nextAction: "This Telloya service is suspended. Contact ProfileRelaunch if you need help.",
      businessName: "ABC Plumbing",
      locations: [locations[0]],
      selectedLocationSelector: locations[0].selector,
      planLabel: "Basic plan",
      callsHandled: { state: "unavailable", value: null, label: "Live call activity is paused while suspended" },
      enquiriesCaptured: { state: "unavailable", value: null, label: "Live enquiry activity is paused while suspended" },
      minutesRemaining: { state: "unavailable", value: null, label: "Usage is unavailable while suspended" },
      recentEnquiries: [],
      periodLabel: "1–31 Dec 2026",
    }
  }
  const multi = state === "multi"
  return {
    asOf: "2026-12-01T18:00:00.000Z",
    status: "active",
    statusLabel: "Active",
    nextAction: "Review the incomplete enquiry from Depot when you can.",
    businessName: "ABC Plumbing",
    locations: multi ? [...locations] : [locations[0]],
    selectedLocationSelector: locations[0].selector,
    planLabel: "Basic plan",
    callsHandled: { state: "ready", value: 3, label: "3 calls this period" },
    enquiriesCaptured: { state: "ready", value: 2, label: "2 enquiries this period" },
    minutesRemaining: { state: "ready", value: 94, label: "94 of 120 minutes remaining" },
    recentEnquiries: enquirySummaries(),
    periodLabel: "1–31 Dec 2026",
  }
}

export function telloyaCallsFixture(state: TelloyaFixtureState = "active"): TelloyaCallSummary[] {
  if (state === "empty" || state === "pending" || state === "suspended") return []
  return calls
}

export function telloyaEnquiriesFixture(state: TelloyaFixtureState = "active"): TelloyaEnquirySummary[] {
  if (state === "empty" || state === "pending" || state === "suspended") return []
  return enquirySummaries()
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
      metricState: "pending",
      overageOptIn: false,
      overageRateMinor: 25,
      overageCapMinor: null,
      notes: [
        "Included minutes come from the accepted offer.",
        "Usage totals appear after the service is active and eligible calls are recorded.",
      ],
    }
  }
  if (state === "suspended") {
    return {
      asOf: "2026-12-01T18:00:00.000Z",
      periodLabel: "1–31 Dec 2026",
      includedMinutes: 120,
      usedMinutes: null,
      remainingMinutes: null,
      metricState: "unavailable",
      overageOptIn: false,
      overageRateMinor: 25,
      overageCapMinor: null,
      notes: ["Usage is unavailable while this Telloya service is suspended."],
    }
  }
  if (state === "empty") {
    return {
      asOf: "2026-12-01T18:00:00.000Z",
      periodLabel: "1–31 Dec 2026",
      includedMinutes: 120,
      usedMinutes: 0,
      remainingMinutes: 120,
      metricState: "zero",
      overageOptIn: false,
      overageRateMinor: 25,
      overageCapMinor: null,
      notes: [
        "Unused minutes do not roll over.",
        "Additional minutes are not authorised on this offer.",
      ],
    }
  }
  return {
    asOf: "2026-12-01T18:00:00.000Z",
    periodLabel: "1–31 Dec 2026",
    includedMinutes: 120,
    usedMinutes: 26,
    remainingMinutes: 94,
    metricState: "ready",
    overageOptIn: true,
    overageRateMinor: 25,
    overageCapMinor: 1000,
    notes: [
      "Used minutes are subscription-wide for the trusted environment lane after recorded corrections.",
      "Call and enquiry counts on the dashboard stay location-scoped.",
      "Open reservations are not treated as final usage.",
      "Extra minutes are authorised at 25p per minute up to a £10.00 monthly cap. The cap is not a committed charge.",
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
    forwardingStatus: state === "active" || state === "multi" || state === "empty"
      ? "Forwarding instructions recorded. Live forwarding remains a separate activation step."
      : "Forwarding is not active yet.",
    receptionistCapabilities: [
      "Capture caller name and callback number",
      "Record service requested and callback window",
      "Store a short lead summary when captured",
    ],
    billingHref: "/portal/payments",
    supportHref: "/portal/messages",
    notes: [
      "Capabilities listed are supported capture features, not a live configuration dump.",
      "Plan changes and cancellation are handled through ProfileRelaunch support — this page does not invent self-service controls.",
      "Provider settings are not edited from the Customer Portal.",
    ],
  }
}

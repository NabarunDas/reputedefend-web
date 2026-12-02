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
      nextAction: "Finish setup with ProfileRelaunch before Telloya can take live calls.",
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
  return {
    asOf: "2026-12-01T18:00:00.000Z",
    status: "active",
    statusLabel: "Active",
    nextAction: "Review the incomplete enquiry from Depot when you can.",
    businessName: "ABC Plumbing",
    locations: [...locations],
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
      usedMinutes: null,
      remainingMinutes: null,
      metricState: "unavailable",
      overageOptIn: false,
      overageRateMinor: 25,
      overageCapMinor: null,
      notes: ["Usage details are paused while this Telloya service is suspended."],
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
    metricState: "ready",
    overageOptIn: true,
    overageRateMinor: 25,
    overageCapMinor: 1000,
    notes: [
      "Usage minutes are counted across your subscription.",
      "Dashboard call and enquiry counts stay limited to the selected location.",
      "In-progress calls are not counted as final usage until they complete.",
      "Additional minutes are available at 25p per minute, up to £10.00 this month.",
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
      ? "Call forwarding details are on file. Final activation is completed with ProfileRelaunch."
      : "Call forwarding is not active yet.",
    receptionistCapabilities: [
      "Capture caller name and callback number",
      "Record the service requested and preferred callback window",
      "Save a short enquiry summary when details are captured",
    ],
    billingHref: "/portal/payments",
    supportHref: "/portal/messages",
    notes: [
      "These capabilities describe what Telloya can capture for your business.",
      "Plan changes and cancellation are arranged through ProfileRelaunch support.",
      "Telephone and receptionist changes are handled with ProfileRelaunch.",
    ],
  }
}

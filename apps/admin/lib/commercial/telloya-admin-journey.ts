/**
 * Derived Telloya sales progress. It reads the enquiry the staff already have.
 * It does not replace the enquiry status or a subscription state.
 */

export const telloyaStages = [
  "enquiry",
  "demo",
  "quote",
  "sent",
  "response",
  "agreement",
  "payment",
  "setup",
  "active",
] as const

export type TelloyaStage = (typeof telloyaStages)[number]

export const telloyaStageLabels: Record<TelloyaStage, string> = {
  enquiry: "Enquiry",
  demo: "Demo",
  quote: "Quote",
  sent: "Offer Sent",
  response: "Customer Response",
  agreement: "Agreement",
  payment: "Payment",
  setup: "Setup",
  active: "Active",
}

export type TelloyaDemoStatus = "NOT_BOOKED" | "BOOKED" | "COMPLETED"
export type TelloyaOfferProgress = "none" | "draft" | "prepared" | "sent" | "amendment" | "accepted"
export type TelloyaPaymentProgress = "none" | "verifying" | "paid" | "failed"
export type TelloyaSetupProgress = "none" | "preparing" | "testing" | "ready" | "active"

export type TelloyaJourneySnapshot = {
  source?: string
  requestIntent?: string
  planTier?: string
  connectionPreference?: string
  guardLocationCount?: number
  assigned?: boolean
  nextAction?: string
  nextActionAt?: string | null
  purchaserStatus?: string
  demoStatus?: TelloyaDemoStatus
  offerStatus?: TelloyaOfferProgress
  agreementAccepted?: boolean
  paymentStatus?: TelloyaPaymentProgress
  paymentEligible?: boolean
  setupStatus?: TelloyaSetupProgress
}

export type TelloyaJourneyDemoRecord =
  | { availability: "closed" | "unavailable" }
  | { availability: "ready"; status: TelloyaDemoStatus }

export type TelloyaJourneyOfferRecord =
  | { availability: "closed" | "unavailable" | "no_offer" }
  | {
      availability: "ready"
      state: string
      amendments: { status: string }[]
      emailQueued?: boolean
      agreementAccepted?: boolean
      paymentStatus?: TelloyaPaymentProgress | "failed"
      paymentEligible?: boolean
      provisionState?: string | null
    }

const ACCEPTED_OFFER_STATES = new Set(["ACCEPTED", "PAYMENT_PENDING", "ACTIVE", "PAUSED", "PAST_DUE", "CANCEL_AT_PERIOD_END"])
const PAID_OFFER_STATES = new Set(["ACTIVE", "PAUSED", "PAST_DUE", "CANCEL_AT_PERIOD_END"])

export function telloyaSetupProgress(state: string | null | undefined): TelloyaSetupProgress {
  if (state === "LIVE") return "active"
  if (state === "READY_FOR_PROVIDER_VERIFICATION") return "ready"
  if (state === "TEST_REQUIRED" || state === "AWAITING_CONFIRMATION") return "testing"
  if (state && state !== "NOT_STARTED") return "preparing"
  return "none"
}

/** Overlay recorded demo and offer facts onto the enquiry snapshot. Banner and journey must share this. */
export function persistedTelloyaJourney(
  snapshot: TelloyaJourneySnapshot,
  demo: TelloyaJourneyDemoRecord,
  offer: TelloyaJourneyOfferRecord,
): TelloyaJourneySnapshot {
  const next: TelloyaJourneySnapshot = { ...snapshot }
  if (demo.availability === "ready") next.demoStatus = demo.status
  if (offer.availability !== "ready") return next
  const accepted = ACCEPTED_OFFER_STATES.has(offer.state)
  const offerStatus: TelloyaOfferProgress = offer.amendments.some(item => item.status === "REQUESTED")
    ? "amendment"
    : offer.state === "DRAFT"
      ? "draft"
      : offer.state === "OFFERED"
        ? offer.emailQueued ? "sent" : "prepared"
        : accepted
          ? "accepted"
          : "none"
  next.offerStatus = offerStatus
  next.agreementAccepted = offer.agreementAccepted ?? accepted
  next.paymentStatus = offer.paymentStatus === "failed"
    ? "failed"
    : offer.paymentStatus ?? (PAID_OFFER_STATES.has(offer.state) ? "paid" : offer.state === "PAYMENT_PENDING" ? "verifying" : "none")
  if (typeof offer.paymentEligible === "boolean") next.paymentEligible = offer.paymentEligible
  next.setupStatus = telloyaSetupProgress(offer.provisionState)
  return next
}

export type TelloyaJourneyProgress = {
  telloya: boolean
  planLabel: string
  requestLabel: string
  current: TelloyaStage
  next: string
  owner: string
  followUp: string
  stages: { id: TelloyaStage; label: string; state: "complete" | "current" | "upcoming" }[]
}

const PLAN_LABELS: Record<string, string> = {
  basic: "Basic",
  growth: "Growth",
  pro: "Pro",
  custom: "Custom",
}

export function telloyaPlanInterestLabel(planTier: string | undefined): string {
  const plan = (planTier ?? "").trim().toLowerCase()
  if (!plan) return "Plan to be confirmed"
  return PLAN_LABELS[plan] ?? plan
}

const WORKFLOW_PROMPTS = [
  "record whether the offline demonstration is booked.",
  "mark the demonstration booked after it is arranged offline.",
  "mark the demonstration completed only after it has actually finished.",
  "save or review the personalised quote. the completed demonstration opens the offer workspace automatically.",
  "review the saved quote, then approve & send offer when the gates pass.",
  "approve & send offer. the commercial offer is prepared and has not been queued.",
  "wait for the customer to review the current offer in the authenticated portal.",
  "review the amendment request. the sent offer stays unchanged until a new version is issued.",
  "the customer must accept the exact current terms. legal approval is still required before a real acceptance.",
  "payment is being verified. a return from checkout is not payment.",
  "the latest payment failed. do not start setup.",
  "awaiting customer payment — the customer can now complete secure payment.",
  "recurring payment stays closed until the accepted terms and tax treatment are approved.",
  "work through the existing setup checklist. going live stays blocked.",
  "awaiting customer business preferences. going live stays blocked.",
  "start service setup. going live stays blocked.",
  "the service is active only after an authorised transition. this preview does not perform that transition.",
  "record and verify the purchasing establishment. this is required before approve & send.",
  "arrange customer demonstration",
]

/** Admin-authored follow-up only. Stage prompts are derived from the recorded journey. */
export function telloyaAdministratorFollowUp(
  nextAction?: string,
  nextActionAt?: string | null,
): string | null {
  const text = nextAction?.trim() ?? ""
  if (!text) return null
  const lower = text.toLowerCase()
  if (WORKFLOW_PROMPTS.some(prompt => lower === prompt || lower.startsWith(prompt))) return null
  return nextActionAt ? `${text} · ${nextActionAt}` : text
}

export function enquiryFollowUpCopy(input: {
  telloya: boolean
  nextAction?: string
  nextActionAt?: string | null
  formatDate: (iso: string) => string
}): string {
  if (input.telloya) {
    return telloyaAdministratorFollowUp(input.nextAction, input.nextActionAt)
      ?? "No administrator follow-up recorded."
  }
  const action = input.nextAction || "No next action recorded."
  return input.nextActionAt ? `${action} · ${input.formatDate(input.nextActionAt)}` : action
}

export function telloyaJourneyProgress(input: TelloyaJourneySnapshot): TelloyaJourneyProgress | null {
  if (input.source !== "telloya") return null
  const demo = input.demoStatus ?? "NOT_BOOKED"
  const offer = input.offerStatus ?? "none"
  const payment = input.paymentStatus ?? "none"
  const setup = input.setupStatus ?? "none"
  let current: TelloyaStage = "enquiry"
  let next = "Record whether the offline demonstration is booked."
  if (demo === "NOT_BOOKED" || demo === "BOOKED") {
    current = "demo"
    next = demo === "BOOKED"
      ? "Mark the demonstration completed only after it has actually finished."
      : "Mark the demonstration booked after it is arranged offline."
  } else if (offer === "none" || offer === "draft" || offer === "prepared") {
    current = "quote"
    const purchaserGap = input.purchaserStatus === "missing"
      || input.purchaserStatus === "pending"
      || input.purchaserStatus === "conflicting"
      || input.purchaserStatus === "unavailable"
    next = purchaserGap
      ? "Record and verify the purchasing establishment. This is required before Approve & Send."
      : offer === "prepared"
      ? "Approve & Send Offer. The commercial offer is prepared and has not been queued."
      : offer === "draft"
        ? "Review the saved quote, then Approve & Send Offer when the gates pass."
        : "Save or review the personalised quote. The completed demonstration opens the offer workspace automatically."
  } else if (offer === "sent") {
    current = "sent"
    next = "Wait for the customer to review the current offer in the authenticated portal."
  } else if (offer === "amendment") {
    current = "response"
    next = "Review the amendment request. The sent offer stays unchanged until a new version is issued."
  } else if (!input.agreementAccepted) {
    current = "agreement"
    next = "The customer must accept the exact current terms. Legal approval is still required before a real acceptance."
  } else if (payment !== "paid") {
    current = "payment"
    next = payment === "verifying"
      ? "Payment is being verified. A return from Checkout is not payment."
      : payment === "failed"
        ? "The latest payment failed. Do not start setup."
        : input.paymentEligible === false
          ? "Recurring payment stays closed until the accepted terms and tax treatment are approved."
          : "Awaiting customer payment — the customer can now complete secure payment."
  } else if (setup !== "active") {
    current = "setup"
    next = setup === "none"
      ? "Start service setup. Going live stays blocked."
      : setup === "preparing"
        ? "Awaiting customer business preferences. Going live stays blocked."
        : "Work through the existing setup checklist. Going live stays blocked."
  } else {
    current = "active"
    next = "The service is active only after an authorised transition. This preview does not perform that transition."
  }
  const index = telloyaStages.indexOf(current)
  return {
    telloya: true,
    planLabel: telloyaPlanInterestLabel(input.planTier),
    requestLabel: input.requestIntent === "personalised-demo" ? "Personalised live demonstration" : "Telloya enquiry",
    current,
    next,
    owner: input.assigned ? "Assigned administrator" : "Unassigned",
    followUp: telloyaAdministratorFollowUp(input.nextAction, input.nextActionAt)
      ?? "No follow-up deadline recorded.",
    stages: telloyaStages.map((id, position) => ({
      id,
      label: telloyaStageLabels[id],
      state: position < index ? "complete" : position === index ? "current" : "upcoming",
    })),
  }
}

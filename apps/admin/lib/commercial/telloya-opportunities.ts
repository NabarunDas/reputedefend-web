/**
 * Telloya sales opportunities.
 *
 * Product ownership comes from the enquiry source and the explicit product
 * field. A business name is not a product. A missing demonstration or offer
 * read is unavailable, not "not booked" and not "no quote".
 */

import {
  telloyaJourneyProgress,
  type TelloyaDemoStatus,
  type TelloyaJourneySnapshot,
  type TelloyaOfferProgress,
  type TelloyaPaymentProgress,
  type TelloyaSetupProgress,
} from "./telloya-admin-journey"

export type OpportunityProduct = "telloya" | "complete" | "unclassified"

export type OpportunityStage = {
  product: OpportunityProduct
  stage: string
  next: string
  prerequisites: string
}

/** Null when this enquiry is not from the Telloya channel. */
export function classifyTelloyaProduct(source: string, product: string | null | undefined): OpportunityProduct | null {
  if (source !== "telloya") return null
  const value = (product ?? "").trim().toLowerCase()
  if (value === "telloya") return "telloya"
  if (value === "complete") return "complete"
  return "unclassified"
}

export type OpportunityOfferRead = {
  state: string
  emailQueued?: boolean
  agreementAccepted?: boolean
  paymentStatus?: "none" | "verifying" | "paid" | null
  provisionState?: string | null
  amendments: Array<{ status: string }>
}

const ACCEPTED = new Set(["ACCEPTED", "PAYMENT_PENDING", "ACTIVE", "PAUSED", "PAST_DUE", "CANCEL_AT_PERIOD_END"])
const PAID = new Set(["ACTIVE", "PAUSED", "PAST_DUE", "CANCEL_AT_PERIOD_END"])

function setupFromProvision(state: string | null | undefined): TelloyaSetupProgress {
  if (state === "LIVE") return "active"
  if (state === "READY_FOR_PROVIDER_VERIFICATION") return "ready"
  if (state === "TEST_REQUIRED" || state === "AWAITING_CONFIRMATION") return "testing"
  if (state && state !== "NOT_STARTED") return "preparing"
  return "none"
}

/** Map the enquiry's demonstration and offer reads. A failed read is not a default stage. */
export function opportunityFromReads(input: {
  product: OpportunityProduct
  snapshot: TelloyaJourneySnapshot
  demo: "closed" | "unavailable" | "ready"
  demoStatus?: TelloyaDemoStatus
  offer: "closed" | "unavailable" | "no_offer" | "ready"
  offerDetail?: OpportunityOfferRead
}): OpportunityStage {
  const demo = input.demo === "ready" && input.demoStatus ? input.demoStatus : input.demo === "ready" ? "unavailable" : input.demo
  if (input.offer === "no_offer") {
    return telloyaOpportunityStage({
      product: input.product,
      snapshot: input.snapshot,
      demo,
      offer: "none",
      payment: "none",
      setup: "none",
    })
  }
  if (input.offer !== "ready" || !input.offerDetail) {
    return telloyaOpportunityStage({
      product: input.product,
      snapshot: input.snapshot,
      demo,
      offer: input.offer === "ready" ? "unavailable" : input.offer,
    })
  }
  const detail = input.offerDetail
  const accepted = ACCEPTED.has(detail.state)
  const offer = detail.amendments.some(item => item.status === "REQUESTED")
    ? "amendment"
    : detail.state === "DRAFT"
      ? "draft"
      : detail.state === "OFFERED"
        ? detail.emailQueued ? "sent" : "prepared"
        : accepted
          ? "accepted"
          : "none"
  return telloyaOpportunityStage({
    product: input.product,
    snapshot: input.snapshot,
    demo,
    offer,
    agreementAccepted: detail.agreementAccepted ?? accepted,
    payment: detail.paymentStatus ?? (PAID.has(detail.state) ? "paid" : detail.state === "PAYMENT_PENDING" ? "verifying" : "none"),
    setup: setupFromProvision(detail.provisionState),
  })
}

export function telloyaOpportunityStage(input: {
  product: OpportunityProduct
  snapshot: TelloyaJourneySnapshot
  demo: TelloyaDemoStatus | "unavailable" | "closed"
  offer: TelloyaOfferProgress | "unavailable" | "closed" | "none"
  agreementAccepted?: boolean
  payment?: TelloyaPaymentProgress | "unavailable"
  setup?: TelloyaSetupProgress | "unavailable"
}): OpportunityStage {
  if (input.product === "unclassified") {
    return {
      product: input.product,
      stage: "Product not recorded",
      next: "The enquiry is from the Telloya channel, and no explicit product was stored.",
      prerequisites: "Record the product on the enquiry. A business name is not a product.",
    }
  }
  if (input.demo === "unavailable" || input.demo === "closed") {
    return {
      product: input.product,
      stage: input.demo === "closed" ? "Demonstration recording closed" : "Demonstration status unavailable",
      next: input.demo === "closed"
        ? "Demonstration recording is not enabled here. The enquiry is not treated as unbooked."
        : "The demonstration record could not be read. It is not treated as unbooked.",
      prerequisites: "Pre-sale demonstration status",
    }
  }
  if (input.offer === "unavailable" || input.offer === "closed") {
    return {
      product: input.product,
      stage: "Offer status unavailable",
      next: "The offer record could not be read. A missing read is not an absent quote.",
      prerequisites: "Offer record",
    }
  }
  if (input.payment === "unavailable" || input.setup === "unavailable") {
    return {
      product: input.product,
      stage: "Payment status unavailable",
      next: "Payment or setup progress could not be read from the offer.",
      prerequisites: "Offer payment status",
    }
  }
  const progress = telloyaJourneyProgress({
    ...input.snapshot,
    source: "telloya",
    demoStatus: input.demo,
    offerStatus: input.offer,
    agreementAccepted: input.agreementAccepted,
    paymentStatus: input.payment,
    setupStatus: input.setup,
  })
  return {
    product: input.product,
    stage: progress?.stages.find(stage => stage.state === "current")?.label ?? "Enquiry",
    next: progress?.next ?? "Open the enquiry.",
    prerequisites: progress?.followUp ?? "No follow-up recorded.",
  }
}

import { notFound } from "next/navigation"
import { DUAL_PRODUCT_DEV_FIXTURE } from "@/lib/portal/products/dual-product-fixture"
import { presentProducts } from "@/lib/portal/products/present"
import { ProductsView } from "../products-view"

/**
 * Local visual QA surface for My Products layout polish.
 * Available only while Next is running in development. Not linked from the app.
 */
export const metadata = { title: "My Products visual" }

type State = "prospect" | "multi" | "empty" | "paid" | "active" | "suspended" | "cancelled" | "dual"

function fixture(state: State, review = false) {
  if (state === "dual") {
    return presentProducts({
      recovery: {
        status: "ready",
        dashboard: {
          summary: { activeCases: 1, attentionCases: 0, previousCases: 0 },
          attentionCases: [],
          recentCases: [{
            reference: DUAL_PRODUCT_DEV_FIXTURE.recoveryCaseRef,
            caseType: "REVIEW_PROTECTION",
            serviceTrack: "MANAGED",
            businessName: DUAL_PRODUCT_DEV_FIXTURE.businessName,
            locationName: "High Street",
            status: "UNDER_REVIEW",
            workStage: "AUTHORIZATION_REQUIRED",
            submittedAt: "2026-10-08T12:00:00.000Z",
            closedAt: null,
            attentionItems: [],
          }],
        },
      },
      guard: { status: "ready", locations: [] },
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: DUAL_PRODUCT_DEV_FIXTURE.businessName,
          telloya: { status: "active", locations: [{ locationName: "High Street", status: "active", nextStep: null }] },
          guard: { status: "not_subscribed", locations: [] },
        }],
      },
    })
  }
  if (state === "empty") {
    return presentProducts({
      recovery: {
        status: "ready",
        dashboard: {
          summary: { activeCases: 0, attentionCases: 0, previousCases: 0 },
          attentionCases: [],
          recentCases: [],
        },
      },
      guard: { status: "ready", locations: [] },
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [],
      },
    })
  }
  if (state === "paid" || state === "active" || state === "suspended") {
    const live = state === "active" || state === "suspended"
    const operational = state === "active" ? "active" as const : state === "suspended" ? "suspended" as const : "setup_started" as const
    const commercial = state === "active" ? "active" as const : state === "suspended" ? "suspended" as const : "pending" as const
    return presentProducts({
      recovery: {
        status: "ready",
        dashboard: {
          summary: { activeCases: 0, attentionCases: 0, previousCases: 0 },
          attentionCases: [],
          recentCases: [],
        },
      },
      guard: { status: "ready", locations: [] },
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "ABC Plumbing",
          telloya: {
            status: commercial,
            locations: [{ locationName: "Main depot", status: commercial, nextStep: null }],
          },
          guard: { status: "not_subscribed", locations: [] },
        }],
      },
      onboarding: {
        status: "ready",
        requests: [{
          product: "Telloya",
          stage: "service_setup",
          statusLabel: "Offer accepted",
          waitingFor: "us",
          customerActionRequired: false,
          businessName: "ABC Plumbing",
          locations: ["Main depot"],
          completed: ["Offer accepted", "Payment confirmed"],
          nextStep: "Setup continues.",
          receivedAt: "2026-11-01T09:00:00.000Z",
          updatedAt: "2026-11-04T09:00:00.000Z",
          offerRef: "VC-26-W6WUPJ",
          offerState: "accepted",
        }],
      },
      telloyaServices: {
        status: "ready",
        services: [{
          reference: "VC-26-W6WUPJ",
          businessName: "ABC Plumbing",
          plan: live ? "Growth" : "Basic",
          financialStatus: "verified",
          operationalStatus: operational,
          setupOwner: live ? undefined : "telloya",
          devReview: !live && review,
        }],
      },
    })
  }
  if (state === "cancelled") {
    return presentProducts({
      recovery: {
        status: "ready",
        dashboard: {
          summary: { activeCases: 0, attentionCases: 0, previousCases: 0 },
          attentionCases: [],
          recentCases: [],
        },
      },
      guard: { status: "ready", locations: [] },
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "ABC Plumbing",
          telloya: {
            status: "cancelled",
            locations: [{ locationName: "Main depot", status: "cancelled", nextStep: null }],
          },
          guard: { status: "not_subscribed", locations: [] },
        }],
      },
    })
  }
  if (state === "multi") {
    return presentProducts({
      recovery: {
        status: "ready",
        dashboard: {
          summary: { activeCases: 1, attentionCases: 1, previousCases: 0 },
          attentionCases: [{
            reference: "PR-26-ABCDEF",
            caseType: "PROFILE_RECOVERY",
            serviceTrack: "MANAGED",
            businessName: "Harbour Bakery",
            locationName: null,
            status: "UNDER_REVIEW",
            workStage: "EVIDENCE_COLLECTION",
            submittedAt: "2026-10-08T12:00:00.000Z",
            closedAt: null,
            attentionItems: [],
          }],
          recentCases: [],
        },
      },
      guard: { status: "ready", locations: [{ businessName: "Harbour Bakery", monitoringActive: true }] },
      commercial: {
        reads: { telloya: "ok", guard: "ok" },
        businesses: [{
          businessName: "Harbour Bakery",
          telloya: {
            status: "setup",
            locations: [{ locationName: "High Street", status: "setup", nextStep: "Confirm call preferences." }],
          },
          guard: { status: "active", locations: [{ locationName: "High Street", status: "active", monitoringRecorded: true, allocation: null, nextStep: null }] },
        }],
      },
    })
  }
  return presentProducts({
    recovery: {
      status: "ready",
      dashboard: {
        summary: { activeCases: 0, attentionCases: 0, previousCases: 0 },
        attentionCases: [],
        recentCases: [],
      },
    },
    guard: { status: "ready", locations: [] },
    commercial: {
      reads: { telloya: "ok", guard: "ok" },
      businesses: [],
    },
    onboarding: {
      status: "ready",
      requests: [{
        product: "Telloya",
        stage: "awaiting_customer",
        statusLabel: "Your offer is ready",
        waitingFor: "you",
        customerActionRequired: true,
        businessName: "ABC Plumbing",
        locations: ["Workshop"],
        completed: ["Offer recorded"],
        nextStep: "Review the offer.",
        receivedAt: "2026-11-01T09:00:00.000Z",
        updatedAt: "2026-11-01T09:30:00.000Z",
        offerRef: "VC-26-W6WUPJ",
        offerState: "eligible",
      }],
    },
  })
}

function withVisualOfferRead<T>(run: () => T): T {
  if (process.env.NODE_ENV === "production") return run()
  const previousOffer = process.env.CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED
  const previousWorkspace = process.env.CUSTOMER_TELLOYA_WORKSPACE_ENABLED
  const previousHandover = process.env.CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED
  process.env.CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED = "true"
  process.env.CUSTOMER_TELLOYA_WORKSPACE_ENABLED = "true"
  process.env.CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED = "true"
  try {
    return run()
  } finally {
    process.env.CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED = previousOffer
    process.env.CUSTOMER_TELLOYA_WORKSPACE_ENABLED = previousWorkspace
    process.env.CUSTOMER_COMMERCIAL_SETUP_HANDOVER_READ_ENABLED = previousHandover
  }
}

export default async function ProductsVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string; review?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const requested = params.state
  const state: State = requested === "multi" || requested === "empty" || requested === "paid" || requested === "active" || requested === "suspended" || requested === "cancelled" || requested === "dual"
    ? requested
    : "prospect"
  return (
    <ProductsView
      products={withVisualOfferRead(() => fixture(state, params.review === "1"))}
      accountName="Alex Owner"
    />
  )
}

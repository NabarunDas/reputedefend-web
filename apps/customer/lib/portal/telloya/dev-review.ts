/**
 * Authenticated DEV review of the existing Telloya workspace.
 *
 * Default off. The trusted lane is VERCEL_ENV preview or development, or a
 * local next dev process. Production stays closed even if the flag is set.
 * The named subscription comes from the server environment, never from the
 * browser. The session must already own that reference.
 */

import type { TelloyaOverview } from "./types"
import { telloyaProviderLane } from "./lane"

const REVIEW_REFERENCE = /^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/

export const DEV_REVIEW_PREPARING = "Your receptionist is ready. We are preparing your telephone connection. You do not need to change any settings yet."

export function devWorkspaceReviewLane(): boolean {
  if (process.env.VERCEL_ENV === "production") return false
  if (telloyaProviderLane() === "dev") return true
  return process.env.VERCEL_ENV == null && process.env.NODE_ENV === "development"
}

export function devWorkspaceReviewReference(): string | null {
  if (!devWorkspaceReviewLane()) return null
  if (process.env.CUSTOMER_TELLOYA_DEV_WORKSPACE_REVIEW !== "true") return null
  const value = process.env.CUSTOMER_TELLOYA_DEV_REVIEW_REFERENCE?.trim() ?? ""
  if (!REVIEW_REFERENCE.test(value)) return null
  return value
}

/** True only when this session's handover already contains the named reference. */
export function sessionMayReviewWorkspace(ownedReferences: readonly string[]): boolean {
  const named = devWorkspaceReviewReference()
  return named != null && ownedReferences.includes(named)
}

/**
 * The ordinary overview may be replaced only while the service is still
 * pending or in setup. An active or pilot workspace stays as it is.
 */
export function devReviewReplacesOrdinaryOverview(status: string): boolean {
  return status === "pending" || status === "setup"
}

/**
 * The named subscription must already be paid and must not be live.
 * The browser cannot supply the reference or the payment state.
 */
export function paidTestSubscriptionMayReview(subscription: {
  reference: string
  financialStatus: "awaiting_payment" | "verified" | "unverified"
  operationalStatus: "not_started" | "setup_started" | "awaiting_verification" | "active" | "suspended"
}): boolean {
  if (subscription.financialStatus !== "verified") return false
  if (subscription.operationalStatus === "active" || subscription.operationalStatus === "suspended") return false
  return sessionMayReviewWorkspace([subscription.reference])
}

/**
 * Dashboard preview is a setup-phase link for the named paid test subscription.
 * An operational, history, unknown, unpaid, or other-tenant read stays false.
 */
export function dashboardPreviewFor(
  phase: "operational" | "setup" | "history" | "unknown",
  subscriptions: readonly {
    reference: string
    financialStatus: "awaiting_payment" | "verified" | "unverified"
    operationalStatus: "not_started" | "setup_started" | "awaiting_verification" | "active" | "suspended"
  }[],
): boolean {
  if (phase !== "setup") return false
  return subscriptions.some(paidTestSubscriptionMayReview)
}

/** Read-only overview. Metrics stay unavailable. No live counts are invented. */
export function devWorkspaceReviewOverview(input: {
  businessName: string
  planLabel: string | null
  asOf: string
}): TelloyaOverview {
  return {
    asOf: input.asOf,
    status: "setup",
    statusLabel: "DEV review · not active",
    nextAction: DEV_REVIEW_PREPARING,
    businessName: input.businessName,
    locations: [],
    selectedLocationSelector: null,
    planLabel: input.planLabel,
    receptionistName: null,
    callsHandled: {
      state: "unavailable",
      value: null,
      label: "Genuine live activity is not available. This service is not active.",
    },
    enquiriesCaptured: {
      state: "unavailable",
      value: null,
      label: "Live enquiries are not available.",
    },
    minutesRemaining: {
      state: "unavailable",
      value: null,
      label: "Usage is not available until the service is active.",
    },
    recentEnquiries: [],
    periodLabel: null,
    activity: null,
  }
}

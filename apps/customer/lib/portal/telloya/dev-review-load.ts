import "server-only"
import { loadConnection } from "@/lib/portal/onboarding/connection"
import { loadSetupHandover } from "@/lib/portal/onboarding/handover"
import type { TestSummary } from "@/lib/portal/onboarding/test-summary"
import type { TelloyaOverview } from "./types"
import { devWorkspaceReviewOverview, devWorkspaceReviewReference, sessionMayReviewWorkspace } from "./dev-review"

export type DevWorkspaceReview = {
  overview: TelloyaOverview
  summaries: readonly TestSummary[]
}

/**
 * Opens the existing workspace for the named test subscription only.
 * Uses the session handover and the existing controlled-test summary read.
 * Does not record a view, release a number, or mark the service active.
 */
export async function loadDevWorkspaceReview(): Promise<DevWorkspaceReview | null> {
  if (!devWorkspaceReviewReference()) return null
  const handover = await loadSetupHandover()
  if (handover.status !== "ready") return null
  if (!sessionMayReviewWorkspace(handover.subscriptions.map(item => item.reference))) return null
  const subscription = handover.subscriptions.find(item => sessionMayReviewWorkspace([item.reference]))
  if (!subscription || subscription.operationalStatus === "active") return null
  const connection = await loadConnection(subscription.reference)
  const summaries = connection.status === "ready" ? connection.summaries : []
  return {
    overview: devWorkspaceReviewOverview({
      businessName: subscription.businessName,
      planLabel: subscription.plan ? `${subscription.plan} plan` : null,
      asOf: new Date().toISOString(),
    }),
    summaries,
  }
}

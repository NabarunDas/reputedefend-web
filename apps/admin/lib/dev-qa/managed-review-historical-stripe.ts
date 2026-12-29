/**
 * Read-only investigation of historical canonical-DEV Stripe receipts.
 *
 * Observed 29 December 2026 on profilerelaunch-clean-dev
 * (`zxrpyhqjlkkyjphctiam`). This module does not claim, promote, apply, or
 * replay those events. Managed Review rehearsal uses a synthetic test-mode
 * `invoice.paid` through the existing payment commands.
 */

import {
  MANAGED_REVIEW_PAYMENT_COMMANDS,
  MANAGED_REVIEW_SANDBOX_EVENT_TYPE,
} from "./managed-review-simulation"

export const HISTORICAL_UNPROCESSED_SUBSCRIPTION_CREATED = [
  {
    providerEventId: "evt_1UiIW8Bq7gpSHBmBZRUYL8mv",
    eventType: "customer.subscription.created",
    observedAt: "2026-12-02T18:44:38.730Z",
    livemode: false,
    processed: false,
    family: "guard",
  },
  {
    providerEventId: "evt_1UpBJpBq7gpSHBmBMUFFYiaI",
    eventType: "customer.subscription.created",
    observedAt: "2026-12-21T18:28:23.970Z",
    livemode: false,
    processed: false,
    family: "guard",
  },
  {
    providerEventId: "evt_1UqGmABq7gpSHBmBOrdBz0SB",
    eventType: "customer.subscription.created",
    observedAt: "2026-12-24T18:30:06.855Z",
    livemode: false,
    processed: false,
    family: "guard",
  },
] as const

export const MANAGED_REVIEW_SANDBOX_REHEARSAL_EVENT_ID = "evt_managed_review_paid"

export function historicalSubscriptionCreatedInvestigation(): {
  count: 3
  eventType: "customer.subscription.created"
  family: "guard"
  processed: false
  livemode: false
  replay: false
  settlementWorker: false
  managedReviewRehearsal: false
} {
  return {
    count: 3,
    eventType: "customer.subscription.created",
    family: "guard",
    processed: false,
    livemode: false,
    replay: false,
    settlementWorker: false,
    managedReviewRehearsal: false,
  }
}

export function historicalSubscriptionCreatedMustStayQueued(): boolean {
  return HISTORICAL_UNPROCESSED_SUBSCRIPTION_CREATED.length === 3
    && HISTORICAL_UNPROCESSED_SUBSCRIPTION_CREATED.every(event =>
      event.eventType === "customer.subscription.created"
      && event.family === "guard"
      && event.processed === false
      && event.livemode === false)
}

export function managedReviewSandboxEventIsIsolated(eventId: string, eventType: string): boolean {
  if (HISTORICAL_UNPROCESSED_SUBSCRIPTION_CREATED.some(event => event.providerEventId === eventId)) {
    return false
  }
  if (eventType === "customer.subscription.created") return false
  return eventType === MANAGED_REVIEW_SANDBOX_EVENT_TYPE
    && eventId === MANAGED_REVIEW_SANDBOX_REHEARSAL_EVENT_ID
    && (MANAGED_REVIEW_PAYMENT_COMMANDS as readonly string[]).includes("payment_apply_provider_event_v1")
}

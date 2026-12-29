import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  HISTORICAL_UNPROCESSED_SUBSCRIPTION_CREATED,
  MANAGED_REVIEW_SANDBOX_REHEARSAL_EVENT_ID,
  historicalSubscriptionCreatedInvestigation,
  historicalSubscriptionCreatedMustStayQueued,
  managedReviewSandboxEventIsIsolated,
} from "./managed-review-historical-stripe"
import {
  MANAGED_REVIEW_PAYMENT_COMMANDS,
  MANAGED_REVIEW_SANDBOX_EVENT_TYPE,
  managedReviewSimulationSandboxReconciliation,
} from "./managed-review-simulation"

describe("historical unprocessed subscription.created receipts", () => {
  it("records three Guard-family events and does not replay them", () => {
    expect(HISTORICAL_UNPROCESSED_SUBSCRIPTION_CREATED).toHaveLength(3)
    expect(historicalSubscriptionCreatedMustStayQueued()).toBe(true)
    expect(historicalSubscriptionCreatedInvestigation()).toEqual({
      count: 3,
      eventType: "customer.subscription.created",
      family: "guard",
      processed: false,
      livemode: false,
      replay: false,
      settlementWorker: false,
      managedReviewRehearsal: false,
    })
    expect(new Set(HISTORICAL_UNPROCESSED_SUBSCRIPTION_CREATED.map(event => event.providerEventId)).size).toBe(3)
  })

  it("keeps Managed Review sandbox settlement on invoice.paid, not those receipts", () => {
    const reconciliation = managedReviewSimulationSandboxReconciliation("successful")
    expect(reconciliation?.eventType).toBe(MANAGED_REVIEW_SANDBOX_EVENT_TYPE)
    expect(reconciliation?.livemode).toBe(false)
    expect(managedReviewSandboxEventIsIsolated(
      MANAGED_REVIEW_SANDBOX_REHEARSAL_EVENT_ID,
      MANAGED_REVIEW_SANDBOX_EVENT_TYPE,
    )).toBe(true)
    for (const event of HISTORICAL_UNPROCESSED_SUBSCRIPTION_CREATED) {
      expect(managedReviewSandboxEventIsIsolated(event.providerEventId, event.eventType)).toBe(false)
    }
    expect(MANAGED_REVIEW_PAYMENT_COMMANDS).toEqual([
      "payment_prepare_invoice_v1",
      "payment_record_invoice_v1",
      "payment_apply_provider_event_v1",
    ])
    expect(MANAGED_REVIEW_PAYMENT_COMMANDS.join(" ")).not.toMatch(/subscription/)
  })

  it("matches the DEV family function: subscription.created is guard, not settlement", () => {
    const sql = readFileSync(new URL("../../../../supabase/migrations/20261015230000_dev_stripe_one_shot_v1.sql", import.meta.url), "utf8")
    const settlement = sql.match(/WHEN p_type IN \(([\s\S]*?)\) THEN 'settlement'/)
    expect(settlement?.[1]).toBeTruthy()
    expect(settlement?.[1]).not.toContain("customer.subscription.created")
    expect(sql).toMatch(/WHEN p_type LIKE 'customer\.subscription\.%'/)
    expect(sql).toMatch(/THEN 'guard'/)
  })
})

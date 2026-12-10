import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import type { TelloyaOperationRow } from "@/lib/commercial/telloya-operational-monitor"
import type { VoiceHealth } from "@/lib/commercial/voice-health"
import { TelloyaOperationsView } from "./telloya-operations-view"
import { VoiceIntegrationHealth } from "./voice-health"

const operational: TelloyaOperationRow = {
  subscriptionId: "a033a000-0000-4000-8000-000000000031",
  businessName: "Harbour Bakery",
  locationName: "High Street",
  environment: "dev",
  e164: "+441632960010",
  agentBound: true,
  callsReceived: 0,
  enquiriesCaptured: 0,
  lastProcessedAt: null,
  activeCalls: 0,
  awaitingAnalysis: 0,
  missingAnalysis: 0,
  providerFailures: 0,
  callsFinalised: 0,
  bindingErrors: 0,
  webhookFailures: 0,
  notificationsQueued: 0,
  notificationsAccepted: 0,
  notificationsDelivered: 0,
  notificationsFailed: 0,
  notificationsSkipped: 0,
  usageIssues: 0,
  attention: false,
}

const health: VoiceHealth = {
  note: "Not recorded / awaiting reconciliation means this database has no matching lifecycle receipt.",
  counts: {
    receipts: 4,
    accepted: 3,
    conflicts: 1,
    diagnostics: 1,
    admissionsWithoutRecordedLifecycle: 1,
  },
  calls: [],
}

describe("Call operations presentation", () => {
  it("treats operational zeros as customer-phone counts, not controlled tests", () => {
    const markup = renderToStaticMarkup(createElement(TelloyaOperationsView, { items: [operational] }))
    expect(markup).toContain("Calls received")
    expect(markup).toContain("Enquiries captured")
    expect(markup).toContain("Operational customer-phone calls")
    expect(markup).toContain("Controlled tests are not counted")
    expect(markup).toContain("zero is expected")
    expect(markup).toContain("Voice integration health")
  })

  it("counts lifecycle receipts separately from admission diagnostics without a health pass", () => {
    const markup = renderToStaticMarkup(createElement(VoiceIntegrationHealth, { health }))
    expect(markup).toContain(">4<")
    expect(markup).toContain(">3<")
    expect(markup).toContain(">1<")
    expect(markup).toContain("Lifecycle event receipts")
    expect(markup).toContain("counted separately from lifecycle receipts")
    expect(markup).toContain("Not a health pass")
    expect(markup).toContain("not a live-service or pass/fail health score")
    expect(markup).not.toMatch(/healthy status|live-service score="pass"/i)
  })
})

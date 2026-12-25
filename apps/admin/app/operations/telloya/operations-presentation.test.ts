import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import type { TelloyaOperationRow } from "@/lib/commercial/telloya-operational-monitor"
import type { VoiceHealth } from "@/lib/commercial/voice-health"
import { TelloyaOperationsView } from "./telloya-operations-view"
import { VoiceIntegrationHealth, voiceHealthNoticeLabel } from "./voice-health"

const operational: TelloyaOperationRow = {
  subscriptionId: "a033a000-0000-4000-8000-000000000031",
  reference: "VC-26-HND2AB",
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
    expect(markup).toContain("Operational customer calls")
    expect(markup).toContain("Internal QA and controlled telephone tests are excluded")
    expect(markup).not.toContain("zero is expected")
    expect(markup).toContain("Voice integration health")
  })

  it("labels internal QA, controlled tests and customer calls separately", () => {
    const markup = renderToStaticMarkup(createElement(VoiceIntegrationHealth, {
      health: {
        ...health,
        calls: [
          {
            kind: "call",
            callRef: "call_willowbrook",
            admissionId: null,
            environment: "dev",
            businessLabel: "Willowbrook Plumbing",
            locationLabel: "Workshop",
            receipts: [
              { event: "call_ended", status: "accepted" },
              { event: "call_analyzed", status: "accepted" },
            ],
            diagnosticReasons: [],
            lastObservedAt: "2026-12-10T09:20:00.000Z",
            durationSeconds: 48,
            summaryStored: false,
            summaryOnCall: true,
            scope: "admin_web_qa",
            noticeStatus: "skipped_test",
            lifecycle: "Internal QA complete",
          },
        ],
      },
    }))
    expect(markup).toContain("Internal QA complete")
    expect(markup).toContain("Internal QA")
    expect(markup).toContain("48 sec")
    expect(markup).not.toContain("48s")
    expect(markup).toContain("Recorded on the call")
    expect(markup).toContain("Skipped (internal QA)")
    expect(markup).not.toContain("Awaiting analysis")
    expect(markup).not.toContain("Summary not recorded")
    expect(markup).not.toContain("Not queued")
    expect(markup).not.toContain("admin_web_qa")
  })

  it("does not treat ended and analysed receipts as a stored summary", () => {
    const markup = renderToStaticMarkup(createElement(VoiceIntegrationHealth, {
      health: {
        ...health,
        calls: [
          {
            kind: "call",
            callRef: "call_ops_no_summary",
            admissionId: null,
            environment: "dev",
            businessLabel: "Harbour Bakery",
            locationLabel: "High Street",
            receipts: [
              { event: "call_ended", status: "accepted" },
              { event: "call_analyzed", status: "accepted" },
            ],
            diagnosticReasons: [],
            lastObservedAt: "2026-12-10T09:30:00.000Z",
            durationSeconds: 22,
            summaryStored: false,
            summaryOnCall: false,
            scope: "customer_phone",
            noticeStatus: "skipped_not_actionable",
            lifecycle: "Processed",
          },
          {
            kind: "call",
            callRef: "call_ops_failed_notice",
            admissionId: null,
            environment: "dev",
            businessLabel: "Harbour Bakery",
            locationLabel: "High Street",
            receipts: [
              { event: "call_ended", status: "accepted" },
              { event: "call_analyzed", status: "accepted" },
            ],
            diagnosticReasons: [],
            lastObservedAt: "2026-12-10T09:31:00.000Z",
            durationSeconds: 18,
            summaryStored: false,
            summaryOnCall: true,
            scope: "customer_phone",
            noticeStatus: "failed",
            lifecycle: "Processed",
          },
          {
            kind: "call",
            callRef: "call_ops_missing_notice",
            admissionId: null,
            environment: "dev",
            businessLabel: "Harbour Bakery",
            locationLabel: "High Street",
            receipts: [
              { event: "call_ended", status: "accepted" },
              { event: "call_analyzed", status: "accepted" },
            ],
            diagnosticReasons: [],
            lastObservedAt: "2026-12-10T09:32:00.000Z",
            durationSeconds: 11,
            summaryStored: false,
            summaryOnCall: false,
            scope: "customer_phone",
            noticeStatus: null,
            lifecycle: "Processed",
          },
        ],
      },
    }))
    expect(markup).toContain("Not recorded")
    expect(markup).toContain("Recorded on the call")
    expect(markup).toContain("Skipped (not actionable)")
    expect(markup).toContain("Failed")
    expect(markup).toContain("Not queued")
    expect(markup).not.toContain("skipped_not_actionable")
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

  it("does not label provider acceptance as delivered", () => {
    expect(voiceHealthNoticeLabel("DELIVERED", "customer_phone")).toBe("Delivered")
    expect(voiceHealthNoticeLabel("delivered", "customer_phone")).toBe("Delivered")
    expect(voiceHealthNoticeLabel("PROVIDER_ACCEPTED", "customer_phone")).toBe("Accepted")
    expect(voiceHealthNoticeLabel("accepted", "customer_phone")).toBe("Accepted")
    expect(voiceHealthNoticeLabel("queued", "customer_phone")).toBe("Queued")
    expect(voiceHealthNoticeLabel("failed", "customer_phone")).toBe("Failed")
    expect(voiceHealthNoticeLabel("pending", "customer_phone")).toBe("Pending")
    expect(voiceHealthNoticeLabel("sent", "customer_phone")).toBe("Sent")
    expect(voiceHealthNoticeLabel("sent", "customer_phone")).not.toBe("Delivered")
  })
})

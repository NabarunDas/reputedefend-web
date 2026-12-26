import { describe, expect, it } from "vitest"
import { deliveryLabel, presentOutboundMailStatus, queuedEmailNeedsProcessing } from "./model"

describe("queued email processing", () => {
  it("offers processing only while delivery still needs a send or retry", () => {
    expect(queuedEmailNeedsProcessing({ lifecycle: "QUEUED", deliveryStatus: "NONE" })).toBe(true)
    expect(queuedEmailNeedsProcessing({ lifecycle: "QUEUED", deliveryStatus: "FAILED" })).toBe(true)
    expect(queuedEmailNeedsProcessing({ lifecycle: "QUEUED", deliveryStatus: "DELIVERED" })).toBe(false)
    expect(queuedEmailNeedsProcessing({ lifecycle: "QUEUED", deliveryStatus: "PROVIDER_ACCEPTED" })).toBe(false)
    expect(queuedEmailNeedsProcessing({ lifecycle: "QUEUED", deliveryStatus: "BOUNCED" })).toBe(false)
    expect(queuedEmailNeedsProcessing({ lifecycle: "REVIEWED", deliveryStatus: "NONE" })).toBe(false)
  })

  it("distinguishes a missing branded attach from provider delivery failure", () => {
    expect(deliveryLabel({
      deliveryStatus: "NONE",
      legacyStatus: null,
      contentLocked: false,
      lifecycle: "QUEUED",
      templateKey: "SETUP_RECEPTIONIST_REVIEW",
    })).toBe("Branded notice not attached")
    expect(deliveryLabel({
      deliveryStatus: "NONE",
      legacyStatus: null,
      contentLocked: true,
      lifecycle: "QUEUED",
      templateKey: "SETUP_RECEPTIONIST_REVIEW",
    })).toBe("Not sent")
    expect(deliveryLabel({
      deliveryStatus: "FAILED",
      legacyStatus: null,
      contentLocked: true,
      lifecycle: "QUEUED",
      templateKey: "SETUP_RECEPTIONIST_REVIEW",
    })).toBe("Failed")
  })

  it("does not label unrelated draft or queued emails as a missing branded attach", () => {
    expect(deliveryLabel({
      deliveryStatus: "NONE",
      legacyStatus: null,
      contentLocked: false,
      lifecycle: "DRAFT",
      templateKey: "EVIDENCE_REQUEST",
    })).toBe("Not sent")
    expect(deliveryLabel({
      deliveryStatus: "NONE",
      legacyStatus: null,
      contentLocked: false,
      lifecycle: "QUEUED",
      templateKey: "EVIDENCE_REQUEST",
    })).toBe("Not sent")
    expect(presentOutboundMailStatus({
      lifecycle: "QUEUED",
      deliveryStatus: "DELIVERED",
      delivery: "Delivered",
    })).toBe("Delivered.")
    expect(presentOutboundMailStatus({
      lifecycle: "QUEUED",
      deliveryStatus: "NONE",
      delivery: "Not sent",
    })).toBe("Queued. Waiting for delivery.")
    expect(presentOutboundMailStatus({
      lifecycle: "QUEUED",
      deliveryStatus: "DELIVERED",
      delivery: "Delivered",
    })).not.toMatch(/Queued/)
    expect(deliveryLabel({
      deliveryStatus: "NONE",
      legacyStatus: null,
      contentLocked: false,
      lifecycle: "DRAFT",
      templateKey: "SETUP_RECEPTIONIST_REVIEW",
    })).toBe("Not sent")
  })
})

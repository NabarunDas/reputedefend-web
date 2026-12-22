import { describe, expect, it } from "vitest"
import { queuedEmailNeedsProcessing } from "./model"

describe("queued email processing", () => {
  it("offers processing only while delivery still needs a send or retry", () => {
    expect(queuedEmailNeedsProcessing({ lifecycle: "QUEUED", deliveryStatus: "NONE" })).toBe(true)
    expect(queuedEmailNeedsProcessing({ lifecycle: "QUEUED", deliveryStatus: "FAILED" })).toBe(true)
    expect(queuedEmailNeedsProcessing({ lifecycle: "QUEUED", deliveryStatus: "DELIVERED" })).toBe(false)
    expect(queuedEmailNeedsProcessing({ lifecycle: "QUEUED", deliveryStatus: "PROVIDER_ACCEPTED" })).toBe(false)
    expect(queuedEmailNeedsProcessing({ lifecycle: "QUEUED", deliveryStatus: "BOUNCED" })).toBe(false)
    expect(queuedEmailNeedsProcessing({ lifecycle: "REVIEWED", deliveryStatus: "NONE" })).toBe(false)
  })
})

import { describe, expect, it } from "vitest"
import {
  mobileBillableSeconds,
  mobileBillableSecondsFromAnsweredTime,
  mobileLegOutcome,
  routingCallId,
  routingEventId,
} from "./managed-routing-metering"

describe("managed routing mobile metering", () => {
  it("bills only an accepted answered mobile leg", () => {
    expect(mobileLegOutcome({ dialStatus: "ANSWER", dtmf: "1" })).toBe("accepted")
    expect(mobileBillableSeconds({
      outcome: "accepted",
      answeredAtMs: 1_000,
      endedAtMs: 61_000,
    })).toBe(60)
  })

  it("settles unanswered, rejected, voicemail and missing DTMF at zero", () => {
    expect(mobileLegOutcome({ dialStatus: "NOANSWER", dtmf: null })).toBe("no_answer")
    expect(mobileLegOutcome({ dialStatus: "BUSY", dtmf: null })).toBe("rejected")
    expect(mobileLegOutcome({ dialStatus: "ANSWER", dtmf: null })).toBe("missing_dtmf")
    expect(mobileLegOutcome({ dialStatus: "ANSWER", dtmf: "9" })).toBe("invalid_dtmf")
    expect(mobileBillableSeconds({ outcome: "no_answer", answeredAtMs: 1, endedAtMs: 20_000 })).toBe(0)
    expect(mobileBillableSeconds({ outcome: "voicemail_or_unaccepted", answeredAtMs: 1, endedAtMs: 20_000 })).toBe(0)
    expect(mobileBillableSeconds({ outcome: "missing_dtmf", answeredAtMs: 1, endedAtMs: 20_000 })).toBe(0)
    expect(mobileBillableSecondsFromAnsweredTime({ outcome: "accepted", answeredTime: 73 })).toBe(73)
    expect(mobileBillableSecondsFromAnsweredTime({ outcome: "no_answer", answeredTime: 73 })).toBe(0)
  })

  it("builds stable call and event identifiers", () => {
    expect(routingCallId("1766580000.12")).toBe("call_176658000012")
    expect(routingEventId("call_176658000012", "accepted")).toBe("evt_call_176658000012_accepted")
    expect(routingEventId("call_176658000012", "no_answer")).toBe("evt_call_176658000012_no_answer")
  })
})

import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { billableRoutingMinutes, parseManagedRoutingUsageEvent } from "./managed-routing-ingest"
import {
  parseManagedRoutingAdmitRequest,
  presentAsteriskAdmit,
} from "./managed-routing-asterisk"
import {
  decisionHttpBody,
  presentManagedRoutingDecision,
} from "./managed-routing-http"
import {
  mobileBillableSecondsFromAnsweredTime,
  mobileLegOutcome,
  routingCallId,
  routingEventId,
} from "./managed-routing-metering"

const subscriptionId = "11111111-1111-4111-8111-111111111111"
const destination = "+447700900444"
const number = "+441632960444"
const dialplan = readFileSync(new URL("../../../../infra/asterisk/telloya-managed-routing/dialplan/extensions_telloya_mbn.conf", import.meta.url), "utf8")
const registerSource = readFileSync(new URL("../../../../infra/asterisk/telloya-managed-routing/telloya_routing/register_retell.py", import.meta.url), "utf8")
const dashboard = readFileSync(new URL("../../../../apps/customer/app/portal/telloya/telloya-view.tsx", import.meta.url), "utf8")
const webhook = readFileSync(new URL("./retell-webhook.ts", import.meta.url), "utf8")
const enquiry = readFileSync(new URL("../../../../lib/email/telloya-enquiry.ts", import.meta.url), "utf8")
const abcRunbook = readFileSync(new URL("../../../../docs/telloya/TELLOYA-VOICE-01-abc-plumbing-runbook.md", import.meta.url), "utf8")

function ring(reason = "allowance_available") {
  return presentManagedRoutingDecision({
    purpose: "operational",
    rpc: {
      status: "ready",
      decision: "ring_mobile",
      reason,
      subscriptionId,
      destinationMobileE164: destination,
      usedMinutes: 12,
      reservedMinutes: 1,
      includedMinutes: 1000,
      disconnectConnectedCall: false,
    },
  })
}

describe("Managed Business Number Asterisk end-to-end contract", () => {
  it("rings the verified mobile, bills press-1, and never tears down a connected call", () => {
    const presented = ring()
    expect(presented).toMatchObject({
      action: "ring_mobile",
      subscriptionId,
      destinationMobileE164: destination,
      consumeRoutingAllowance: true,
      disconnectConnectedCall: false,
    })
    expect(decisionHttpBody(presented).subscriptionId).toBe(subscriptionId)
    expect(mobileLegOutcome({ dialStatus: "ANSWER", dtmf: "1" })).toBe("accepted")
    expect(mobileBillableSecondsFromAnsweredTime({ outcome: "accepted", answeredTime: 73 })).toBe(73)
    const connected = ring("connected_call_continues")
    expect(connected.disconnectConnectedCall).toBe(false)
    expect(connected.consumeRoutingAllowance).toBe(false)
    expect(dialplan).toContain("U(telloya-mbn-confirm^s^1)")
    expect(dialplan).toContain("Read(TELLOYA_DTMF,telloya-rd/accept,1,,1,8)")
    expect(dialplan).toContain(",15,")
    expect(dialplan).toContain("Dial(${TELLOYA_MOBILE_DIAL},15,")
  })

  it("settles no-answer, rejection, voicemail and missing DTMF at zero and falls back to authorised AI", () => {
    for (const [status, dtmf, outcome] of [
      ["NOANSWER", null, "no_answer"],
      ["BUSY", null, "rejected"],
      ["ANSWER", null, "missing_dtmf"],
      ["ANSWER", "9", "invalid_dtmf"],
    ] as const) {
      expect(mobileLegOutcome({ dialStatus: status, dtmf })).toBe(outcome)
      expect(mobileBillableSecondsFromAnsweredTime({ outcome, answeredTime: 40 })).toBe(0)
      const event = parseManagedRoutingUsageEvent({
        eventId: routingEventId(routingCallId("1766580000.12"), outcome),
        subscriptionId,
        numberE164: number,
        callId: routingCallId("1766580000.12"),
        billableSeconds: 0,
        startedAt: "2026-12-24T12:00:00.000Z",
        endedAt: "2026-12-24T12:00:15.000Z",
      })
      expect(event?.billableSeconds).toBe(0)
      expect(billableRoutingMinutes(event!.billableSeconds)).toBe(0)
    }
    expect(dialplan).toContain("Goto(ai,1)")
  })

  it("registers Retell with the authorised agent, original caller ID, and admission bind", () => {
    const admitted = presentAsteriskAdmit({
      fromNumber: "+447700900123",
      reserved: {
        status: "admitted",
        reason: "allow_included",
        billable: true,
        controlledTest: false,
        admissionRef: "adm_" + "ab".repeat(16),
        agentRef: "agent_authorised_01",
        agentVersion: 2,
      },
    })
    expect(admitted).toMatchObject({ admitted: true, agentId: "agent_authorised_01", billable: true })
    expect(registerSource).toContain("/v2/register-phone-call")
    expect(registerSource).toContain("admission_id")
    expect(registerSource).toContain("from_number")
    expect(registerSource).toContain('"direction": "inbound"')
    expect(registerSource).not.toContain("agent_default")
    expect(dialplan).not.toMatch(/\bagent_/)
    expect(parseManagedRoutingAdmitRequest({
      numberE164: number,
      callId: "call_priv0001",
      withheld: true,
      fromNumber: "+447700900123",
    })).toMatchObject({ fromNumber: null, withheld: true })
  })

  it("keeps customer dashboard routing minutes separate from AI minutes", () => {
    expect(dashboard).toContain("Mobile routing minutes")
    expect(dashboard).toContain("AI receptionist used")
    expect(dashboard).toContain("routingUsedMinutes")
    expect(dashboard).toContain("usedMinutes")
    expect(billableRoutingMinutes(61)).toBe(2)
  })

  it("keeps operational AI enquiry email on the Retell webhook path", () => {
    expect(webhook).toContain("queueEnquiryNotification")
    expect(webhook).toContain("telloya_operational_ingest_event_v1")
    expect(enquiry).toContain("We've captured a new telephone enquiry for")
  })

  it("skips the mobile when routing allowance is exhausted and still requires authorised AI admission", () => {
    const presented = presentManagedRoutingDecision({
      purpose: "operational",
      rpc: {
        status: "ready",
        decision: "ai_receptionist",
        reason: "routing_exhausted_ai_available",
        subscriptionId,
        usedMinutes: 1000,
        reservedMinutes: 0,
        includedMinutes: 1000,
      },
    })
    expect(presented).toMatchObject({ action: "ai_receptionist", admitAi: true, destinationMobileE164: null })
    expect(presentAsteriskAdmit({
      fromNumber: "+447700900123",
      reserved: { status: "denied", reason: "allowance_exhausted", billable: false, controlledTest: false },
    }).admitAi).toBe(false)
  })

  it("fails closed for unauthorised callers, suspended service, expired grants and isolation failures", () => {
    for (const reason of ["unauthorised_caller", "location_suspended", "grant_expired", "grant_required"]) {
      expect(presentAsteriskAdmit({
        fromNumber: "+447700900999",
        reserved: { status: "denied", reason, billable: false, controlledTest: false },
      })).toMatchObject({ admitted: false, admitAi: false, agentId: null, reason })
    }
    expect(presentManagedRoutingDecision({
      purpose: "operational",
      rpc: { status: "ready", decision: "ai_receptionist", reason: "suspended", subscriptionId },
    })).toMatchObject({ action: "unavailable", admitAi: false })
    expect(presentAsteriskAdmit({
      fromNumber: "+447700900123",
      reserved: {
        status: "admitted",
        reason: "allow_included",
        billable: true,
        controlledTest: false,
        admissionRef: "adm_" + "ab".repeat(16),
      },
    }).agentId).toBeNull()
  })

  it("keeps controlled setup off customer allowances and operational enquiry", () => {
    const setup = presentManagedRoutingDecision({
      purpose: "controlled_setup",
      rpc: {
        status: "ready",
        decision: "ai_receptionist",
        reason: "not_released",
        subscriptionId,
        destinationMobileE164: destination,
      },
    })
    expect(setup).toMatchObject({
      action: "ring_mobile",
      consumeRoutingAllowance: false,
      admitAi: false,
      reason: "controlled_setup",
    })
    expect(presentAsteriskAdmit({
      fromNumber: "+447700900222",
      reserved: {
        status: "admitted",
        reason: "direct_test",
        billable: false,
        controlledTest: true,
        admissionRef: "adm_" + "cd".repeat(16),
        agentRef: "agent_setup_01",
      },
    })).toMatchObject({ admitted: true, billable: false, controlledTest: true })
  })

  it("does not require Echo() and uses a 600-second authorised AI cap", () => {
    expect(dialplan).not.toContain("Echo()")
    expect(dialplan).toContain("Playback(ss-noservice)")
    expect(dialplan).toContain("Dial(${TELLOYA_RETELL_DIAL},20,L(600000))")
    expect(dialplan).not.toContain(",180)")
  })

  it("identifies the AWS Retell-leg enqueue as a later package, not a silent requirement", () => {
    const hangup = readFileSync(new URL("../../../../infra/asterisk/telloya-managed-routing/agi/telloya_routing_hangup.py", import.meta.url), "utf8")
    expect(hangup).toContain("mobile-leg")
    expect(hangup).toContain("started = ended - max(allowance, carrier, 0)")
    expect(hangup).not.toContain("retellConnected")
    expect(dialplan).toContain("AGI(telloya_routing_hangup.py)")
    expect(dialplan).toContain("Dial(${TELLOYA_RETELL_DIAL},20,L(600000))")
    expect(dialplan).toContain('GotoIf($["${DIALSTATUS}" = "ANSWER"]?hangup,1)')
  })

  it("preserves the ABC Plumbing Twilio journey on the Retell webhook", () => {
    expect(webhook).toContain("admitInboundCall")
    expect(webhook).not.toContain("managed-routing")
    expect(abcRunbook).toMatch(/ABC Plumbing/i)
    expect(abcRunbook.toLowerCase()).toContain("twilio")
  })
})

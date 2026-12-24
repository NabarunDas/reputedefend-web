import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  asteriskAdmitEventTimestamp,
  asteriskAdmitReservationPayload,
  parseManagedRoutingAdmitRequest,
  presentAsteriskAdmit,
  retellRegisterMetadata,
} from "./managed-routing-asterisk"

const webhookSource = readFileSync(new URL("./retell-webhook.ts", import.meta.url), "utf8")
const admitSource = readFileSync(new URL("../../app/api/telloya/managed-routing/admit-ai/route.ts", import.meta.url), "utf8")
const decisionSource = readFileSync(new URL("../../app/api/telloya/managed-routing/decision/route.ts", import.meta.url), "utf8")
const ingestRoute = readFileSync(new URL("../../app/api/telloya/managed-routing/ingest/route.ts", import.meta.url), "utf8")

describe("Asterisk SIP admission onto existing inbound controls", () => {
  it("builds the same operational reserve payload as the Retell webhook", () => {
    const parsed = parseManagedRoutingAdmitRequest({
      numberE164: "+441632960444",
      callId: "call_sip_0001",
      fromNumber: "+447700900123",
    })
    expect(parsed?.fromNumber).toBe("+447700900123")
    const payload = asteriskAdmitReservationPayload({
      environment: "dev",
      numberE164: parsed!.numberE164,
      callId: parsed!.callId,
      fromNumber: parsed!.fromNumber,
      nowMs: Date.parse("2026-12-24T12:00:00.000Z"),
    })
    expect(payload.callScope).toBe("customer_phone")
    expect(payload.toNumber).toBe("+441632960444")
    expect(payload.approvedCallerE164).toBe("+447700900123")
    expect(parseManagedRoutingAdmitRequest({
      numberE164: "01632960444",
      callId: "call_sip_0001",
      fromNumber: "07700900123",
    })?.fromNumber).toBe("+447700900123")
    expect(payload.providerCallRef).toBeNull()
    expect(payload.eventTimestamp).not.toBe(Date.parse("2026-12-24T12:00:00.000Z"))
    expect(asteriskAdmitEventTimestamp("call_sip_0001", 1)).toBe(asteriskAdmitEventTimestamp("call_sip_0001", 9_999_999))
    expect(JSON.stringify(payload)).not.toContain("fromNumber")
    expect(JSON.stringify(payload)).not.toContain("call_sip_0001")
  })

  it("preserves withheld-number privacy", () => {
    expect(parseManagedRoutingAdmitRequest({
      numberE164: "+441632960444",
      callId: "call_sip_priv01",
      withheld: true,
      fromNumber: "+447700900123",
    })).toMatchObject({ fromNumber: null, withheld: true })
  })

  it("refuses AI when reservation is denied, including expired grants and isolation failures", () => {
    for (const reason of ["unauthorised_caller", "grant_expired", "location_suspended", "grant_required"]) {
      expect(presentAsteriskAdmit({
        fromNumber: "+447700900123",
        reserved: { status: "denied", reason, billable: false, controlledTest: false },
      })).toMatchObject({ admitted: false, admitAi: false, agentId: null, httpStatus: 403, reason })
    }
  })

  it("returns only the authorised agent and admission reference", () => {
    const presented = presentAsteriskAdmit({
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
    expect(presented).toMatchObject({
      admitted: true,
      agentId: "agent_authorised_01",
      agentVersion: 2,
      billable: true,
      controlledTest: false,
    })
    expect(retellRegisterMetadata(presented.admissionId!)).toEqual({ admission_id: presented.admissionId })
  })

  it("marks an open telephone test session as a non-billable controlled test", () => {
    expect(presentAsteriskAdmit({
      fromNumber: "+447700900222",
      reserved: {
        status: "admitted",
        reason: "direct_test",
        billable: false,
        controlledTest: true,
        admissionRef: "adm_" + "cd".repeat(16),
        agentRef: "agent_setup_01",
        agentVersion: 0,
      },
    })).toMatchObject({ admitted: true, billable: false, controlledTest: true })
  })

  it("keeps ABC Plumbing Twilio inbound on the Retell webhook, not the Asterisk HMAC routes", () => {
    expect(webhookSource).toContain("admitInboundCall")
    expect(webhookSource).toContain("commercial_operational_reserve_inbound_v1")
    expect(webhookSource).not.toContain("managed-routing")
    expect(admitSource).toContain("commercial_operational_reserve_inbound_v1")
    expect(admitSource).not.toContain("register-phone-call")
    expect(decisionSource).toContain("decisionHttpBody")
    expect(decisionSource).toContain("telloya_managed_routing_admit_v1")
    expect(decisionSource).not.toContain("commercial_operational_reserve_inbound_v1")
    expect(admitSource).toContain("telloya_managed_assigned_subscription_v1")
    expect(admitSource).toContain("asteriskAdmitReservationPayload")
    expect(ingestRoute).toContain("telloya_managed_routing_ingest_event_v1")
    expect(ingestRoute).toContain("overageCharged: false")
  })
})

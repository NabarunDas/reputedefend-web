import { describe, expect, it } from "vitest"
import { authorizationCaseUpdateFields, renderAuthorizationRequest } from "../../../../lib/email/authorization-request"
import { sendEmailHandler } from "./handler"

const origin = "https://customer.example"
const env = { CUSTOMER_ORIGIN: origin }
const replyTo = "support@example.com"
const fields = authorizationCaseUpdateFields("SERVICE_AGREEMENT", "RV-26-QATEST", origin)
const branded = renderAuthorizationRequest({
  kind: "SERVICE_AGREEMENT",
  caseRef: "RV-26-QATEST",
  businessName: "the named business",
  portalUrl: `${origin}/portal/cases/RV-26-QATEST/service`,
  replyTo,
  expiresLabel: "the date shown in your Customer Portal",
})!

function loaded(overrides: Record<string, unknown> = {}) {
  return {
    status: "success",
    lifecycle: "QUEUED",
    contentLocked: true,
    deliveryStatus: "NONE",
    recipient: "alex@example.com",
    subject: branded.subject,
    bodyText: branded.text,
    bodyHtml: branded.html,
    templateKey: "CASE_UPDATE",
    customerActionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    casePublicRef: "RV-26-QATEST",
    customerOrigin: origin,
    contentVersion: 1,
    senderAddress: "ops@example.com",
    replyToAddress: replyTo,
    suppressed: false,
    ...overrides,
  }
}

function rpcFor(row: Record<string, unknown>, calls: string[] = []) {
  return {
    async rpc<T>(name: string): Promise<T> {
      calls.push(name)
      if (name === "communication_load_send_v1") return row as T
      if (name === "communication_begin_provider_attempt_v1") {
        return { status: "success", providerCallPermitted: true, firstProviderAttemptAt: new Date().toISOString() } as T
      }
      return { status: "success" } as T
    },
  }
}

describe("authorization request dispatch", () => {
  it("sends the locked authorization snapshot without rewriting it", async () => {
    const sent: Array<{ to: string; subject?: string; text: string; html?: string | null }> = []
    const calls: string[] = []
    const result = await sendEmailHandler(env, {
      async send(message) {
        sent.push({ to: message.to, subject: message.subject, text: message.text, html: message.html })
        return { ok: true, providerMessageId: "msg_auth", replay: false }
      },
    }).execute({
      idempotencyKey: "send-email:auth:v1",
      payload: { communicationId: "comm", contentVersion: 1 },
      rpc: rpcFor(loaded(), calls),
    })
    expect(result.ok).toBe(true)
    expect(sent[0]?.to).toBe("alex@example.com")
    expect(sent[0]?.subject).toBe(branded.subject)
    expect(sent[0]?.text).toBe(branded.text)
    expect(sent[0]?.html).toBe(branded.html)
    expect(sent[0]?.html).toContain(`${origin}/portal/cases/RV-26-QATEST/service`)
    expect(sent[0]?.text).not.toContain("#t=")
    expect(sent[0]?.html).not.toContain("/action/")
    expect(calls).toContain("communication_begin_provider_attempt_v1")
  })

  it("identifies authorization mail from the linked action, not subject wording", async () => {
    const sent: string[] = []
    const result = await sendEmailHandler(env, {
      async send(message) {
        sent.push(message.text)
        return { ok: true, providerMessageId: "msg_meta", replay: false }
      },
    }).execute({
      idempotencyKey: "send-email:auth:v1",
      payload: { communicationId: "comm", contentVersion: 1 },
      rpc: rpcFor(loaded({
        customerActionId: null,
        subject: "An update on your enquiry — RV-26-QATEST",
        bodyText: `${fields.fact} ${fields.effect} ${fields.nextStep}`,
        bodyHtml: `<p>${fields.nextStep}</p>`,
      })),
    })
    expect(result.ok).toBe(true)
    expect(sent[0]).toBe(`${fields.fact} ${fields.effect} ${fields.nextStep}`)
    expect(sent[0]).not.toContain("Review service agreement")
  })

  it("refuses an authorization CASE_UPDATE without the linked case reference", async () => {
    const result = await sendEmailHandler(env, {
      async send() { return { ok: true, providerMessageId: "msg", replay: false } },
    }).execute({
      idempotencyKey: "send-email:auth:v1",
      payload: { communicationId: "comm", contentVersion: 1 },
      rpc: rpcFor(loaded({ casePublicRef: null })),
    })
    expect(result).toMatchObject({ ok: false, retryable: false, error: "Authorization request destination cannot be confirmed" })
  })

  it("refuses an authorization CASE_UPDATE without a trusted portal destination", async () => {
    const result = await sendEmailHandler(env, {
      async send() { return { ok: true, providerMessageId: "msg", replay: false } },
    }).execute({
      idempotencyKey: "send-email:auth:v1",
      payload: { communicationId: "comm", contentVersion: 1 },
      rpc: rpcFor(loaded({ customerOrigin: "not-a-url" })),
    })
    expect(result).toMatchObject({ ok: false, retryable: false, error: "Authorization request destination cannot be confirmed" })
  })

  it("refuses an authorization CASE_UPDATE whose destination is not the configured customer portal origin", async () => {
    const result = await sendEmailHandler({ CUSTOMER_ORIGIN: "https://customer.profilerelaunch.com" }, {
      async send() { return { ok: true, providerMessageId: "msg", replay: false } },
    }).execute({
      idempotencyKey: "send-email:auth:v1",
      payload: { communicationId: "comm", contentVersion: 1 },
      rpc: rpcFor(loaded()),
    })
    expect(result).toMatchObject({ ok: false, retryable: false, error: "Authorization request destination cannot be confirmed" })
  })

  it("leaves a generic CASE_UPDATE unbranded", async () => {
    let sent = ""
    const result = await sendEmailHandler(env, {
      async send(message) {
        sent = message.text
        return { ok: true, providerMessageId: "msg_generic", replay: false }
      },
    }).execute({
      idempotencyKey: "send-email:generic:v1",
      payload: { communicationId: "comm", contentVersion: 1 },
      rpc: rpcFor(loaded({
        customerActionId: null,
        subject: "A note on your case",
        bodyText: "We have reviewed the case and will write again.",
        bodyHtml: "<p>We have reviewed the case and will write again.</p>",
      })),
    })
    expect(result.ok).toBe(true)
    expect(sent).toBe("We have reviewed the case and will write again.")
    expect(sent).not.toContain("Review service agreement")
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), sessionFromToken: vi.fn() }))
vi.mock("@/lib/auth/backend", async original => ({
  ...await original<typeof import("@/lib/auth/backend")>(),
  backend: () => ({ rpc: mocks.rpc }),
  newToken: () => "b".repeat(64),
  tokenHash: (value: string) => `hash:${value}`,
  sessionFromToken: (token: string | undefined) => mocks.sessionFromToken(token),
}))

import { catalogueCommand, quoteCommand } from "./command"
import { sessionCookie } from "@/lib/auth/config"
import { deriveQuoteAcceptanceActionId, prepareQuoteAcceptanceLink } from "@/lib/communications/link"

const origin = "https://admin.profilerelaunch.com"
const key = "33333333-3333-4333-8333-333333333333"
const quoteId = "55555555-5555-4555-8555-555555555555"
// Relative to the run, because the command refuses an expiry in the past and
// a fixed date turns these cases into failures on whichever day it arrives.
const expiresAt = new Date(Date.now() + 86_400_000).toISOString()

function req(path: string, body: unknown) {
  return new NextRequest(`${origin}${path}`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", "idempotency-key": key, cookie: `${sessionCookie}=${"a".repeat(64)}` },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.stubEnv("ADMIN_AUTH_ENABLED", "true")
  vi.stubEnv("ADMIN_ORIGIN", origin)
  vi.stubEnv("CUSTOMER_ORIGIN", "https://customer.profilerelaunch.com")
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  mocks.rpc.mockReset()
  mocks.sessionFromToken.mockReset()
  mocks.sessionFromToken.mockResolvedValue({
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    userId: "11111111-1111-4111-8111-111111111111",
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 8 * 3_600_000).toISOString(),
  })
})
afterEach(() => vi.unstubAllEnvs())

describe("commercial admin commands", () => {
  it("approves prices through the catalogue RPC and rejects charge operations", async () => {
    mocks.rpc.mockResolvedValue({ status: "success", id: quoteId, version: 2 })
    const ok = await catalogueCommand(req("/api/operations/catalogue", {
      operation: "approve_price_version", priceVersionId: quoteId, version: 1,
    }))
    expect(ok.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith("admin_catalogue_command_v1", expect.objectContaining({
      p_operation: "approve_price_version",
      p_payload: { priceVersionId: quoteId },
      p_version: 1,
    }))
    const denied = await catalogueCommand(req("/api/operations/catalogue", { operation: "charge", priceVersionId: quoteId }))
    expect(denied.status).toBe(400)
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toMatch(/charge|STRIPE|PaymentIntent/i)
  })

  it("accepts the exact approved Vercel deployment Preview origin as well as its branch alias", async () => {
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_BRANCH_URL", "profilerelaunch-admin-git-develop-clientcove.vercel.app")
    vi.stubEnv("VERCEL_URL", "profilerelaunch-admin-gkbxz1iw1-clientcove.vercel.app")
    mocks.rpc.mockResolvedValue({ status: "success", id: quoteId, expiresAt })
    for (const host of [
      "profilerelaunch-admin-git-develop-clientcove.vercel.app",
      "profilerelaunch-admin-gkbxz1iw1-clientcove.vercel.app",
    ]) {
      const url = `https://${host}/api/operations/quotes`
      const ok = await quoteCommand(new NextRequest(url, {
        method: "POST",
        headers: {
          origin: `https://${host}`, "content-type": "application/json",
          "idempotency-key": crypto.randomUUID(),
          cookie: `${sessionCookie}=${"a".repeat(64)}`,
        },
        body: JSON.stringify({ operation: "create_quote_acceptance_action", quoteId, expiresAt }),
      }))
      expect(ok.status).toBe(200)
    }
    expect(mocks.rpc).toHaveBeenCalledTimes(2)
  })

  it("rejects origins outside the Preview allowlist and mismatched Origin headers", async () => {
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_BRANCH_URL", "profilerelaunch-admin-git-develop-clientcove.vercel.app")
    vi.stubEnv("VERCEL_URL", "profilerelaunch-admin-gkbxz1iw1-clientcove.vercel.app")
    mocks.rpc.mockResolvedValue({ status: "success" })
    const unauthorizedOrigin = "https://other-project.vercel.app"
    const deploymentUrl = "https://profilerelaunch-admin-gkbxz1iw1-clientcove.vercel.app/api/operations/quotes"
    for (const [url, headerOrigin] of [
      [`${unauthorizedOrigin}/api/operations/quotes`, unauthorizedOrigin],
      [deploymentUrl, unauthorizedOrigin],
      [deploymentUrl, "https://profilerelaunch-admin-git-develop-clientcove.vercel.app"],
    ]) {
      const res = await quoteCommand(new NextRequest(url, {
        method: "POST",
        headers: {
          origin: headerOrigin, "content-type": "application/json",
          "idempotency-key": crypto.randomUUID(),
          cookie: `${sessionCookie}=${"a".repeat(64)}`,
        },
        body: JSON.stringify({ operation: "create_quote_acceptance_action", quoteId, expiresAt }),
      }))
      expect(res.status).toBe(403)
    }
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("issues a quote acceptance link without persisting the raw secret", async () => {
    mocks.rpc.mockResolvedValue({ status: "success", id: quoteId, expiresAt })
    const ok = await quoteCommand(req("/api/operations/quotes", {
      operation: "create_quote_acceptance_action", quoteId, expiresAt,
    }))
    expect(ok.status).toBe(200)
    const body = await ok.json() as { actionUrl?: string }
    expect(body.actionUrl).toContain(`/action/${quoteId}#t=`)
    expect(mocks.rpc).toHaveBeenCalledWith("admin_quote_command_v1", expect.objectContaining({
      p_operation: "create_quote_acceptance_action",
      p_payload: expect.objectContaining({ quoteId, secretHash: "hash:" + "b".repeat(64) }),
    }))
    expect(JSON.stringify(mocks.rpc.mock.calls[0][1].p_payload)).not.toContain("#t=")
  })

  it("does not queue a quotation email while customer mail is disabled", async () => {
    const denied = await quoteCommand(req("/api/operations/quotes", {
      operation: "queue_quote_offer_email", quoteId,
    }))
    expect(denied.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("queues the rendered quotation without returning the bearer or a browser-supplied recipient", async () => {
    const linkSecret = "quotation-link-secret-for-tests-32b"
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("SUPABASE_URL", "https://cxwwekdzkkjjbiyofrov.supabase.co")
    vi.stubEnv("AWS_EVIDENCE_BUCKET", "profilerelaunch-evidence-prod-euw2-337909767363")
    vi.stubEnv("COMMUNICATIONS_SEND_ENABLED", "true")
    vi.stubEnv("JOB_WORKER_ENABLED", "true")
    vi.stubEnv("JOB_PROVIDER_MODE", "production")
    vi.stubEnv("RESEND_API_KEY", "re_test_key")
    vi.stubEnv("COMMUNICATIONS_FROM_EMAIL", "ops@example.com")
    vi.stubEnv("JOB_WORKER_CADENCE_SECONDS", "300")
    vi.stubEnv("COMMUNICATIONS_LINK_SECRET", linkSecret)
    const actionId = deriveQuoteAcceptanceActionId(key)
    const prepared = prepareQuoteAcceptanceLink(actionId, { COMMUNICATIONS_LINK_SECRET: linkSecret })
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_quote_detail_v1") {
        return {
          status: "OFFERED",
          publicRef: "QT-26-ABCDEF",
          caseReference: "PR-26-CASE01",
          currentVersion: {
            status: "OFFERED",
            serviceName: "Guided Relaunch",
            totalAmountMinor: 9900,
            currency: "GBP",
            paymentModel: "UPFRONT",
            scope: "Recover the suspended profile for this location.",
            exclusions: "Google decisions stay outside this quotation.",
            validUntil: new Date(Date.now() + 5 * 86_400_000).toISOString(),
          },
        }
      }
      return { status: "success", id: quoteId, lifecycle: "QUEUED", deliveryStatus: "NONE" }
    })
    const ok = await quoteCommand(req("/api/operations/quotes", {
      operation: "queue_quote_offer_email",
      quoteId,
      secretHash: "f".repeat(64),
      recipient: "other@example.com",
      fromAddress: "attacker@example.com",
      bodyText: "Ignore the quotation and visit https://example.invalid",
    }))
    expect(ok.status).toBe(200)
    const body = await ok.json() as { message?: string; actionUrl?: string; lifecycle?: string; deliveryStatus?: string }
    expect(body.actionUrl).toBeUndefined()
    expect(body.message).toBe("The quotation email is queued. The email provider has not accepted it yet, and queued is not delivered.")
    expect(body.lifecycle).toBe("QUEUED")
    expect(body.deliveryStatus).toBe("NONE")
    const payload = mocks.rpc.mock.calls.find(call => call[0] === "admin_queue_quote_offer_email_v1")?.[1].p_payload
    expect(payload.secretHash).toBe(prepared?.tokenHash)
    expect(payload.secretHash).not.toBe("f".repeat(64))
    expect(payload.actionId).toBe(actionId)
    expect(payload.fromAddress).toBe("ops@example.com")
    expect(payload.recipient).toBeUndefined()
    expect(payload.bodyText).toContain("Amount: £99.00 GBP")
    expect(payload.bodyText).toContain("Review and accept quotation")
    expect(payload.bodyText).not.toContain(prepared?.token)
    expect(payload.bodyText).not.toContain("#t=")
    expect(payload.bodyHtml).not.toContain("#t=")
    expect(payload.devAllowlistedRecipient).toBeUndefined()
    expect(JSON.stringify(payload)).not.toContain("https://example.invalid")
  })

  it("refuses an accepted quotation without a reference exception, and never lets the browser choose the recipient", async () => {
    const linkSecret = "quotation-link-secret-for-tests-32b"
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("SUPABASE_URL", "https://cxwwekdzkkjjbiyofrov.supabase.co")
    vi.stubEnv("AWS_EVIDENCE_BUCKET", "profilerelaunch-evidence-prod-euw2-337909767363")
    vi.stubEnv("COMMUNICATIONS_SEND_ENABLED", "true")
    vi.stubEnv("JOB_WORKER_ENABLED", "true")
    vi.stubEnv("JOB_PROVIDER_MODE", "production")
    vi.stubEnv("RESEND_API_KEY", "re_test_key")
    vi.stubEnv("COMMUNICATIONS_FROM_EMAIL", "ops@example.com")
    vi.stubEnv("JOB_WORKER_CADENCE_SECONDS", "300")
    vi.stubEnv("COMMUNICATIONS_LINK_SECRET", linkSecret)
    mocks.rpc.mockResolvedValue({
      status: "ACCEPTED",
      publicRef: "QT-26-ABCDEF",
      currentVersion: { status: "ACCEPTED" },
    })
    const accepted = await quoteCommand(req("/api/operations/quotes", {
      operation: "queue_quote_offer_email", quoteId,
    }))
    expect(accepted.status).toBe(403)
    expect(await accepted.json()).toMatchObject({ message: expect.stringMatching(/current offered quotation/) })
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.rpc.mock.calls[0][0]).toBe("admin_quote_detail_v1")

    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "develop")
    vi.stubEnv("VERCEL_BRANCH_URL", "profilerelaunch-admin-git-develop-clientcove.vercel.app")
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    vi.stubEnv("CUSTOMER_ORIGIN", "https://profilerelaunch-customer-git-develop-clientcove.vercel.app")
    vi.stubEnv("AWS_EVIDENCE_BUCKET", "profilerelaunch-evidence-dev-01")
    vi.stubEnv("DEV_MAIL_ALLOWED_RECIPIENTS", "quotation-test@profilerelaunch.test")
    mocks.rpc.mockReset()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_quote_detail_v1") {
        return {
          status: "OFFERED",
          publicRef: "QT-26-ABCDEF",
          caseReference: "PR-26-CASE01",
          currentVersion: {
            status: "OFFERED",
            serviceName: "Guided Relaunch",
            totalAmountMinor: 9900,
            currency: "GBP",
            paymentModel: "UPFRONT",
            scope: "Recover the suspended profile for this location.",
            exclusions: "Google decisions stay outside this quotation.",
            validUntil: new Date(Date.now() + 5 * 86_400_000).toISOString(),
          },
        }
      }
      if (name === "admin_queue_quote_offer_email_v1") return { status: "success", id: quoteId, lifecycle: "QUEUED", deliveryStatus: "NONE" }
      if (name === "admin_dev_send_email_claim_v1") return { status: "reauth_required" }
      return { status: "success" }
    })
    const devOrigin = "https://profilerelaunch-admin-git-develop-clientcove.vercel.app"
    const dev = await quoteCommand(new NextRequest(`${devOrigin}/api/operations/quotes`, {
      method: "POST",
      headers: {
        origin: devOrigin, "content-type": "application/json", "idempotency-key": key,
        cookie: `${sessionCookie}=${"a".repeat(64)}`,
      },
      body: JSON.stringify({
        operation: "queue_quote_offer_email",
        quoteId,
        recipient: "other@example.com",
        devAllowlistedRecipient: "attacker@example.com",
      }),
    }))
    expect(dev.status).toBe(403)
    const devBody = await dev.json() as { message?: string; id?: string; lifecycle?: string; deliveryStatus?: string }
    expect(devBody).toMatchObject({
      id: quoteId,
      lifecycle: "QUEUED",
      deliveryStatus: "NONE",
    })
    expect(devBody.message).toMatch(/return to this step and process the pending quotation email/)
    expect(devBody.message).toMatch(/Queued is not delivered/)
    const payload = mocks.rpc.mock.calls.find(call => call[0] === "admin_queue_quote_offer_email_v1")?.[1].p_payload
    expect(payload.devAllowlistedRecipient).toBeUndefined()
    expect(payload.recipient).toBeUndefined()
    expect(payload.devLane).toBe(true)
    expect(mocks.rpc.mock.calls.some(call => call[0] === "admin_dev_send_email_claim_v1")).toBe(true)
    expect(mocks.rpc.mock.calls.some(call => call[0] === "communication_load_send_v1")).toBe(false)
  })

  it("describes rejected quotation email wording without saying the quotation changed", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("SUPABASE_URL", "https://cxwwekdzkkjjbiyofrov.supabase.co")
    vi.stubEnv("AWS_EVIDENCE_BUCKET", "profilerelaunch-evidence-prod-euw2-337909767363")
    vi.stubEnv("COMMUNICATIONS_SEND_ENABLED", "true")
    vi.stubEnv("JOB_WORKER_ENABLED", "true")
    vi.stubEnv("JOB_PROVIDER_MODE", "production")
    vi.stubEnv("RESEND_API_KEY", "re_test_key")
    vi.stubEnv("COMMUNICATIONS_FROM_EMAIL", "ops@example.com")
    vi.stubEnv("JOB_WORKER_CADENCE_SECONDS", "300")
    vi.stubEnv("COMMUNICATIONS_LINK_SECRET", "quotation-link-secret-for-tests-32b")
    const offered = {
      status: "OFFERED",
      publicRef: "QT-26-ABCDEF",
      caseReference: "PR-26-CASE01",
      currentVersion: {
        status: "OFFERED",
        serviceName: "Guided Relaunch",
        totalAmountMinor: 9900,
        currency: "GBP",
        paymentModel: "UPFRONT",
        taxBehaviour: "NOT_APPLICABLE",
        scope: "Recover the suspended profile for this location.",
        exclusions: "Google decisions stay outside this quotation.",
        validUntil: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      },
    }
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_quote_detail_v1") return offered
      return { status: "denied", reason: "snapshot_mismatch" }
    })
    const denied = await quoteCommand(req("/api/operations/quotes", { operation: "queue_quote_offer_email", quoteId }))
    expect(denied.status).toBe(409)
    expect(await denied.json()).toEqual({
      message: "The quotation email wording was not accepted, so it was not queued. The quotation itself was not changed.",
    })
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_quote_detail_v1") return offered
      return { status: "conflict" }
    })
    const conflict = await quoteCommand(req("/api/operations/quotes", {
      operation: "queue_quote_offer_email", quoteId,
    }))
    expect(conflict.status).toBe(409)
    expect(await conflict.json()).toEqual({ message: "This quotation has changed. Reload it before continuing." })
  })

  it("returns the existing quotation email when a second queue is refused", async () => {
    const communicationId = "66666666-6666-4666-8666-666666666666"
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("SUPABASE_URL", "https://cxwwekdzkkjjbiyofrov.supabase.co")
    vi.stubEnv("AWS_EVIDENCE_BUCKET", "profilerelaunch-evidence-prod-euw2-337909767363")
    vi.stubEnv("COMMUNICATIONS_SEND_ENABLED", "true")
    vi.stubEnv("JOB_WORKER_ENABLED", "true")
    vi.stubEnv("JOB_PROVIDER_MODE", "production")
    vi.stubEnv("RESEND_API_KEY", "re_test_key")
    vi.stubEnv("COMMUNICATIONS_FROM_EMAIL", "ops@example.com")
    vi.stubEnv("JOB_WORKER_CADENCE_SECONDS", "300")
    vi.stubEnv("COMMUNICATIONS_LINK_SECRET", "quotation-link-secret-for-tests-32b")
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_quote_detail_v1") {
        return {
          status: "OFFERED",
          publicRef: "QT-26-ABCDEF",
          caseReference: "PR-26-CASE01",
          currentVersion: {
            status: "OFFERED",
            serviceName: "Guided Relaunch",
            totalAmountMinor: 9900,
            currency: "GBP",
            paymentModel: "UPFRONT",
            scope: "Recover the suspended profile for this location.",
            exclusions: "Google decisions stay outside this quotation.",
            validUntil: new Date(Date.now() + 5 * 86_400_000).toISOString(),
          },
        }
      }
      return {
        status: "denied",
        reason: "open_action",
        communicationId,
        lifecycle: "QUEUED",
        deliveryStatus: "NONE",
      }
    })
    const denied = await quoteCommand(req("/api/operations/quotes", { operation: "queue_quote_offer_email", quoteId }))
    expect(denied.status).toBe(403)
    expect(await denied.json()).toMatchObject({ id: communicationId, lifecycle: "QUEUED", deliveryStatus: "NONE" })
    expect(mocks.rpc.mock.calls.some(call => call[0] === "admin_dev_send_email_claim_v1")).toBe(false)
  })

  it("does not call the provider again when acceptance is already unknown", async () => {
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "develop")
    vi.stubEnv("VERCEL_BRANCH_URL", "profilerelaunch-admin-git-develop-clientcove.vercel.app")
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    vi.stubEnv("CUSTOMER_ORIGIN", "https://profilerelaunch-customer-git-develop-clientcove.vercel.app")
    vi.stubEnv("AWS_EVIDENCE_BUCKET", "profilerelaunch-evidence-dev-01")
    vi.stubEnv("COMMUNICATIONS_SEND_ENABLED", "true")
    vi.stubEnv("JOB_PROVIDER_MODE", "production")
    vi.stubEnv("RESEND_API_KEY", "re_test_key")
    vi.stubEnv("COMMUNICATIONS_FROM_EMAIL", "ops@example.com")
    vi.stubEnv("COMMUNICATIONS_LINK_SECRET", "quotation-link-secret-for-tests-32b")
    const devOrigin = "https://profilerelaunch-admin-git-develop-clientcove.vercel.app"
    const { devSendEmailCommand } = await import("@/lib/communications/dev-send")
    mocks.rpc.mockResolvedValue({ status: "denied", reason: "acceptance_unknown" })
    const provider = { send: async () => { throw new Error("provider called") } }
    const denied = await devSendEmailCommand(new NextRequest(`${devOrigin}/api/operations/dev-send-email`, {
      method: "POST",
      headers: {
        origin: devOrigin,
        "content-type": "application/json",
        "idempotency-key": crypto.randomUUID(),
        cookie: `${sessionCookie}=${"a".repeat(64)}`,
      },
      body: JSON.stringify({ communicationId: quoteId, confirmed: true }),
    }), { provider })
    expect(denied.status).toBe(409)
    expect(await denied.json()).toMatchObject({ message: expect.stringMatching(/not sent again/) })
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual([
      "admin_receptionist_review_mail_context_v1",
      "admin_dev_send_email_claim_v1",
    ])
  })

  it("maps reauth_required for price approval", async () => {
    mocks.rpc.mockResolvedValue({ status: "reauth_required" })
    const denied = await catalogueCommand(req("/api/operations/catalogue", {
      operation: "approve_price_version", priceVersionId: quoteId, version: 1,
    }))
    expect(denied.status).toBe(403)
    expect(await denied.json()).toMatchObject({ message: expect.stringMatching(/30 minutes/) })
  })

  it("requires a Guard coverage UUID before sending a QUALIFIED snapshot", async () => {
    const denied = await quoteCommand(req("/api/operations/quotes", {
      operation: "record_qualification",
      serviceCode: "MANAGED_RELAUNCH",
      priceVersionId: quoteId,
      qualificationResult: "QUALIFIED",
      coverageBasis: "PAID",
      coverageStatus: "ACTIVE",
      coverageType: "PAID_GUARD",
      paidVsIncluded: "PAID",
      issuePredatesPaidCoverage: "false",
      locationId: quoteId,
      issueObservedAt: "2026-10-01T12:00:00.000Z",
    }))
    expect(denied.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("rejects a newly created price version whose effective date is not in the future", async () => {
    const denied = await catalogueCommand(req("/api/operations/catalogue", {
      operation: "create_price_version",
      serviceCode: "MANAGED_RELAUNCH",
      displayName: "Managed Relaunch",
      amountMinor: 31900,
      effectiveFrom: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
      taxBehaviour: "UNCONFIRMED",
    }))
    expect(denied.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("keeps a binding offer behind the existing eligibility check and the staff session", async () => {
    mocks.rpc.mockResolvedValue({ status: "eligibility_blocked", reason: "commercial_eligibility:establishment" })
    const blocked = await quoteCommand(req("/api/operations/quotes", {
      operation: "offer", quoteId, version: 2, quoteVersionId: quoteId,
    }))
    expect(blocked.status).toBe(409)
    const body = await blocked.json() as { message?: string }
    expect(body.message).toMatch(/purchasing establishment/)
    expect(body.message).toMatch(/country and tax eligibility/)
    expect(body.message).not.toMatch(/United States|US only|country list|restricted countr/i)

    mocks.rpc.mockResolvedValue({ status: "denied" })
    const denied = await quoteCommand(req("/api/operations/quotes", {
      operation: "offer", quoteId, version: 2, quoteVersionId: quoteId,
    }))
    expect(denied.status).toBe(403)
    expect(await denied.json()).toMatchObject({ message: "That commercial action is not allowed." })

    mocks.rpc.mockResolvedValue({ status: "unauthorized" })
    const unsigned = await quoteCommand(req("/api/operations/quotes", {
      operation: "offer", quoteId, version: 2, quoteVersionId: quoteId,
    }))
    expect(unsigned.status).toBe(401)
  })

  it("explains a known quote denial and still calls the quote command", async () => {
    const leaked = "Thanks — we'll confirm your quote and payment details shortly. 22222222-2222-4222-8222-222222222222"
    const known: Array<[string, RegExp]> = [
      ["unresolved_establishment", /Purchaser details need verification/],
      ["awaiting_confirmation", /tax treatment needs review/],
      ["tax_determination_mismatch", /tax treatment needs review/],
      ["vat_threshold", /seller turnover check/],
      ["exclusive_adds_tax", /Tax cannot be added on top/],
      ["total_above_gross", /final customer price/],
    ]
    for (const [reason, pattern] of known) {
      mocks.rpc.mockResolvedValueOnce({ status: "denied", reason, message: leaked })
      const denied = await quoteCommand(req("/api/operations/quotes", {
        operation: "offer", quoteId, version: 2, quoteVersionId: quoteId,
      }))
      expect(denied.status).toBe(403)
      const body = await denied.json() as { message?: string }
      expect(body.message).toMatch(pattern)
      expect(body.message).not.toContain(reason)
      expect(body.message).not.toContain("22222222")
      expect(body.message).not.toContain("Thanks")
      expect(JSON.stringify(body)).not.toContain(leaked)
    }
    expect(mocks.rpc).toHaveBeenCalledWith("admin_quote_command_v1", expect.objectContaining({
      p_operation: "offer",
    }))

    mocks.rpc.mockResolvedValueOnce({ status: "eligibility_blocked", reason: "unresolved_establishment", message: leaked })
    const blocked = await quoteCommand(req("/api/operations/quotes", {
      operation: "offer", quoteId, version: 2, quoteVersionId: quoteId,
    }))
    expect(blocked.status).toBe(409)
    const blockedBody = await blocked.json() as { message?: string }
    expect(blockedBody.message).toMatch(/Purchaser details need verification/)
    expect(blockedBody.message).not.toContain(leaked)

    mocks.rpc.mockResolvedValueOnce({ status: "denied", reason: "internal_debug: business 22222222-2222-4222-8222-222222222222", message: leaked })
    const unknown = await quoteCommand(req("/api/operations/quotes", {
      operation: "offer", quoteId, version: 2, quoteVersionId: quoteId,
    }))
    expect(unknown.status).toBe(403)
    const unknownBody = await unknown.json()
    expect(unknownBody).toMatchObject({ message: "That commercial action is not allowed." })
    expect(JSON.stringify(unknownBody)).not.toMatch(/internal_debug|22222222|Thanks/)

    mocks.rpc.mockResolvedValueOnce({ status: "denied", reason: "constructor", message: leaked })
    const inherited = await quoteCommand(req("/api/operations/quotes", {
      operation: "offer", quoteId, version: 2, quoteVersionId: quoteId,
    }))
    expect(inherited.status).toBe(403)
    expect(await inherited.json()).toMatchObject({ message: "That commercial action is not allowed." })

    mocks.rpc.mockResolvedValueOnce({ status: "denied", reason: "unresolved_establishment" })
    const catalogue = await catalogueCommand(req("/api/operations/catalogue", {
      operation: "approve_price_version", priceVersionId: quoteId, version: 1,
    }))
    expect(catalogue.status).toBe(403)
    expect(await catalogue.json()).toMatchObject({ message: "That commercial action is not allowed." })
  })

  it("refuses inclusive tax without an approved rate and a stale quotation", async () => {
    const missingRate = await quoteCommand(req("/api/operations/quotes", {
      operation: "set_draft_tax", quoteId, version: 2, quoteVersionId: quoteId, taxBehaviour: "INCLUSIVE",
    }))
    expect(missingRate.status).toBe(400)
    expect(await missingRate.json()).toMatchObject({
      message: "Enter the approved tax percentage before saving. The customer total stays the advertised price.",
    })
    const exclusive = await quoteCommand(req("/api/operations/quotes", {
      operation: "set_draft_tax", quoteId, version: 2, quoteVersionId: quoteId, taxBehaviour: "EXCLUSIVE", taxRateBps: 2000,
    }))
    expect(exclusive.status).toBe(400)
    expect(await exclusive.json()).toMatchObject({ message: "A published quotation cannot add tax on top of the customer price." })
    expect(mocks.rpc).not.toHaveBeenCalled()

    mocks.rpc.mockResolvedValue({ status: "conflict" })
    const stale = await quoteCommand(req("/api/operations/quotes", {
      operation: "offer", quoteId, version: 2, quoteVersionId: quoteId,
    }))
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ message: "This quotation has changed. Reload it before continuing." })
  })
})

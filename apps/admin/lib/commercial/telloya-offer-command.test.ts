/**
 * ADMIN-TY-R9-09 / R9-16 — Admin HTTP contracts for offer preview / approve_send / mail.
 * Mocked backend.rpc only. No email, Stripe, or hosted writes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  dispatchTelloya: vi.fn<(...args: unknown[]) => Promise<string>>(async () => "disabled"),
}))
vi.mock("@/lib/auth/backend", async original => ({
  ...await original<typeof import("@/lib/auth/backend")>(),
  backend: () => mocks,
}))
vi.mock("@/lib/communications/central-dispatch", async original => ({
  ...await original<typeof import("@/lib/communications/central-dispatch")>(),
  dispatchQueuedTelloyaOfferMail: (...args: unknown[]) => mocks.dispatchTelloya(...args),
}))

import { POST } from "@/app/api/enquiries/offer/route"
import { sessionCookie } from "@/lib/auth/config"
import { customerOrigin } from "@/lib/commercial/telloya-offer-command"

const origin = "https://admin.profilerelaunch.com"
const customer = "https://customer.profilerelaunch.com"
const developPortal = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
const developAdminHost = "profilerelaunch-admin-git-develop-clientcove.vercel.app"
const cleanDevSupabase = "https://zxrpyhqjlkkyjphctiam.supabase.co"
const enquiryId = "22222222-2222-4222-8222-222222222222"
const subscriptionId = "44444444-4444-4444-8444-444444444444"
const key = "33333333-3333-4333-8333-333333333333"
const token = "a".repeat(64)
const onboardingRequestId = "55555555-5555-4555-8555-555555555555"

function stubDevelopLane(customerOriginValue = developPortal) {
  vi.stubEnv("VERCEL_ENV", "preview")
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "develop")
  vi.stubEnv("VERCEL_BRANCH_URL", developAdminHost)
  vi.stubEnv("SUPABASE_URL", cleanDevSupabase)
  vi.stubEnv("CUSTOMER_ORIGIN", customerOriginValue)
}

function req(payload: unknown, headers: Record<string, string> = {}, requestOrigin = origin) {
  return new NextRequest(`${requestOrigin}/api/enquiries/offer`, {
    method: "POST",
    headers: {
      origin: requestOrigin,
      "content-type": "application/json",
      "idempotency-key": key,
      cookie: `${sessionCookie}=${token}`,
      ...headers,
    },
    body: JSON.stringify(payload),
  })
}

beforeEach(() => {
  vi.stubEnv("ADMIN_AUTH_ENABLED", "true")
  vi.stubEnv("ADMIN_ORIGIN", origin)
  vi.stubEnv("CUSTOMER_ORIGIN", customer)
  vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  vi.stubEnv("TELLOYA_ADMIN_JOURNEY_ENABLED", "true")
  vi.stubEnv("COMMUNICATIONS_LINK_SECRET", "c".repeat(32))
  vi.stubEnv("COMMUNICATIONS_LINK_KEY_VERSION", "1")
  mocks.rpc.mockReset()
  mocks.dispatchTelloya.mockReset()
  mocks.dispatchTelloya.mockResolvedValue("disabled")
})
afterEach(() => vi.unstubAllEnvs())

describe("Telloya offer HTTP command", () => {
  it("previews a draft estimate without queueing mail", async () => {
    mocks.rpc.mockResolvedValueOnce({
      status: "ready",
      previewOnly: true,
      previewMode: "draft_estimate",
      sendable: false,
      subject: "[Draft estimate] Telloya offer",
      text: "Hello",
      html: "<p>Hello</p>",
      recipient: null,
      composerVersion: 2,
    })
    const response = await POST(req({ operation: "preview", enquiryId }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      message: "Illustrative draft — not an approved offer; no email sent.",
      previewOnly: true,
      sendable: false,
      subject: "[Draft estimate] Telloya offer",
    })
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_offer_preview_v1", expect.objectContaining({
      p_enquiry: enquiryId,
      p_origin: customer,
    }))
    expect(mocks.rpc.mock.calls[0][1].p_token).toMatch(/^[a-f0-9]{64}$/)
  })

  it("composes preview from saved-draft composeFields including Managed Business Number", async () => {
    mocks.rpc.mockResolvedValueOnce({
      status: "ready",
      previewMode: "draft_estimate",
      subject: "SQL subject",
      text: "SQL text £79.00",
      html: "<p>SQL html £79.00</p>",
      composeFields: {
        enquiryRef: "TY-26-Z8MUE7",
        customerName: "Alex",
        planLabel: "Growth",
        minutesText: "300 AI receptionist minutes",
        basePrice: "£79.00",
        guardText: "not included",
        managedNumberText: "Managed Business Number included at £9.99 / month with 1,000 mobile routing minutes",
        totalPrice: "£88.99",
        customNotes: "",
        draftEstimate: true,
        reviewHref: null,
      },
    })
    const response = await POST(req({ operation: "preview", enquiryId }))
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.subject).toContain("[Draft estimate]")
    expect(body.html).toContain("£88.99")
    expect(body.html).toContain("Managed Business Number")
    expect(body.html).toContain("1,000 mobile routing minutes")
    expect(body.html).toContain("300 AI receptionist minutes")
    expect(body.text).toContain("Recurring monthly total: £88.99")
    expect(body.html).not.toContain("SQL html")
  })

  it("previews without CUSTOMER_ORIGIN and still does not send", async () => {
    vi.stubEnv("CUSTOMER_ORIGIN", "")
    mocks.rpc.mockResolvedValueOnce({
      status: "ready",
      previewMode: "draft_estimate",
      subject: "Draft",
      text: "Body",
      html: "<p>Body</p>",
    })
    const response = await POST(req({ operation: "preview", enquiryId }))
    expect(response.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_offer_preview_v1", expect.objectContaining({
      p_origin: "",
    }))
  })

  it("approve_send prepares then queues once when mail succeeds", async () => {
    const communicationId = "66666666-6666-4666-8666-666666666666"
    mocks.rpc
      .mockResolvedValueOnce({ status: "success", subscriptionId, version: 3, existing: false, onboardingRequestId })
      .mockResolvedValueOnce({
        status: "ready",
        enquiryRef: "TY-26-Z8MUE7",
        customerName: "Alex",
        planLabel: "Basic",
        minutesText: "120",
        basePrice: "£49.00",
        guardText: "not included",
        totalPrice: "£49.00",
        customNotes: "",
        draftEstimate: false,
        reviewHref: `${customer}/portal/onboarding/offer/VC-26-W6WUPJ`,
      })
      .mockResolvedValueOnce({ status: "queued", deliveryStatus: "NONE", communicationId })
    const response = await POST(req({
      operation: "approve_send",
      enquiryId,
      expectedDraftVersion: 1,
      reason: "Customer confirmed Growth after the offline demo.",
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      queued: true,
      delivered: false,
      deliveryStatus: "NONE",
      subscriptionId,
      communicationId,
      dispatch: "disabled",
    })
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual([
      "telloya_prepare_offer_from_draft_v1",
      "telloya_offer_compose_context_v1",
      "telloya_offer_mail_v1",
    ])
    expect(mocks.rpc.mock.calls[2][1]).toEqual(expect.objectContaining({
      p_origin: customer,
      p_invitation_hashes: [expect.stringMatching(/^[a-f0-9]{64}$/), expect.stringMatching(/^[a-f0-9]{64}$/), expect.stringMatching(/^[a-f0-9]{64}$/)],
      p_subject: expect.stringContaining("Telloya proposal"),
      p_html: expect.stringContaining("TELLOYA_OFFER_COMPOSER_CONTRACT_V2"),
    }))
    expect(mocks.dispatchTelloya).toHaveBeenCalledWith(communicationId, undefined)
  })

  it("approve_send and mail retry report provider acceptance through shared dispatch", async () => {
    const communicationId = "66666666-6666-4666-8666-666666666666"
    stubDevelopLane()
    const previewAdmin = `https://${developAdminHost}`
    mocks.dispatchTelloya.mockResolvedValue("accepted")
    const composeReady = {
      status: "ready",
      enquiryRef: "TY-26-Z8MUE7",
      customerName: "Alex",
      planLabel: "Basic",
      minutesText: "120",
      basePrice: "£49.00",
      guardText: "not included",
      totalPrice: "£49.00",
      customNotes: "",
      draftEstimate: false,
      reviewHref: `${developPortal}/portal/onboarding/offer/VC-26-W6WUPJ`,
    }
    mocks.rpc
      .mockResolvedValueOnce({ status: "success", subscriptionId, version: 3, existing: false, onboardingRequestId })
      .mockResolvedValueOnce(composeReady)
      .mockResolvedValueOnce({ status: "queued", deliveryStatus: "NONE", communicationId })
    const approve = await POST(req({
      operation: "approve_send",
      enquiryId,
      expectedDraftVersion: 1,
      reason: "Customer confirmed Growth after the offline demo.",
    }, {}, previewAdmin))
    expect(approve.status).toBe(200)
    expect(await approve.json()).toMatchObject({
      queued: true,
      delivered: false,
      deliveryStatus: "PROVIDER_ACCEPTED",
      dispatch: "accepted",
      message: expect.stringMatching(/Provider accepted/),
    })
    expect(mocks.dispatchTelloya).toHaveBeenCalledWith(communicationId, undefined)

    mocks.rpc.mockReset()
    mocks.dispatchTelloya.mockReset()
    mocks.dispatchTelloya.mockResolvedValue("accepted")
    mocks.rpc
      .mockResolvedValueOnce({ status: "ready", onboardingRequestId })
      .mockResolvedValueOnce(composeReady)
      .mockResolvedValueOnce({ status: "replay", deliveryStatus: "NONE", communicationId })
    const mail = await POST(req({
      operation: "mail",
      subscriptionId,
      expectedVersion: 3,
    }, {}, previewAdmin))
    expect(mail.status).toBe(200)
    expect(await mail.json()).toMatchObject({
      queued: true,
      delivered: false,
      deliveryStatus: "PROVIDER_ACCEPTED",
      dispatch: "accepted",
    })
    expect(mocks.dispatchTelloya).toHaveBeenCalledWith(communicationId, undefined)
  })

  it("accepts the trusted develop Customer Portal origin for preview, approve_send, and mail retry", async () => {
    stubDevelopLane()
    expect(customerOrigin()).toBe(developPortal)
    const previewAdmin = `https://${developAdminHost}`

    mocks.rpc.mockResolvedValueOnce({
      status: "ready",
      previewMode: "offer",
      subject: "Offer",
      text: "Body",
      html: "<p>Body</p>",
    })
    const preview = await POST(req({ operation: "preview", enquiryId }, {}, previewAdmin))
    expect(preview.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_offer_preview_v1", expect.objectContaining({
      p_origin: developPortal,
    }))

    const communicationId = "66666666-6666-4666-8666-666666666666"
    const composeReady = {
      status: "ready",
      enquiryRef: "TY-26-Z8MUE7",
      customerName: "Alex",
      planLabel: "Basic",
      minutesText: "120",
      basePrice: "£49.00",
      guardText: "not included",
      totalPrice: "£49.00",
      customNotes: "",
      draftEstimate: false,
      reviewHref: `${developPortal}/portal/onboarding/offer/VC-26-W6WUPJ`,
    }
    mocks.rpc.mockReset()
    mocks.rpc
      .mockResolvedValueOnce({ status: "success", subscriptionId, version: 3, existing: false, onboardingRequestId })
      .mockResolvedValueOnce(composeReady)
      .mockResolvedValueOnce({ status: "queued", deliveryStatus: "NONE", communicationId })
    const approve = await POST(req({
      operation: "approve_send",
      enquiryId,
      expectedDraftVersion: 1,
      reason: "Customer confirmed Growth after the offline demo.",
    }, {}, previewAdmin))
    expect(approve.status).toBe(200)
    expect(mocks.rpc.mock.calls[2][1]).toEqual(expect.objectContaining({ p_origin: developPortal }))
    expect(mocks.dispatchTelloya).toHaveBeenCalledWith(communicationId, undefined)

    mocks.rpc.mockReset()
    mocks.dispatchTelloya.mockClear()
    mocks.rpc
      .mockResolvedValueOnce({ status: "ready", onboardingRequestId })
      .mockResolvedValueOnce(composeReady)
      .mockResolvedValueOnce({ status: "queued", deliveryStatus: "NONE", communicationId })
    const mail = await POST(req({
      operation: "mail",
      subscriptionId,
      expectedVersion: 3,
    }, {}, previewAdmin))
    expect(mail.status).toBe(200)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual([
      "telloya_offer_invitation_context_v1",
      "telloya_offer_compose_context_v1",
      "telloya_offer_mail_v1",
    ])
    expect(mocks.rpc.mock.calls[2][1]).toEqual(expect.objectContaining({ p_origin: developPortal }))
    expect(mocks.dispatchTelloya).toHaveBeenCalledWith(communicationId, undefined)
  })

  it("refuses mismatched, production, and arbitrary vercel.app origins on the develop lane", async () => {
    const previewAdmin = `https://${developAdminHost}`
    stubDevelopLane("https://customer.profilerelaunch.com")
    expect(customerOrigin()).toBeNull()
    expect((await POST(req({
      operation: "approve_send",
      enquiryId,
      expectedDraftVersion: 1,
      reason: "Customer confirmed Growth after the offline demo.",
    }, {}, previewAdmin))).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()

    stubDevelopLane("https://evil-team-customer-git-develop-other.vercel.app")
    expect(customerOrigin()).toBeNull()

    stubDevelopLane("https://profilerelaunch-customer-git-feature-clientcove.vercel.app")
    expect(customerOrigin()).toBeNull()

    stubDevelopLane("https://arbitrary.vercel.app")
    expect(customerOrigin()).toBeNull()
    expect((await POST(req({
      operation: "mail",
      subscriptionId,
      expectedVersion: 3,
    }, {}, previewAdmin))).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("keeps production-host allowlist rules outside the develop mail lane", async () => {
    vi.stubEnv("CUSTOMER_ORIGIN", customer)
    expect(customerOrigin()).toBe(customer)
    vi.stubEnv("CUSTOMER_ORIGIN", "https://portal.telloya.com")
    expect(customerOrigin()).toBe("https://portal.telloya.com")
    vi.stubEnv("CUSTOMER_ORIGIN", "https://localhost")
    expect(customerOrigin()).toBe("https://localhost")
    vi.stubEnv("CUSTOMER_ORIGIN", developPortal)
    expect(customerOrigin()).toBeNull()
    vi.stubEnv("CUSTOMER_ORIGIN", "https://evil.example")
    expect(customerOrigin()).toBeNull()
  })

  it("keeps a prepared offer when mail is disabled and does not invent delivery", async () => {
    mocks.rpc
      .mockResolvedValueOnce({
        status: "success",
        subscriptionId,
        version: 2,
        onboardingRequestId: "55555555-5555-4555-8555-555555555555",
      })
      .mockResolvedValueOnce({
        status: "ready",
        enquiryRef: "TY-26-Z8MUE7",
        planLabel: "Basic",
        minutesText: "120",
        basePrice: "£49.00",
        guardText: "not included",
        totalPrice: "£49.00",
        reviewHref: `${customer}/portal/onboarding/offer/VC-26-W6WUPJ`,
      })
      .mockResolvedValueOnce({ status: "mail_disabled" })
    const response = await POST(req({
      operation: "approve_send",
      enquiryId,
      expectedDraftVersion: 1,
      reason: "Customer confirmed Growth after the offline demo.",
    }))
    expect(response.status).toBe(403)
    const body = await response.json()
    expect(body.message).toMatch(/mail control is enabled/)
    expect(body).toMatchObject({ prepared: true, queued: false, subscriptionId })
    expect(body.message).not.toMatch(/delivered|provider accepted/i)
  })

  it.each([
    ["catalogue", "approved Telloya plan catalogue is not configured"],
    ["agreement", "approved service agreement is not configured"],
    ["custom_approval", "Custom draft saved — approval required"],
    ["standard_mismatch", "approved catalogue no longer matches"],
  ] as const)("maps prepare terms_unconfigured/%s fail-closed", async (reason, fragment) => {
    mocks.rpc.mockResolvedValueOnce({ status: "terms_unconfigured", reason })
    const response = await POST(req({
      operation: "approve_send",
      enquiryId,
      expectedDraftVersion: 1,
      reason: "Customer confirmed Growth after the offline demo.",
    }))
    expect(response.status).toBe(409)
    expect(await response.text()).toContain(fragment)
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.rpc.mock.calls[0][0]).toBe("telloya_prepare_offer_from_draft_v1")
  })

  it("maps prepare denied/offer_persist without database internals", async () => {
    mocks.rpc.mockResolvedValueOnce({ status: "denied", reason: "offer_persist" })
    const response = await POST(req({
      operation: "approve_send",
      enquiryId,
      expectedDraftVersion: 1,
      reason: "Customer confirmed Growth after the offline demo.",
    }))
    expect(response.status).toBe(409)
    const text = await response.text()
    expect(text).toContain("could not be recorded from the saved draft")
    expect(text).toContain("Nothing was issued")
    expect(text).not.toMatch(/subscription_id|not-null|commercial_offer_managed_number|violates/i)
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })

  it("hides thrown prepare failures from staff", async () => {
    mocks.rpc.mockRejectedValueOnce(new Error('null value in column "subscription_id" of relation "commercial_offer_managed_number" violates not-null constraint'))
    const response = await POST(req({
      operation: "approve_send",
      enquiryId,
      expectedDraftVersion: 1,
      reason: "Customer confirmed Growth after the offline demo.",
    }))
    expect(response.status).toBe(503)
    const text = await response.text()
    expect(text).toContain("We could not confirm whether the offer was prepared")
    expect(text).toContain("Reload the enquiry to check its current status before retrying")
    expect(text).not.toContain("Nothing was issued")
    expect(text).not.toMatch(/subscription_id|not-null|commercial_offer_managed_number|violates/i)
  })

  it.each([
    ["unresolved_establishment", "Purchaser details need verification"],
    ["conflicting_establishment", "Purchaser details need verification"],
    ["country_not_eligible", "purchasing country is not eligible"],
    ["seller_vat_not_eligible", "Seller VAT position does not allow"],
    ["tax_determination_mismatch", "Tax treatment does not match"],
  ] as const)("maps prepare denied/%s commercial eligibility fail-closed", async (reason, fragment) => {
    mocks.rpc.mockResolvedValueOnce({ status: "denied", reason })
    const response = await POST(req({
      operation: "approve_send",
      enquiryId,
      expectedDraftVersion: 1,
      reason: "Customer confirmed Growth after the offline demo.",
    }))
    expect(response.status).toBe(409)
    expect(await response.text()).toContain(fragment)
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.rpc.mock.calls[0][0]).toBe("telloya_prepare_offer_from_draft_v1")
  })

  it("refuses approve_send without CUSTOMER_ORIGIN and refuses forged origins", async () => {
    vi.stubEnv("CUSTOMER_ORIGIN", "")
    const missing = await POST(req({
      operation: "approve_send",
      enquiryId,
      expectedDraftVersion: 1,
      reason: "Customer confirmed Growth after the offline demo.",
    }))
    expect(missing.status).toBe(403)
    expect(await missing.text()).toMatch(/customer portal address is not configured/)
    expect(mocks.rpc).not.toHaveBeenCalled()

    vi.stubEnv("CUSTOMER_ORIGIN", customer)
    expect((await POST(req({
      operation: "approve_send",
      enquiryId,
      expectedDraftVersion: 1,
      reason: "Customer confirmed Growth after the offline demo.",
    }, { origin: "https://evil.example" }))).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("queues replacement email through telloya_offer_mail_v1 without preparing from the locked draft", async () => {
    const communicationId = "66666666-6666-4666-8666-666666666666"
    mocks.rpc
      .mockResolvedValueOnce({ status: "ready", onboardingRequestId })
      .mockResolvedValueOnce({
        status: "ready",
        enquiryRef: "TY-26-Z8MUE7",
        customerName: "Alex",
        planLabel: "Growth",
        minutesText: "300 AI receptionist minutes",
        basePrice: "£79.00",
        guardText: "1 location at £9.99 each (£9.99)",
        managedNumberText: "Managed Business Number included at £9.99 / month with 1,000 mobile routing minutes",
        totalPrice: "£98.98",
        customNotes: "",
        draftEstimate: false,
        reviewHref: `${customer}/portal/onboarding/offer/VC-26-W6WUPJ`,
      })
      .mockResolvedValueOnce({ status: "queued", deliveryStatus: "NONE", communicationId })
    const response = await POST(req({
      operation: "mail",
      subscriptionId,
      expectedVersion: 4,
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      queued: true,
      delivered: false,
      communicationId,
    })
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual([
      "telloya_offer_invitation_context_v1",
      "telloya_offer_compose_context_v1",
      "telloya_offer_mail_v1",
    ])
    expect(mocks.rpc.mock.calls[1][1]).toEqual(expect.objectContaining({
      p_subscription: subscriptionId,
    }))
    expect(mocks.rpc.mock.calls[2][1]).toEqual(expect.objectContaining({
      p_subscription: subscriptionId,
      p_expected_version: 4,
    }))
  })

  it("passes Managed Business Number on a replacement offer and preserves it when omitted", async () => {
    const amendmentId = "66666666-6666-4666-8666-666666666666"
    const planVersionId = "77777777-7777-4777-8777-777777777777"
    mocks.rpc.mockResolvedValueOnce({ status: "recorded", decision: "REVISED" })
    const revised = await POST(req({
      operation: "revision",
      amendmentId,
      expectedVersion: 1,
      decision: "REVISED",
      planVersionId,
      guardLocationIds: [],
      managedBusinessNumber: true,
    }))
    expect(revised.status).toBe(200)
    expect(await revised.json()).toMatchObject({ message: "The revised offer is ready. The previous offer is canceled." })
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_offer_revision_v1", expect.objectContaining({
      p_amendment: amendmentId,
      p_decision: "REVISED",
      p_plan: planVersionId,
      p_locations: [],
      p_managed: true,
    }))

    mocks.rpc.mockReset()
    mocks.rpc.mockResolvedValueOnce({ status: "unchanged" })
    const omitted = await POST(req({
      operation: "revision",
      amendmentId,
      expectedVersion: 1,
      decision: "REVISED",
      planVersionId,
      guardLocationIds: [],
    }))
    expect(omitted.status).toBe(409)
    expect(await omitted.json()).toMatchObject({ message: "That selection matches the current offer. No replacement was created." })
    expect(mocks.rpc).toHaveBeenCalledWith("telloya_offer_revision_v1", expect.objectContaining({
      p_managed: null,
    }))
  })

  it("stays closed when the admin journey flag is off", async () => {
    vi.stubEnv("TELLOYA_ADMIN_JOURNEY_ENABLED", "false")
    const response = await POST(req({ operation: "preview", enquiryId }))
    expect(response.status).toBe(403)
    expect(await response.text()).toMatch(/flag is not enabled/)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})

import { describe, expect, it } from "vitest"
import { parseCaseService, type CustomerCaseService } from "./parse"
import { presentGoogleAccess } from "./google-access"

const selector = `ca-${"ab".repeat(32)}`
const validUntil = "2026-11-01T12:00:00.000Z"

function payload(overrides: Record<string, unknown> = {}) {
  return {
    found: true,
    case: {
      reference: "PR-26-ABCDEF",
      businessName: "Harbour Bakery",
      locationName: "High Street",
      serviceTrack: "GUIDED",
    },
    quote: {
      reference: "QT-26-ABCDEF",
      serviceName: "Guided profile help",
      scope: "We prepare the profile relaunch for this location.",
      exclusions: "Directory listings outside this location are excluded.",
      successDefinition: "Success means the profile is submitted for reinstatement.",
      standardAmountMinor: 29900,
      discountAmountMinor: 0,
      quotedAmountMinor: 29900,
      taxAmountMinor: 0,
      totalAmountMinor: 29900,
      currency: "GBP",
      taxBehaviour: "NOT_APPLICABLE",
      paymentTiming: "You pay the quoted amount before work starts.",
      validUntil,
      termsReference: "The service terms sent with this quote apply.",
      serviceCode: "GUIDED_RELAUNCH",
      paymentModel: "UPFRONT",
      commercialAgreementVersion: null,
      commercialAgreementHash: null,
      commercialAgreementBody: null,
      commercialAgreementReady: false,
      status: "offered",
      orderReference: null,
      acceptedAt: null,
      paymentNext: null,
      canAccept: true,
    },
    serviceAgreement: null,
    casePermission: null,
    actions: [{ selector, kind: "quote", target: null }],
    ...overrides,
  }
}

describe("case service parser", () => {
  it("accepts the portal projection and rejects an unexpected key", () => {
    const parsed = parseCaseService(payload())
    expect(parsed).toMatchObject({ found: true, case: { reference: "PR-26-ABCDEF" } })
    expect(parseCaseService({ ...payload(), stripeCustomerId: "cus_secret" })).toBeNull()
    expect(parseCaseService(payload({ googleAccess: { status: "verified" } }))).toMatchObject({
      googleAccess: { status: "verified" },
    })
    expect(parseCaseService(payload({ googleAccess: { status: "unverified" } }))).toMatchObject({
      googleAccess: { status: "unverified" },
    })
    expect(parseCaseService(payload({ googleAccess: { status: "unavailable" } }))).toMatchObject({
      googleAccess: { status: "unavailable" },
    })
    expect(parseCaseService(payload({ googleAccess: { status: "revoked", id: "secret" } }))).toBeNull()
    expect(parseCaseService(payload({ googleAccess: { status: "NOT_ISSUED" } }))).toBeNull()
    expect(parseCaseService({ ...payload(), quote: { ...(payload().quote as object), quoteId: "11111111-1111-4111-8111-111111111111" } })).toBeNull()
  })

  it("treats a bare not-found object as missing and anything richer as unavailable", () => {
    expect(parseCaseService({ found: false })).toBe("not_found")
    expect(parseCaseService({ found: false, reason: "not_owner" })).toBeNull()
    expect(parseCaseService({ found: true })).toBeNull()
  })

  it("fails closed on an unexpected status, a quote selector used as a revocation, and a raw action id", () => {
    const badStatus = payload()
    ;(badStatus.quote as { status: string }).status = "OFFERED"
    expect(parseCaseService(badStatus)).toBeNull()
    expect(parseCaseService(payload({
      actions: [{ selector, kind: "revocation", target: null }],
    }))).toBeNull()
    expect(parseCaseService(payload({
      actions: [{ selector: "11111111-1111-4111-8111-111111111111", kind: "quote", target: null }],
    }))).toBeNull()
  })

  it("accepts a ready agreement body and rejects a body that is not marked ready", () => {
    const hash = "0a8da28dfddcbab53daf037ba952b2f55c5cbf1d4122bebfbcdc285e36c43bc4"
    const body = "ProfileRelaunch Ltd — Paid-service agreement\n\nThe quotation states the scope."
    const ready = parseCaseService(payload({
      quote: {
        ...(payload().quote as object),
        commercialAgreementVersion: "PS-2026-10-14.2",
        commercialAgreementHash: hash,
        commercialAgreementBody: body,
        commercialAgreementReady: true,
      },
    }))
    expect(ready).toMatchObject({ found: true, quote: { commercialAgreementBody: body, commercialAgreementReady: true } })
    expect(parseCaseService(payload({
      quote: {
        ...(payload().quote as object),
        commercialAgreementVersion: "PS-2026-10-14.2",
        commercialAgreementHash: hash,
        commercialAgreementBody: body,
        commercialAgreementReady: false,
      },
    }))).toBeNull()
    expect(parseCaseService(payload({
      quote: {
        ...(payload().quote as object),
        commercialAgreementVersion: "PS-2026-10-14.2",
        commercialAgreementHash: hash,
        commercialAgreementBody: null,
        commercialAgreementReady: true,
      },
    }))).toBeNull()
  })

  it("keeps the parsed value free of internal identifiers", () => {
    const parsed = parseCaseService(payload()) as CustomerCaseService
    expect(JSON.stringify(parsed)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
    expect(parsed.actions[0]?.selector).toBe(selector)
  })

  it("presents the owned-case googleAccess RPC contract", () => {
    const managed = (status: string, permission: unknown = null) => payload({
      case: { ...payload().case, serviceTrack: "MANAGED" },
      casePermission: permission,
      googleAccess: { status },
    })
    const present = (value: unknown, historicalActivation = false) => {
      const parsed = parseCaseService(value)
      expect(parsed).not.toBeNull()
      expect(parsed).not.toBe("not_found")
      if (!parsed || parsed === "not_found") return "unknown"
      return presentGoogleAccess({
        serviceTrack: parsed.case.serviceTrack,
        loaded: true,
        locationName: parsed.case.locationName,
        permissionRecorded: Boolean(parsed.casePermission),
        historicalActivation,
        google: parsed.googleAccess,
      })
    }
    expect(present(managed("verified"))).toBe("verified")
    expect(present(managed("revoked"))).toBe("revoked")
    expect(present(managed("unavailable"))).toBe("unavailable")
    expect(present(managed("unverified"))).toBe("not_yet_required")
    expect(present(managed("unverified"), true)).toBe("unverified")
    expect(present(payload({
      case: { ...payload().case, serviceTrack: "MANAGED" },
      casePermission: null,
    }), true)).toBe("unknown")
  })
})

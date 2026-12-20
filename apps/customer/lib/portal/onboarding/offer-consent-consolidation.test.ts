import { describe, expect, it } from "vitest"
import {
  telloyaHostedApprovedAgreementConfirmations,
  telloyaHostedApprovedAgreementVersionRef,
} from "../../../../../lib/commercial/telloya-hosted-approved-agreement"
import {
  cadencePhrase,
  connectionDutyCopy,
  consolidateOfferConsents,
  overageCapExampleMinutes,
  overageRateLabel,
} from "./offer-consent-consolidation"
import type { ReadyOffer } from "./offer-types"

const telloyaReady: ReadyOffer = {
  status: "ready",
  offerRef: "VC-26-W6WUPJ",
  offerVersion: 2,
  product: "Telloya",
  businessName: "Harbour Bakery",
  locations: ["High Street"],
  guardLocations: [],
  services: ["Telloya"],
  priceMinor: 4900,
  currency: "GBP",
  taxBehaviour: "NOT_APPLICABLE",
  taxMinor: null,
  totalMinor: 4900,
  cadence: "MONTH",
  recurring: true,
  agreement: {
    title: "Telloya — Paid Service Agreement",
    body: "Body",
    cancellation: "Cancel later.",
    versionRef: telloyaHostedApprovedAgreementVersionRef,
    confirmations: telloyaHostedApprovedAgreementConfirmations.map(item => ({ ...item })),
  },
  conditions: {
    tier: "Basic",
    includedMinutes: 120,
    minutesRollover: false,
    baseAmountMinor: 4900,
    guardIncluded: false,
    guardUnitMinor: 999,
    guardQuantity: 0,
    overagePermitted: true,
    overageRateMinor: 25,
  },
  nextStep: "Accept the agreement.",
}

describe("consolidateOfferConsents", () => {
  it("consolidates only the exact approved Telloya confirmation set", () => {
    expect(consolidateOfferConsents(telloyaReady)).toEqual({
      mode: "telloya-approved-b",
      keys: {
        businessAuthority: "business_authority",
        forwardingDuty: "forwarding_duty",
        recurringPayment: "recurring_payment",
      },
      businessName: "Harbour Bakery",
      managedBusinessNumber: false,
    })
    expect(connectionDutyCopy(false)).toMatch(/forward calls only when Telloya asks/)
    expect(connectionDutyCopy(true)).toMatch(/do not configure call forwarding/)
    expect(consolidateOfferConsents({
      ...telloyaReady,
      services: ["Telloya", "Managed Business Number"],
      conditions: { ...telloyaReady.conditions, managedBusinessNumberIncluded: true },
    })?.managedBusinessNumber).toBe(true)
  })

  it("falls back when the product, version, cadence, or labels differ", () => {
    expect(consolidateOfferConsents({ ...telloyaReady, product: "Complete" })).toBeNull()
    expect(consolidateOfferConsents({
      ...telloyaReady,
      agreement: { ...telloyaReady.agreement, versionRef: "TELLOYA-OTHER" },
    })).toBeNull()
    expect(consolidateOfferConsents({ ...telloyaReady, cadence: "YEAR" })).toBeNull()
    expect(consolidateOfferConsents({
      ...telloyaReady,
      agreement: {
        ...telloyaReady.agreement,
        confirmations: [
          { key: "business_authority", label: "Different authority wording." },
          telloyaHostedApprovedAgreementConfirmations[1],
          telloyaHostedApprovedAgreementConfirmations[2],
        ].map(item => ({ ...item })),
      },
    })).toBeNull()
    expect(consolidateOfferConsents({
      ...telloyaReady,
      agreement: {
        ...telloyaReady.agreement,
        confirmations: [{ key: "business_authority", label: telloyaHostedApprovedAgreementConfirmations[0].label }],
      },
    })).toBeNull()
  })
})

describe("overage helpers", () => {
  it("formats rates and only invents minute examples when the maths is exact", () => {
    expect(overageRateLabel(25)).toBe("25p")
    expect(overageRateLabel(125)).toBe("£1.25")
    expect(overageCapExampleMinutes(10, 25)).toBe(40)
    expect(overageCapExampleMinutes(10, 30)).toBeNull()
    expect(cadencePhrase("MONTH")).toBe("month")
    expect(cadencePhrase("ONCE")).toBeNull()
  })
})

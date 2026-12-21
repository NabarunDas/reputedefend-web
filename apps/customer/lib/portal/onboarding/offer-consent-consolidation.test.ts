import { describe, expect, it } from "vitest"
import {
  telloyaHostedApprovedAgreementConfirmations,
  telloyaHostedApprovedAgreementVersionRef,
} from "../../../../../lib/commercial/telloya-hosted-approved-agreement"
import {
  telloyaProposedAgreementConfirmations,
  telloyaProposedAgreementVersionRef,
} from "../../../../../lib/commercial/telloya-proposed-connection-agreement"
import {
  cadencePhrase,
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

const forwardingLabel = telloyaHostedApprovedAgreementConfirmations.find(item => item.key === "forwarding_duty")!.label
const connectionLabel = telloyaProposedAgreementConfirmations.find(item => item.key === "connection_duty")!.label

describe("consolidateOfferConsents", () => {
  it("keeps historic -B offers on the exact forwarding_duty label for both connection methods", () => {
    expect(consolidateOfferConsents(telloyaReady)).toEqual({
      mode: "telloya-approved-b",
      keys: {
        businessAuthority: "business_authority",
        connectionKey: "forwarding_duty",
        recurringPayment: "recurring_payment",
      },
      businessName: "Harbour Bakery",
      connectionLabel: forwardingLabel,
    })
    expect(consolidateOfferConsents({
      ...telloyaReady,
      services: ["Telloya", "Managed Business Number"],
      conditions: { ...telloyaReady.conditions, managedBusinessNumberIncluded: true },
    })).toEqual({
      mode: "telloya-approved-b",
      keys: {
        businessAuthority: "business_authority",
        connectionKey: "forwarding_duty",
        recurringPayment: "recurring_payment",
      },
      businessName: "Harbour Bakery",
      connectionLabel: forwardingLabel,
    })
  })

  it("uses connection_duty only when the assigned agreement is TELLOYA-REVIEW-2026-12-20-C", () => {
    const connectionOffer: ReadyOffer = {
      ...telloyaReady,
      agreement: {
        ...telloyaReady.agreement,
        versionRef: telloyaProposedAgreementVersionRef,
        confirmations: telloyaProposedAgreementConfirmations.map(item => ({ ...item })),
      },
    }
    expect(consolidateOfferConsents(connectionOffer)).toEqual({
      mode: "telloya-connection-c",
      keys: {
        businessAuthority: "business_authority",
        connectionKey: "connection_duty",
        recurringPayment: "recurring_payment",
      },
      businessName: "Harbour Bakery",
      connectionLabel,
    })
    expect(consolidateOfferConsents({
      ...connectionOffer,
      services: ["Telloya", "Managed Business Number"],
      conditions: { ...connectionOffer.conditions, managedBusinessNumberIncluded: true },
    })?.keys.connectionKey).toBe("connection_duty")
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

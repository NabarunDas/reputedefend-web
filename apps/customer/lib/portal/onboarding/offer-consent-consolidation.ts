/**
 * Optional UI consolidation for the exact approved Telloya confirmation set.
 *
 * Maps two visible checkboxes onto the existing accept payload fields without
 * inventing consent for unknown versions, keys, labels, products, or cadences.
 * Fallback is the original per-confirmation controls.
 */

import {
  telloyaApprovedAgreementConfirmations,
  telloyaApprovedAgreementVersionRef,
} from "../../../../../lib/commercial/telloya-approved-agreement-fixture"
import type { ReadyOffer } from "./offer-types"

export type ConsolidatedConsentKeys = {
  businessAuthority: "business_authority"
  forwardingDuty: "forwarding_duty"
  recurringPayment: "recurring_payment"
}

const APPROVED = telloyaApprovedAgreementConfirmations

function confirmationMatches(
  items: ReadyOffer["agreement"]["confirmations"],
  key: (typeof APPROVED)[number]["key"],
  label: (typeof APPROVED)[number]["label"],
): boolean {
  return items.some(item => item.key === key && item.label === label)
}

/**
 * Returns a consolidated UX plan only when the offer carries the exact
 * approved Telloya confirmation set and monthly cadence. Otherwise null
 * (render each required confirmation explicitly).
 */
export function consolidateOfferConsents(offer: ReadyOffer): {
  mode: "telloya-approved-b"
  keys: ConsolidatedConsentKeys
  businessName: string
} | null {
  if (offer.product !== "Telloya") return null
  if (offer.agreement.versionRef !== telloyaApprovedAgreementVersionRef) return null
  if (!offer.recurring || offer.cadence !== "MONTH") return null

  const items = offer.agreement.confirmations
  if (items.length !== APPROVED.length) return null
  for (const expected of APPROVED) {
    if (!confirmationMatches(items, expected.key, expected.label)) return null
  }
  // Reject unexpected extra keys under a matching length (order-independent).
  const keys = new Set(items.map(item => item.key))
  if (keys.size !== APPROVED.length) return null
  for (const expected of APPROVED) {
    if (!keys.has(expected.key)) return null
  }

  return {
    mode: "telloya-approved-b",
    keys: {
      businessAuthority: "business_authority",
      forwardingDuty: "forwarding_duty",
      recurringPayment: "recurring_payment",
    },
    businessName: offer.businessName,
  }
}

export function cadencePhrase(cadence: ReadyOffer["cadence"]): "month" | "year" | null {
  if (cadence === "MONTH") return "month"
  if (cadence === "YEAR") return "year"
  return null
}

/** Format an overage rate for customer copy (e.g. 25 → "25p"). */
export function overageRateLabel(rateMinor: number): string {
  if (rateMinor > 0 && rateMinor < 100) return `${rateMinor}p`
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(rateMinor / 100)
}

/**
 * Example minutes for a whole-pound cap only when the rate divides evenly.
 * Returns null when the example would be misleading.
 */
export function overageCapExampleMinutes(capPounds: number, rateMinor: number): number | null {
  if (!Number.isInteger(capPounds) || capPounds < 1 || rateMinor < 1) return null
  const capMinor = capPounds * 100
  if (capMinor % rateMinor !== 0) return null
  return capMinor / rateMinor
}

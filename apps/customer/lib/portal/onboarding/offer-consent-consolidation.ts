/**
 * Optional UI consolidation for the exact confirmation set on the assigned
 * Telloya agreement. Maps two visible checkboxes onto the payload keys that
 * agreement requires. Fallback is the original per-confirmation controls.
 *
 * Historic TELLOYA-REVIEW-2026-11-28-B offers keep forwarding_duty with that
 * agreement's exact label. Connection-specific consent (connection_duty) is
 * only used when TELLOYA-REVIEW-2026-12-20-C is assigned to the offer.
 */

import {
  telloyaHostedApprovedAgreementConfirmations,
  telloyaHostedApprovedAgreementVersionRef,
} from "../../../../../lib/commercial/telloya-hosted-approved-agreement"
import {
  telloyaProposedAgreementConfirmations,
  telloyaProposedAgreementVersionRef,
} from "../../../../../lib/commercial/telloya-proposed-connection-agreement"
import type { ReadyOffer } from "./offer-types"

const HOSTED = telloyaHostedApprovedAgreementConfirmations
const CONNECTION = telloyaProposedAgreementConfirmations

function confirmationMatches(
  items: ReadyOffer["agreement"]["confirmations"],
  key: string,
  label: string,
): boolean {
  return items.some(item => item.key === key && item.label === label)
}

function exactSet(
  items: ReadyOffer["agreement"]["confirmations"],
  expected: readonly { key: string; label: string }[],
): boolean {
  if (items.length !== expected.length) return false
  const keys = new Set(items.map(item => item.key))
  if (keys.size !== expected.length) return false
  for (const item of expected) {
    if (!keys.has(item.key) || !confirmationMatches(items, item.key, item.label)) return false
  }
  return true
}

export type ConsolidatedConsent =
  | {
      mode: "telloya-approved-b"
      keys: {
        businessAuthority: "business_authority"
        connectionKey: "forwarding_duty"
        recurringPayment: "recurring_payment"
      }
      businessName: string
      connectionLabel: string
    }
  | {
      mode: "telloya-connection-c"
      keys: {
        businessAuthority: "business_authority"
        connectionKey: "connection_duty"
        recurringPayment: "recurring_payment"
      }
      businessName: string
      connectionLabel: string
    }

/**
 * Returns a consolidated UX plan only when the offer carries an exact known
 * Telloya confirmation set and monthly cadence. Otherwise null.
 */
export function consolidateOfferConsents(offer: ReadyOffer): ConsolidatedConsent | null {
  if (offer.product !== "Telloya") return null
  if (!offer.recurring || offer.cadence !== "MONTH") return null

  const items = offer.agreement.confirmations
  if (offer.agreement.versionRef === telloyaHostedApprovedAgreementVersionRef && exactSet(items, HOSTED)) {
    const forwarding = HOSTED.find(item => item.key === "forwarding_duty")
    if (!forwarding) return null
    return {
      mode: "telloya-approved-b",
      keys: {
        businessAuthority: "business_authority",
        connectionKey: "forwarding_duty",
        recurringPayment: "recurring_payment",
      },
      businessName: offer.businessName,
      connectionLabel: forwarding.label,
    }
  }
  if (offer.agreement.versionRef === telloyaProposedAgreementVersionRef && exactSet(items, CONNECTION)) {
    const connection = CONNECTION.find(item => item.key === "connection_duty")
    if (!connection) return null
    return {
      mode: "telloya-connection-c",
      keys: {
        businessAuthority: "business_authority",
        connectionKey: "connection_duty",
        recurringPayment: "recurring_payment",
      },
      businessName: offer.businessName,
      connectionLabel: connection.label,
    }
  }
  return null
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

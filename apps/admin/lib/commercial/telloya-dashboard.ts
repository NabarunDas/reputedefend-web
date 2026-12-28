/**
 * Figures the Telloya overview can show from the reads it already has.
 *
 * A missing or disabled read is Unavailable. A genuine empty result is zero.
 * Live receptionists are not derived from allocated numbers.
 */

import type { CommercialProviderLane } from "./provider-lane"

export type DashboardFigure = { value: string; hint: string }

export function telloyaSalesFigure(input: { telloyaOnPage: number; pageFull: boolean }): DashboardFigure {
  if (input.pageFull && input.telloyaOnPage === 0) {
    return { value: "Unavailable", hint: "This page has no Telloya enquiry. Older pages were not read." }
  }
  if (input.pageFull) return { value: String(input.telloyaOnPage), hint: "Telloya enquiries on this page" }
  if (input.telloyaOnPage === 0) return { value: "0", hint: "No active Telloya enquiry" }
  return { value: String(input.telloyaOnPage), hint: "Active Telloya enquiries" }
}

export function telloyaSetupFigure(input: { enabled: boolean; unavailable: boolean; count: number }): DashboardFigure {
  if (!input.enabled) return { value: "Unavailable", hint: "Setup queue is not enabled" }
  if (input.unavailable) return { value: "Unavailable", hint: "Setup queue could not be read" }
  if (input.count === 0) return { value: "0", hint: "No paid Telloya subscription is waiting" }
  return { value: String(input.count), hint: "Paid Telloya subscriptions in setup" }
}

/** Distinct subscriptions with a LIVE Telloya provision. Allocation is not this count. LIVE on the DEV lane is authorised testing, not production live answering. */
export function telloyaActiveFigure(input?: {
  unavailable: boolean
  count: number
  lane?: CommercialProviderLane | null
}): DashboardFigure {
  if (!input) return { value: "Unavailable", hint: "Managed services could not be read" }
  if (input.unavailable) return { value: "Unavailable", hint: "Managed services could not be read" }
  const production = input.lane === "production"
  if (input.count === 0) {
    return {
      value: "0",
      hint: production ? "No Telloya service is marked active" : "No Telloya service is active for DEV testing",
    }
  }
  return {
    value: String(input.count),
    hint: production
      ? "Authorised active services. Live answering stays off until that capability is enabled."
      : "Active for DEV testing. This is not production live answering.",
  }
}

export function telloyaActiveKpiLabel(lane?: CommercialProviderLane | null): string {
  return lane === "production" ? "Active services" : "Active for DEV testing"
}

/** Distinct subscriptions with only SUSPENDED Telloya provisions. */
export function telloyaSuspendedFigure(input?: { unavailable: boolean; count: number }): DashboardFigure {
  if (!input) return { value: "Unavailable", hint: "Managed services could not be read" }
  if (input.unavailable) return { value: "Unavailable", hint: "Managed services could not be read" }
  if (input.count === 0) return { value: "0", hint: "No suspended Telloya service" }
  return { value: String(input.count), hint: "Suspended Telloya services" }
}

export function telloyaAttentionFigure(input: { unavailable: boolean; count: number }): DashboardFigure {
  if (input.unavailable) return { value: "Unavailable", hint: "Allocated numbers could not be read" }
  if (input.count === 0) return { value: "0", hint: "No allocated number is flagged" }
  return { value: String(input.count), hint: "Allocated numbers flagged" }
}

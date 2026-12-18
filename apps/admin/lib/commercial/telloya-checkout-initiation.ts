/**
 * Telloya-gated commercial Checkout initiation (ADMIN-TY-R9-04).
 *
 * Reuses ProfileRelaunch preparation facts and the shared initiation adapter.
 * Default operational behaviour stays fail-closed: no Stripe network, no paid
 * claim from a success redirect, and no voice/Guard activation.
 */

import {
  commercialCheckoutPreparationOk,
  initiateCommercialCheckout,
  type CommercialCheckoutInitiationDeps,
  type CommercialCheckoutInitiationResult,
  type CommercialCheckoutPreparation,
} from "../../../../lib/payments/commercial-checkout-initiation"
import type { PaymentProvider } from "../../../../lib/payments/provider"
import { telloyaCatalogueProposal, telloyaOwnerApprovedPolicy, telloyaProposedMonthlyMinor, type TelloyaStandardTier } from "./telloya-catalogue-proposal"
import type { TelloyaBillingRecord, TelloyaCheckoutIntent } from "./telloya-checkout"
import { telloyaCheckoutReturn } from "./telloya-checkout"

export type TelloyaCheckoutPlanGate = {
  tier: TelloyaStandardTier | "CUSTOM"
  /** Approved Custom base amount excluding Guard. Required when tier is CUSTOM. */
  approvedCustomBaseMinor?: number | null
  guardLocations: number
  amountMinor: number
  guardChargeMinor: number
  managedBusinessNumber?: boolean
  managedBusinessNumberChargeMinor?: number
  agreementStatus: string
  agreementHash: string | null
  taxApproval: string
  offerStatus: string
  pendingAmendment: boolean
  businessAuthorityVerified: boolean
  customerMatches: boolean
  fixture?: boolean
}

export type TelloyaCheckoutInitiationInput = {
  preparation: CommercialCheckoutPreparation
  plan: TelloyaCheckoutPlanGate
  intent?: TelloyaCheckoutIntent | null
  billing?: TelloyaBillingRecord
  deps: CommercialCheckoutInitiationDeps
}

function guardChargeMatches(locations: number, chargeMinor: number): boolean {
  if (!Number.isInteger(locations) || locations < 0) return false
  if (!Number.isInteger(chargeMinor) || chargeMinor < 0) return false
  return chargeMinor === telloyaOwnerApprovedPolicy.guardPerLocationMinor * locations
}

function managedNumberChargeMatches(included: boolean, chargeMinor: number): boolean {
  if (!Number.isInteger(chargeMinor) || chargeMinor < 0) return false
  return chargeMinor === (included ? telloyaCatalogueProposal.prices.managedBusinessNumberMinor : 0)
}

/**
 * Verifies the reserved monthly total against owner-approved Telloya plan
 * prices and Guard quantity. Custom requires a separately approved base.
 */
export function telloyaCheckoutPlanAmountAllowed(plan: TelloyaCheckoutPlanGate): { ok: true } | { ok: false; reason: string } {
  if (plan.fixture) return { ok: false, reason: "fixture_offer" }
  if (plan.offerStatus !== "ACCEPTED") return { ok: false, reason: "offer_not_accepted" }
  if (plan.pendingAmendment) return { ok: false, reason: "amendment_pending" }
  if (!plan.businessAuthorityVerified) return { ok: false, reason: "authority_unverified" }
  if (!plan.customerMatches) return { ok: false, reason: "customer_mismatch" }
  if (plan.agreementStatus !== "APPROVED" || !plan.agreementHash) return { ok: false, reason: "agreement_unapproved" }
  if (plan.taxApproval !== "APPROVED") return { ok: false, reason: "tax_unapproved" }
  if (!guardChargeMatches(plan.guardLocations, plan.guardChargeMinor)) {
    return { ok: false, reason: "guard_charge_mismatch" }
  }
  const managedIncluded = plan.managedBusinessNumber === true
  const managedCharge = plan.managedBusinessNumberChargeMinor ?? 0
  if (!managedNumberChargeMatches(managedIncluded, managedCharge)) {
    return { ok: false, reason: "managed_number_charge_mismatch" }
  }
  if (plan.tier === "CUSTOM") {
    if (!Number.isInteger(plan.approvedCustomBaseMinor) || (plan.approvedCustomBaseMinor ?? 0) < 1) {
      return { ok: false, reason: "custom_unapproved" }
    }
    const expected = (plan.approvedCustomBaseMinor as number) + plan.guardChargeMinor + managedCharge
    if (plan.amountMinor !== expected) return { ok: false, reason: "amount_mismatch" }
    return { ok: true }
  }
  try {
    const expected = telloyaProposedMonthlyMinor(plan.tier, plan.guardLocations, managedIncluded)
    if (plan.amountMinor !== expected) return { ok: false, reason: "amount_mismatch" }
    return { ok: true }
  } catch {
    return { ok: false, reason: "guard_locations_invalid" }
  }
}

/**
 * Server-side Telloya Checkout initiation with an injected provider.
 *
 * Fake provider is always allowed for disposable tests. Stripe TEST network
 * requires `deps.telloyaStripeTestCheckoutAuthorized === true` (D10). Live is
 * refused. Operational `startTelloyaCheckout` remains `not_created`.
 */
export async function initiateTelloyaCommercialCheckout(
  input: TelloyaCheckoutInitiationInput,
): Promise<CommercialCheckoutInitiationResult & { billing: TelloyaBillingRecord }> {
  const billing = input.billing ?? {
    state: "none" as const,
    subscriptionId: null,
    processedEvents: [],
    intentKey: null,
  }
  const planGate = telloyaCheckoutPlanAmountAllowed(input.plan)
  if (!planGate.ok) {
    return { status: "refused", reason: planGate.reason, billing }
  }
  if (!commercialCheckoutPreparationOk(input.preparation)) {
    return { status: "refused", reason: "preparation_invalid", billing }
  }
  if (input.preparation.productName !== "Telloya") {
    return { status: "refused", reason: "product_not_telloya", billing }
  }
  if (input.preparation.amountMinor !== input.plan.amountMinor) {
    return { status: "refused", reason: "preparation_amount_mismatch", billing }
  }
  if (input.preparation.guardQuantity !== input.plan.guardLocations) {
    return { status: "refused", reason: "preparation_guard_mismatch", billing }
  }
  if (input.preparation.guardChargeMinor !== input.plan.guardChargeMinor) {
    return { status: "refused", reason: "preparation_guard_charge_mismatch", billing }
  }
  if (input.intent) {
    if (input.intent.mode !== "subscription" || input.intent.currency !== "GBP" || input.intent.interval !== "month") {
      return { status: "refused", reason: "intent_mismatch", billing }
    }
    if (input.intent.amountPence !== input.plan.amountMinor) {
      return { status: "refused", reason: "intent_amount_mismatch", billing }
    }
  }

  // Telloya Stripe TEST network stays closed unless the owner authorises D10.
  const deps: CommercialCheckoutInitiationDeps = {
    ...input.deps,
    telloyaStripeTestCheckoutAuthorized: input.deps.telloyaStripeTestCheckoutAuthorized === true,
  }
  if (deps.provider.mode === "stripe_live") {
    return { status: "refused", reason: "live_mode_refused", billing }
  }
  if (deps.provider.mode !== "fake" && deps.telloyaStripeTestCheckoutAuthorized !== true) {
    return { status: "refused", reason: "stripe_test_network_unauthorised", billing }
  }

  const result = await initiateCommercialCheckout(input.preparation, deps)
  if (result.status === "ready") {
    return {
      ...result,
      billing: {
        ...billing,
        state: "verifying",
        intentKey: input.intent?.idempotencyKey ?? billing.intentKey,
      },
    }
  }
  if (result.status === "confirming") {
    return {
      ...result,
      billing: { ...billing, state: "verifying" },
    }
  }
  return { ...result, billing }
}

/** Success/cancel return never marks PAID. */
export function telloyaCommercialCheckoutReturnState(): { state: "verifying"; message: string } {
  return telloyaCheckoutReturn()
}

export function telloyaCheckoutRequiresFakeOrAuthorisedTest(provider: Pick<PaymentProvider, "mode">, authorised: boolean) {
  if (provider.mode === "fake") return true
  if (provider.mode === "stripe_test" && authorised) return true
  return false
}

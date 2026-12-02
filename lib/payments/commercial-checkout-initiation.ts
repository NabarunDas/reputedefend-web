/**
 * Shared commercial subscription Checkout initiation.
 *
 * Builds a reserved monthly Stripe Checkout from durable preparation facts and
 * an injected PaymentProvider. A returned URL is not payment evidence. PAID
 * only follows verified invoice settlement on the shared ledger.
 *
 * ADMIN-TY-R9-04: Telloya TEST Checkout stays fake-provider / fail-closed until
 * independent owner authorisation. This module does not call Stripe by itself.
 */

import { COMMERCIAL_CHECKOUT_SESSION_ID, COMMERCIAL_VERIFICATION_MESSAGE } from "./commercial-settlement"
import type { CommercialMetadata, RetrievedCheckout } from "./model"
import { PaymentsDisabledError, type PaymentProvider } from "./provider"
import { trustedStripeUrl } from "./stripe-url"

const PROVIDER_REF = {
  customer: /^cus_[A-Za-z0-9]+$/,
  price: /^price_[A-Za-z0-9]+$/,
  product: /^prod_[A-Za-z0-9]+$/,
  session: COMMERCIAL_CHECKOUT_SESSION_ID,
}

const OFFER_REF = /^VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/

export type CommercialCheckoutPreparation = {
  providerOperationId: string
  priceOperationId: string
  idempotencyKey: string
  priceIdempotencyKey: string
  customerId: string
  commercialSubscriptionId: string
  acceptanceId: string
  amountMinor: number
  currency: "GBP"
  cadence: "MONTH"
  productName: "Telloya" | "Complete"
  taxBehaviour: "NOT_APPLICABLE"
  guardQuantity: number
  guardChargeMinor: number
  overageOptIn: boolean
  overageCapMinor?: number | null
  stripeCustomerId?: string | null
  stripePriceId?: string | null
  stripeProductId?: string | null
  checkoutSessionId?: string | null
  providerOperationStatus?: string
}

export type CommercialCheckoutInitiationDeps = {
  provider: PaymentProvider
  origin: string
  /** Commercial public reference carried on the Stripe return URL as a soft selector. */
  offerRef: string
  ensureStripeCustomer: (customerId: string) => Promise<string>
  recordPrice: (operationId: string, priceId: string, productId: string) => Promise<boolean>
  recordCheckout: (operationId: string, sessionId: string) => Promise<{ ok: boolean; activated: boolean }>
  /**
   * Explicit Telloya D10 Stripe TEST Checkout activation. Required for Telloya
   * when the provider mode is stripe_test. Never inferred from provider.mode.
   * Ignored for Complete (lane-governed). Must stay false unless separately
   * authorised; this phase does not enable the env flag.
   */
  telloyaStripeTestCheckoutAuthorized?: boolean
}

/** Commercial return URL. Offer and Checkout session are selectors, never payment evidence. */
export function commercialPaymentReturnUrl(
  origin: string,
  offerRef: string,
  result: "success" | "cancelled",
): string {
  if (!OFFER_REF.test(offerRef)) return `${origin}/pay/return`
  const params = new URLSearchParams({
    offer: offerRef,
    checkout: "{CHECKOUT_SESSION_ID}",
    result,
  })
  // Stripe replaces the literal {CHECKOUT_SESSION_ID} placeholder.
  return `${origin}/pay/return?${params.toString().replace("%7BCHECKOUT_SESSION_ID%7D", "{CHECKOUT_SESSION_ID}")}`
}

export type CommercialCheckoutInitiationResult =
  | { status: "ready"; checkoutUrl: string; reused: boolean }
  | { status: "confirming"; message: string }
  | { status: "refused"; reason: string }

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
}

export function commercialCheckoutPreparationOk(value: unknown): value is CommercialCheckoutPreparation {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const row = value as CommercialCheckoutPreparation
  if (!isUuid(row.providerOperationId) || !isUuid(row.priceOperationId) || !isUuid(row.idempotencyKey)) return false
  if (!isUuid(row.priceIdempotencyKey) || !isUuid(row.customerId) || !isUuid(row.commercialSubscriptionId)) return false
  if (!isUuid(row.acceptanceId)) return false
  if (row.currency !== "GBP" || row.cadence !== "MONTH") return false
  if (row.productName !== "Telloya" && row.productName !== "Complete") return false
  if (row.taxBehaviour !== "NOT_APPLICABLE") return false
  if (!Number.isInteger(row.amountMinor) || row.amountMinor < 1) return false
  if (!Number.isInteger(row.guardQuantity) || row.guardQuantity < 0) return false
  if (!Number.isInteger(row.guardChargeMinor) || row.guardChargeMinor < 0) return false
  if (typeof row.overageOptIn !== "boolean") return false
  if (row.stripeCustomerId != null && !PROVIDER_REF.customer.test(row.stripeCustomerId)) return false
  if (row.stripePriceId != null && !PROVIDER_REF.price.test(row.stripePriceId)) return false
  if (row.stripeProductId != null && !PROVIDER_REF.product.test(row.stripeProductId)) return false
  if (row.checkoutSessionId != null && !PROVIDER_REF.session.test(row.checkoutSessionId)) return false
  return true
}

export type CommercialCheckoutProviderGate = {
  productName: "Telloya" | "Complete"
  /** Telloya-only D10. Provider mode alone never authorises Telloya TEST. */
  telloyaStripeTestCheckoutAuthorized?: boolean
}

/**
 * Product-aware provider gate. Complete keeps lane-governed stripe_test and
 * stripe_live. Telloya never uses LIVE. Telloya TEST requires independent D10.
 */
export function commercialCheckoutProviderAllowed(
  provider: Pick<PaymentProvider, "mode">,
  gate: CommercialCheckoutProviderGate,
): { ok: true } | { ok: false; reason: string } {
  if (provider.mode === "fake") return { ok: true }
  if (provider.mode === "disabled" || (provider.mode !== "stripe_test" && provider.mode !== "stripe_live")) {
    return { ok: false, reason: "provider_disabled" }
  }
  if (gate.productName === "Telloya") {
    if (provider.mode === "stripe_live") return { ok: false, reason: "live_mode_refused" }
    if (gate.telloyaStripeTestCheckoutAuthorized !== true) {
      return { ok: false, reason: "stripe_test_network_unauthorised" }
    }
    return { ok: true }
  }
  // Complete: existing payment-lane already selected stripe_test or stripe_live.
  return { ok: true }
}

function sessionFactsMatch(
  session: RetrievedCheckout,
  prepared: CommercialCheckoutPreparation,
  stripeCustomer: string,
  metadata: CommercialMetadata,
) {
  const keys = ["acceptanceId", "commercialSubscriptionId", "customerId", "providerOperationId"] as const
  const recorded = Object.keys(session.metadata).sort()
  if (session.id !== prepared.checkoutSessionId || session.mode !== "subscription") return false
  if (session.customerId !== stripeCustomer) return false
  if ((session.currency || "").toLowerCase() !== "gbp") return false
  if (recorded.length !== keys.length || keys.some(key => session.metadata[key] !== metadata[key])) return false
  if (typeof session.amountMinor !== "number" || session.amountMinor !== prepared.amountMinor) return false
  return true
}

function recordedSessionOutcome(session: RetrievedCheckout) {
  if (session.status === "complete" || session.paymentStatus === "paid" || session.paymentStatus === "processing") {
    return "confirming" as const
  }
  if (session.status === "open" && (session.paymentStatus == null || session.paymentStatus === "unpaid")) {
    return "open" as const
  }
  return "closed" as const
}

/**
 * Opens or reuses the reserved commercial Checkout. Never marks the
 * subscription paid. Never activates entitlements.
 */
export async function initiateCommercialCheckout(
  prepared: CommercialCheckoutPreparation,
  deps: CommercialCheckoutInitiationDeps,
): Promise<CommercialCheckoutInitiationResult> {
  if (!commercialCheckoutPreparationOk(prepared)) {
    return { status: "refused", reason: "preparation_invalid" }
  }
  if (!OFFER_REF.test(deps.offerRef)) {
    return { status: "refused", reason: "offer_ref_invalid" }
  }
  const allowed = commercialCheckoutProviderAllowed(deps.provider, {
    productName: prepared.productName,
    telloyaStripeTestCheckoutAuthorized: deps.telloyaStripeTestCheckoutAuthorized === true,
  })
  if (!allowed.ok) return { status: "refused", reason: allowed.reason }

  if (prepared.providerOperationStatus === "SUCCEEDED") {
    return { status: "confirming", message: COMMERCIAL_VERIFICATION_MESSAGE }
  }

  const metadata: CommercialMetadata = {
    customerId: prepared.customerId,
    commercialSubscriptionId: prepared.commercialSubscriptionId,
    acceptanceId: prepared.acceptanceId,
    providerOperationId: prepared.providerOperationId,
  }
  const successUrl = commercialPaymentReturnUrl(deps.origin, deps.offerRef, "success")
  const cancelUrl = commercialPaymentReturnUrl(deps.origin, deps.offerRef, "cancelled")

  try {
    const stripeCustomer = prepared.stripeCustomerId || await deps.ensureStripeCustomer(prepared.customerId)
    if (!PROVIDER_REF.customer.test(stripeCustomer)) {
      return { status: "refused", reason: "customer_map_invalid" }
    }

    if (prepared.checkoutSessionId) {
      const found = await deps.provider.retrieveCheckout(prepared.checkoutSessionId)
      const live = deps.provider.mode === "stripe_live"
      if (!found || found.livemode !== live || !sessionFactsMatch(found, prepared, stripeCustomer, metadata)) {
        return { status: "refused", reason: "session_mismatch" }
      }
      const outcome = recordedSessionOutcome(found)
      if (outcome === "confirming") {
        return { status: "confirming", message: COMMERCIAL_VERIFICATION_MESSAGE }
      }
      if (outcome !== "open") return { status: "refused", reason: "session_closed" }
      const trusted = trustedStripeUrl(found.url, "checkout")
      if (!trusted) return { status: "refused", reason: "checkout_url_rejected" }
      return { status: "ready", checkoutUrl: trusted, reused: true }
    }

    let stripePriceId = prepared.stripePriceId
    if (!stripePriceId) {
      const price = await deps.provider.createRecurringPrice({
        idempotencyKey: prepared.priceIdempotencyKey,
        amountMinor: prepared.amountMinor,
        currency: "GBP",
        priceVersionId: prepared.acceptanceId,
        providerOperationId: prepared.priceOperationId,
        commercial: {
          productName: prepared.productName,
          customerId: prepared.customerId,
          commercialSubscriptionId: prepared.commercialSubscriptionId,
          acceptanceId: prepared.acceptanceId,
          taxBehaviour: "NOT_APPLICABLE",
        },
      })
      if (
        price.amountMinor !== prepared.amountMinor
        || !PROVIDER_REF.price.test(price.priceId)
        || !PROVIDER_REF.product.test(price.productId)
      ) {
        return { status: "refused", reason: "price_mismatch" }
      }
      const recorded = await deps.recordPrice(prepared.priceOperationId, price.priceId, price.productId)
      if (!recorded) return { status: "refused", reason: "price_record_failed" }
      stripePriceId = price.priceId
    }

    const checkout = await deps.provider.createSubscriptionCheckout({
      idempotencyKey: prepared.idempotencyKey,
      stripeCustomerId: stripeCustomer,
      stripePriceId,
      successUrl,
      cancelUrl,
      metadata,
    })
    if (checkout.amountMinor !== 0 || checkout.livemode !== (deps.provider.mode === "stripe_live")) {
      return { status: "refused", reason: "checkout_facts_mismatch" }
    }
    if (!PROVIDER_REF.session.test(checkout.id)) {
      return { status: "refused", reason: "checkout_id_invalid" }
    }
    const recorded = await deps.recordCheckout(prepared.providerOperationId, checkout.id)
    if (!recorded.ok || recorded.activated) {
      return { status: "refused", reason: recorded.activated ? "checkout_activated" : "checkout_record_failed" }
    }
    const trusted = trustedStripeUrl(checkout.url, "checkout")
    if (!trusted) return { status: "refused", reason: "checkout_url_rejected" }
    return { status: "ready", checkoutUrl: trusted, reused: false }
  } catch (error) {
    if (error instanceof PaymentsDisabledError) {
      return { status: "refused", reason: "payments_disabled" }
    }
    return { status: "refused", reason: "provider_error" }
  }
}

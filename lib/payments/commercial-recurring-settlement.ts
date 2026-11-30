/**
 * Fail-closed recurring commercial billing reconciliation.
 *
 * Separate from assessCommercialSettlement (initial invoice only). Handles
 * verified renewals, payment failures, cancel-at-period-end confirmation and
 * terminal subscription deletion. Does not grant entitlements, activate voice,
 * create Checkout, or send mail.
 */

import {
  claimsGuard,
  claimsRecovery,
  COMMERCIAL_CHECKOUT_SESSION_ID,
  type CheckoutFacts,
  type CommercialRoute,
  type InvoiceFacts,
  type PreparationFacts,
  type ReceiptFacts,
  type SettlementResult,
  type SubscriptionFacts,
} from "./commercial-settlement"

export type RecurringAction =
  | "renewal_paid"
  | "payment_failed"
  | "cancel_at_period_end"
  | "subscription_canceled"

const OCCUPYING = new Set(["ACTIVE", "PAST_DUE", "CANCEL_AT_PERIOD_END", "PAUSED"])
const TERMINAL = new Set(["CANCELED", "ENDED"])
const COMMERCIAL_METADATA_KEYS = ["customerId", "commercialSubscriptionId", "acceptanceId", "providerOperationId"] as const

const result = (
  status: SettlementResult["status"],
  route: CommercialRoute,
  reason: string,
  retryable: boolean,
  productCode?: "TELLOYA" | "COMPLETE",
): SettlementResult => ({ status, route, reason, retryable, ...(productCode ? { productCode } : {}) })

function hostileMetadata(metadata: Record<string, string> | null | undefined) {
  return claimsGuard(metadata) || claimsRecovery(metadata)
}

function sessionLivemode(id: string): boolean | null {
  if (id.startsWith("cs_live_")) return true
  if (id.startsWith("cs_test_")) return false
  return null
}

function metadataReason(key: typeof COMMERCIAL_METADATA_KEYS[number]) {
  if (key === "customerId") return "metadata_customer"
  if (key === "commercialSubscriptionId") return "metadata_subscription"
  if (key === "acceptanceId") return "metadata_acceptance"
  return "metadata_operation"
}

function expectedMetadata(preparation: PreparationFacts, key: typeof COMMERCIAL_METADATA_KEYS[number]) {
  if (key === "customerId") return preparation.customerId
  if (key === "commercialSubscriptionId") return preparation.commercialSubscriptionId
  if (key === "acceptanceId") return preparation.acceptanceId
  return preparation.checkoutOperationId
}

function commercialMetadataIssue(
  metadata: Record<string, string> | null | undefined,
  preparation: PreparationFacts,
  mode: "required" | "supplied",
): string | null {
  const value = metadata ?? {}
  if (hostileMetadata(value)) return "conflicting_metadata"
  if (Object.keys(value).some(key => !COMMERCIAL_METADATA_KEYS.includes(key as typeof COMMERCIAL_METADATA_KEYS[number]))) {
    return "conflicting_metadata"
  }
  const present = COMMERCIAL_METADATA_KEYS.filter(key => value[key])
  if (present.length === 0) return mode === "required" ? "metadata_customer" : "provider_incomplete"
  for (const key of COMMERCIAL_METADATA_KEYS) {
    if (value[key] && value[key] !== expectedMetadata(preparation, key)) return metadataReason(key)
  }
  if (present.length < COMMERCIAL_METADATA_KEYS.length) {
    const missing = COMMERCIAL_METADATA_KEYS.find(key => !value[key]) ?? "customerId"
    return mode === "required" ? metadataReason(missing) : "provider_incomplete"
  }
  return null
}

function suppliedInvoiceMetadataIssue(metadata: Record<string, string>, preparation: PreparationFacts) {
  if (hostileMetadata(metadata)) return "conflicting_metadata"
  const present = COMMERCIAL_METADATA_KEYS.filter(key => metadata[key])
  if (present.length === 0) return null
  for (const key of COMMERCIAL_METADATA_KEYS) {
    if (metadata[key] && metadata[key] !== expectedMetadata(preparation, key)) return metadataReason(key)
  }
  if (present.length < COMMERCIAL_METADATA_KEYS.length) return "provider_incomplete"
  return null
}

function identityResult(
  issue: string | null,
  route: CommercialRoute,
  productCode: "TELLOYA" | "COMPLETE",
): SettlementResult | null {
  if (!issue) return null
  if (issue === "provider_incomplete") return result("pending", route, issue, true, productCode)
  if (issue === "conflicting_metadata") return result("mismatch", "suspicious", issue, false)
  return result("mismatch", route, issue, false, productCode)
}

function sessionShapeIssue(id: string, livemode: boolean): string | null {
  if (!COMMERCIAL_CHECKOUT_SESSION_ID.test(id)) return "session"
  const implied = sessionLivemode(id)
  if (implied != null && implied !== livemode) return "livemode"
  return null
}

function periodOverlap(
  leftStart: string,
  leftEnd: string,
  evidence: PreparationFacts["evidence"],
  eventId: string,
) {
  const start = Date.parse(leftStart)
  const end = Date.parse(leftEnd)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return "invalid" as const
  for (const row of evidence) {
    if (row.eventId === eventId) return "same_event" as const
    const rowStart = Date.parse(row.periodStart)
    const rowEnd = Date.parse(row.periodEnd)
    if (Number.isFinite(rowStart) && Number.isFinite(rowEnd) && start < rowEnd && rowStart < end) return "overlap" as const
  }
  return "clear" as const
}

function occupyingState(state: string) {
  return OCCUPYING.has(state)
}

function commonArrangement(
  preparation: PreparationFacts,
  route: CommercialRoute,
  productCode: "TELLOYA" | "COMPLETE",
): SettlementResult | null {
  if (preparation.taxBehaviour !== "NOT_APPLICABLE") return result("unsupported", route, "tax", false, productCode)
  if (preparation.cadence !== "MONTH" || preparation.currency !== "GBP") {
    return result("unsupported", route, "billing_arrangement", false, productCode)
  }
  if (preparation.amountMinor <= 0) return result("mismatch", route, "amount_zero", false, productCode)
  if (!Number.isSafeInteger(preparation.guardQuantity) || preparation.guardQuantity < 0) {
    return result("mismatch", route, "guard_quantity", false, productCode)
  }
  if (TERMINAL.has(preparation.subscriptionState)) {
    return result("mismatch", route, "cancellation", false, productCode)
  }
  if (!occupyingState(preparation.subscriptionState)) {
    return result("mismatch", route, "subscription_state", false, productCode)
  }
  return null
}

function recurringSubscriptionIssue(
  subscription: SubscriptionFacts | null | undefined,
  preparation: PreparationFacts,
  invoice: InvoiceFacts | null,
  route: CommercialRoute,
  productCode: "TELLOYA" | "COMPLETE",
  options: { allowPastDue: boolean; allowCancelAtPeriodEnd: boolean; requireActive: boolean },
): SettlementResult | null {
  if (!subscription) return result("pending", route, "provider_incomplete", true, productCode)
  if (invoice?.subscriptionId && subscription.id !== invoice.subscriptionId) {
    return result("mismatch", route, "subscription", false, productCode)
  }
  if (preparation.stripeSubscriptionId && preparation.stripeSubscriptionId !== subscription.id) {
    return result("mismatch", route, "subscription", false, productCode)
  }
  if (subscription.livemode !== preparation.livemode) return result("mismatch", route, "livemode", false, productCode)
  if (subscription.customerId && subscription.customerId !== preparation.stripeCustomerId) {
    return result("mismatch", route, "subscription_customer", false, productCode)
  }
  if (!subscription.customerId) return result("pending", route, "provider_incomplete", true, productCode)
  if (subscription.priceId && subscription.priceId !== preparation.stripePriceId) {
    return result("mismatch", route, "subscription_price", false, productCode)
  }
  if (!subscription.priceId) return result("pending", route, "provider_incomplete", true, productCode)
  if (subscription.quantity != null && subscription.quantity !== 1) {
    return result("unsupported", route, "subscription_quantity", false, productCode)
  }
  if (subscription.quantity == null) return result("pending", route, "provider_incomplete", true, productCode)
  if (subscription.scheduleId) return result("mismatch", route, "subscription_change", false, productCode)
  if (subscription.status === "trialing") return result("unsupported", route, "trial", false, productCode)
  if (["incomplete_expired", "unpaid"].includes(subscription.status || "")) {
    return result("mismatch", route, "cancellation", false, productCode)
  }
  if (subscription.status === "canceled" && !options.allowCancelAtPeriodEnd) {
    return result("mismatch", route, "cancellation", false, productCode)
  }
  if (subscription.cancelAtPeriodEnd && !options.allowCancelAtPeriodEnd) {
    return result("mismatch", route, "cancellation", false, productCode)
  }
  if (subscription.status === "past_due" && !options.allowPastDue) {
    return result("mismatch", route, "payment_failed", false, productCode)
  }
  if (options.requireActive && subscription.status !== "active") {
    if (subscription.status === "past_due" && options.allowPastDue) {
      // Retry success path still requires active after payment.
    } else if (!subscription.status) {
      return result("pending", route, "provider_incomplete", true, productCode)
    } else if (subscription.status !== "past_due") {
      return result("pending", route, "subscription_pending", true, productCode)
    }
  }
  if (!subscription.status) return result("pending", route, "provider_incomplete", true, productCode)
  return identityResult(commercialMetadataIssue(subscription.metadata, preparation, "supplied"), route, productCode)
}

function assessRenewal(input: {
  enabled: boolean
  route: CommercialRoute
  eventType: string
  receipt: ReceiptFacts
  preparation: PreparationFacts
  checkout: CheckoutFacts | null
  invoice: InvoiceFacts | null
  subscription?: SubscriptionFacts | null
}): SettlementResult {
  const route = input.route
  const productCode = route === "complete" ? "COMPLETE" : "TELLOYA"
  if (!input.enabled) return result("pending", route, "verification_disabled", false, productCode)
  if (!input.receipt.received) return result("unmatched", route, "not_received", false, productCode)
  if (input.receipt.eventType !== input.eventType) return result("mismatch", route, "receipt_type", false, productCode)
  if (input.preparation.livemode !== input.receipt.livemode) return result("mismatch", route, "livemode", false, productCode)
  const arrangement = commonArrangement(input.preparation, route, productCode)
  if (arrangement) return arrangement
  if (input.eventType !== "invoice.paid") return result("unsupported", route, "event_type", false, productCode)
  const invoice = input.invoice
  const checkout = input.checkout
  if (!invoice || invoice.id !== input.receipt.objectId) return result("unmatched", route, "invoice", true, productCode)
  if (!checkout || checkout.id !== input.preparation.checkoutSessionId) return result("unmatched", route, "session", false, productCode)
  const checkoutShape = sessionShapeIssue(checkout.id, input.preparation.livemode)
  if (checkoutShape === "session") return result("unmatched", route, "session", false, productCode)
  if (checkoutShape === "livemode" || invoice.livemode !== input.preparation.livemode || checkout.livemode !== input.preparation.livemode) {
    return result("mismatch", route, "livemode", false, productCode)
  }
  if (invoice.customerId !== input.preparation.stripeCustomerId || checkout.customerId !== input.preparation.stripeCustomerId) {
    return result("mismatch", route, "customer", false, productCode)
  }
  const checkoutIdentity = identityResult(commercialMetadataIssue(checkout.metadata, input.preparation, "required"), route, productCode)
  if (checkoutIdentity) return checkoutIdentity
  const invoiceIdentity = identityResult(suppliedInvoiceMetadataIssue(invoice.metadata, input.preparation), route, productCode)
  if (invoiceIdentity) return invoiceIdentity
  if (!invoice.priceId || invoice.priceId !== input.preparation.stripePriceId) return result("mismatch", route, "price", false, productCode)
  if (!invoice.subscriptionId || !checkout.subscriptionId || invoice.subscriptionId !== checkout.subscriptionId) {
    return result("mismatch", route, "subscription", false, productCode)
  }
  const subscription = recurringSubscriptionIssue(
    input.subscription,
    input.preparation,
    invoice,
    route,
    productCode,
    {
      allowPastDue: false,
      allowCancelAtPeriodEnd: input.preparation.subscriptionState === "CANCEL_AT_PERIOD_END" || input.preparation.cancelAtPeriodEnd,
      requireActive: true,
    },
  )
  if (subscription) return subscription
  if (invoice.quantity !== 1) return result("unsupported", route, "quantity", false, productCode)
  if ((invoice.currency || "").toLowerCase() !== "gbp") return result("mismatch", route, "currency", false, productCode)
  if (invoice.trial === true || invoice.subscriptionStatus === "trialing") return result("unsupported", route, "trial", false, productCode)
  if (invoice.automaticTax === true || (invoice.taxMinor != null && invoice.taxMinor > 0)) {
    return result("unsupported", route, "tax", false, productCode)
  }
  if (invoice.discountMinor != null && invoice.discountMinor > 0) return result("unsupported", route, "discount", false, productCode)
  if (invoice.refunded === true) return result("mismatch", route, "refund", false, productCode)
  if (invoice.disputed === true) return result("mismatch", route, "dispute", false, productCode)
  if (
    invoice.trial == null
    || invoice.discountMinor == null
    || invoice.refunded == null
    || invoice.disputed == null
    || invoice.automaticTax == null
    || invoice.taxMinor == null
    || invoice.lineCount == null
    || !invoice.billingReason
  ) {
    return result("pending", route, "provider_incomplete", true, productCode)
  }
  if (invoice.billingReason !== "subscription_cycle") {
    return result("unsupported", route, "billing_arrangement", false, productCode)
  }
  if (invoice.lineCount !== 1) return result("unsupported", route, "quantity", false, productCode)
  const paid = invoice.status === "paid" && input.eventType === "invoice.paid"
  if (!paid) {
    return result("pending", route, invoice.status === "open" ? "async_pending" : "invoice_unpaid", true, productCode)
  }
  if (invoice.amountPaidMinor <= 0 || invoice.amountDueMinor <= 0) return result("mismatch", route, "amount_zero", false, productCode)
  if (invoice.amountPaidMinor !== input.preparation.amountMinor || invoice.amountDueMinor !== input.preparation.amountMinor) {
    return result("mismatch", route, "amount", false, productCode)
  }
  if (!invoice.periodStart || !invoice.periodEnd) return result("mismatch", route, "period", false, productCode)
  const overlap = periodOverlap(invoice.periodStart, invoice.periodEnd, input.preparation.evidence, input.receipt.eventId)
  if (overlap === "invalid") return result("mismatch", route, "period", false, productCode)
  if (overlap === "same_event") return result("already_processed", route, "duplicate_evidence", false, productCode)
  if (overlap === "overlap") return result("mismatch", route, "prior_settlement", false, productCode)
  if (input.subscription?.status !== "active" || invoice.subscriptionStatus !== "active") {
    return result("pending", route, "subscription_pending", true, productCode)
  }
  return result("verified", route, "renewal_paid", false, productCode)
}

function assessPaymentFailed(input: {
  enabled: boolean
  route: CommercialRoute
  eventType: string
  receipt: ReceiptFacts
  preparation: PreparationFacts
  checkout: CheckoutFacts | null
  invoice: InvoiceFacts | null
  subscription?: SubscriptionFacts | null
}): SettlementResult {
  const route = input.route
  const productCode = route === "complete" ? "COMPLETE" : "TELLOYA"
  if (!input.enabled) return result("pending", route, "verification_disabled", false, productCode)
  if (!input.receipt.received) return result("unmatched", route, "not_received", false, productCode)
  if (input.receipt.eventType !== input.eventType) return result("mismatch", route, "receipt_type", false, productCode)
  if (input.preparation.livemode !== input.receipt.livemode) return result("mismatch", route, "livemode", false, productCode)
  const arrangement = commonArrangement(input.preparation, route, productCode)
  if (arrangement) return arrangement
  if (
    input.eventType !== "invoice.payment_failed"
    && input.eventType !== "invoice.payment_action_required"
    && input.eventType !== "invoice.marked_uncollectible"
  ) {
    return result("unsupported", route, "event_type", false, productCode)
  }
  const invoice = input.invoice
  const checkout = input.checkout
  if (!invoice || invoice.id !== input.receipt.objectId) return result("unmatched", route, "invoice", true, productCode)
  if (!checkout || checkout.id !== input.preparation.checkoutSessionId) return result("unmatched", route, "session", false, productCode)
  const checkoutShape = sessionShapeIssue(checkout.id, input.preparation.livemode)
  if (checkoutShape === "session") return result("unmatched", route, "session", false, productCode)
  if (checkoutShape === "livemode" || invoice.livemode !== input.preparation.livemode || checkout.livemode !== input.preparation.livemode) {
    return result("mismatch", route, "livemode", false, productCode)
  }
  if (invoice.customerId !== input.preparation.stripeCustomerId || checkout.customerId !== input.preparation.stripeCustomerId) {
    return result("mismatch", route, "customer", false, productCode)
  }
  const checkoutIdentity = identityResult(commercialMetadataIssue(checkout.metadata, input.preparation, "required"), route, productCode)
  if (checkoutIdentity) return checkoutIdentity
  const invoiceIdentity = identityResult(suppliedInvoiceMetadataIssue(invoice.metadata, input.preparation), route, productCode)
  if (invoiceIdentity) return invoiceIdentity
  if (!invoice.priceId || invoice.priceId !== input.preparation.stripePriceId) return result("mismatch", route, "price", false, productCode)
  if (!invoice.subscriptionId || !checkout.subscriptionId || invoice.subscriptionId !== checkout.subscriptionId) {
    return result("mismatch", route, "subscription", false, productCode)
  }
  const subscription = recurringSubscriptionIssue(
    input.subscription,
    input.preparation,
    invoice,
    route,
    productCode,
    { allowPastDue: true, allowCancelAtPeriodEnd: true, requireActive: false },
  )
  if (subscription) return subscription
  if ((invoice.currency || "").toLowerCase() !== "gbp") return result("mismatch", route, "currency", false, productCode)
  if (invoice.status === "paid") return result("mismatch", route, "invoice_paid", false, productCode)
  if (invoice.refunded === true) return result("mismatch", route, "refund", false, productCode)
  if (invoice.disputed === true) return result("mismatch", route, "dispute", false, productCode)
  if (invoice.billingReason && invoice.billingReason !== "subscription_cycle" && invoice.billingReason !== "subscription_create") {
    return result("unsupported", route, "billing_arrangement", false, productCode)
  }
  // A verified failed renewal needs attention. Do not invent grace or suspension.
  return result("verified", route, "payment_failed", false, productCode)
}

function assessSubscriptionLifecycle(input: {
  enabled: boolean
  route: CommercialRoute
  eventType: string
  receipt: ReceiptFacts
  preparation: PreparationFacts
  subscription: SubscriptionFacts | null
  classificationReason?: string
}): SettlementResult {
  const route = input.route
  const productCode = route === "complete" ? "COMPLETE" : "TELLOYA"
  if (!input.enabled) return result("pending", route, "verification_disabled", false, productCode)
  if (!input.receipt.received) return result("unmatched", route, "not_received", false, productCode)
  if (input.receipt.eventType !== input.eventType) return result("mismatch", route, "receipt_type", false, productCode)
  if (input.preparation.livemode !== input.receipt.livemode) return result("mismatch", route, "livemode", false, productCode)
  const arrangement = commonArrangement(input.preparation, route, productCode)
  if (arrangement) return arrangement
  const subscription = input.subscription
  if (!subscription || subscription.id !== input.receipt.objectId) {
    return result("unmatched", route, "subscription", true, productCode)
  }
  if (subscription.livemode !== input.preparation.livemode) return result("mismatch", route, "livemode", false, productCode)
  if (subscription.customerId !== input.preparation.stripeCustomerId) {
    return result("mismatch", route, "subscription_customer", false, productCode)
  }
  if (subscription.priceId && subscription.priceId !== input.preparation.stripePriceId) {
    return result("mismatch", route, "subscription_price", false, productCode)
  }
  if (input.preparation.stripeSubscriptionId && input.preparation.stripeSubscriptionId !== subscription.id) {
    return result("mismatch", route, "subscription", false, productCode)
  }
  const identity = identityResult(commercialMetadataIssue(subscription.metadata, input.preparation, "supplied"), route, productCode)
  if (identity) return identity

  if (input.eventType === "customer.subscription.deleted") {
    if (subscription.status && subscription.status !== "canceled") {
      return result("mismatch", route, "subscription", false, productCode)
    }
    return result("verified", route, "subscription_canceled", false, productCode)
  }
  if (input.eventType === "customer.subscription.updated") {
    if (subscription.cancelAtPeriodEnd === true) {
      return result("verified", route, "cancel_at_period_end", false, productCode)
    }
    if (subscription.status === "past_due") {
      return result("verified", route, "payment_failed", false, productCode)
    }
    if (subscription.cancelAtPeriodEnd === false && input.preparation.cancelAtPeriodEnd) {
      // Provider cleared cancel-at-period-end (undo). Represented as restored occupying state.
      return result("verified", route, "cancel_undone", false, productCode)
    }
    return result("pending", route, "subscription_noop", false, productCode)
  }
  return result("unsupported", route, "event_type", false, productCode)
}

/** Classify which recurring action a verified commercial event should take. */
export function recurringActionFor(result: SettlementResult): RecurringAction | null {
  if (result.status !== "verified") return null
  if (result.reason === "renewal_paid") return "renewal_paid"
  if (result.reason === "payment_failed") return "payment_failed"
  if (result.reason === "cancel_at_period_end") return "cancel_at_period_end"
  if (result.reason === "subscription_canceled") return "subscription_canceled"
  return null
}

/**
 * Assess a signed, provider-retrieved recurring commercial event.
 * Initial subscription_create invoices must continue through assessCommercialSettlement.
 */
export function assessCommercialRecurringSettlement(input: {
  enabled: boolean
  route: CommercialRoute
  eventType: string
  receipt: ReceiptFacts
  preparation: PreparationFacts | null
  checkout: CheckoutFacts | null
  invoice: InvoiceFacts | null
  subscription?: SubscriptionFacts | null
  classificationReason?: string
}): SettlementResult {
  const route = input.route
  if (route === "suspicious") {
    const reason = input.classificationReason === "metadata_without_preparation" ? "metadata_without_preparation" : "conflicting_metadata"
    return result("mismatch", route, reason, false)
  }
  if (route !== "telloya" && route !== "complete") return result("unmatched", route, "not_commercial", false)
  const productCode = route === "complete" ? "COMPLETE" : "TELLOYA"
  if (!input.preparation) return result("unmatched", route, "preparation", false, productCode)

  if (input.eventType.startsWith("customer.subscription.")) {
    return assessSubscriptionLifecycle({
      enabled: input.enabled,
      route,
      eventType: input.eventType,
      receipt: input.receipt,
      preparation: input.preparation,
      subscription: input.subscription ?? null,
      classificationReason: input.classificationReason,
    })
  }

  if (
    input.eventType === "invoice.payment_failed"
    || input.eventType === "invoice.payment_action_required"
    || input.eventType === "invoice.marked_uncollectible"
  ) {
    return assessPaymentFailed({
      enabled: input.enabled,
      route,
      eventType: input.eventType,
      receipt: input.receipt,
      preparation: input.preparation,
      checkout: input.checkout,
      invoice: input.invoice,
      subscription: input.subscription,
    })
  }

  if (input.eventType === "invoice.paid") {
    if (input.invoice?.billingReason === "subscription_create") {
      return result("unsupported", route, "billing_arrangement", false, productCode)
    }
    return assessRenewal({
      enabled: input.enabled,
      route,
      eventType: input.eventType,
      receipt: input.receipt,
      preparation: input.preparation,
      checkout: input.checkout,
      invoice: input.invoice,
      subscription: input.subscription,
    })
  }

  return result("unsupported", route, "event_type", false, productCode)
}

export function isRecurringCommercialInvoice(input: {
  eventType: string
  billingReason?: string | null
  subscriptionState?: string | null
}): boolean {
  if (input.eventType.startsWith("customer.subscription.")) return true
  if (!input.eventType.startsWith("invoice.")) return false
  if (input.eventType === "invoice.payment_failed" || input.eventType === "invoice.payment_action_required" || input.eventType === "invoice.marked_uncollectible") {
    return occupyingState(input.subscriptionState || "")
  }
  if (input.eventType === "invoice.paid" && input.billingReason === "subscription_cycle") {
    return occupyingState(input.subscriptionState || "")
  }
  return false
}

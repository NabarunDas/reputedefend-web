import type { PaymentProvider } from "../../../../lib/payments/provider"
import {
  assessCommercialSettlement,
  claimsCommercial,
  claimsGuard,
  claimsRecovery,
  classifyStripeEvent,
  commercialPaymentVerificationEnabled,
  type CheckoutFacts,
  type InvoiceFacts,
  type PreparationFacts,
  type ReceiptFacts,
  type SettlementResult,
  type SubscriptionFacts,
} from "../../../../lib/payments/commercial-settlement"
import {
  assessCommercialRecurringSettlement,
  isRecurringCommercialInvoice,
  recurringActionFor,
  type RecurringAction,
} from "../../../../lib/payments/commercial-recurring-settlement"
import type { JobRpc } from "../jobs/model"

type Snapshot = {
  status?: string
  reason?: string
  eventId?: string
  eventType?: string
  objectId?: string | null
  livemode?: boolean
  productCode?: "TELLOYA" | "COMPLETE"
  checkoutSessionId?: string | null
  stripePriceId?: string | null
  stripeCustomerId?: string | null
  customerId?: string | null
  commercialSubscriptionId?: string | null
  acceptanceId?: string | null
  checkoutOperationId?: string | null
  amountMinor?: number
  currency?: string
  cadence?: string
  taxBehaviour?: string
  guardQuantity?: number
  subscriptionState?: string
  stripeSubscriptionId?: string | null
  cancelAtPeriodEnd?: boolean
  evidence?: PreparationFacts["evidence"]
}

const disabled = (route: SettlementResult["route"], reason: string): SettlementResult => ({
  status: "pending",
  route,
  reason,
  retryable: false,
})

function preparationFrom(snapshot: Snapshot): PreparationFacts | null {
  if (snapshot.status !== "success" || (snapshot.productCode !== "TELLOYA" && snapshot.productCode !== "COMPLETE")) return null
  if (!snapshot.checkoutSessionId || !snapshot.customerId || !snapshot.commercialSubscriptionId) return null
  if (!snapshot.acceptanceId || !snapshot.checkoutOperationId) return null
  return {
    productCode: snapshot.productCode,
    checkoutSessionId: snapshot.checkoutSessionId,
    stripePriceId: snapshot.stripePriceId ?? null,
    stripeCustomerId: snapshot.stripeCustomerId ?? null,
    customerId: snapshot.customerId,
    commercialSubscriptionId: snapshot.commercialSubscriptionId,
    acceptanceId: snapshot.acceptanceId,
    checkoutOperationId: snapshot.checkoutOperationId,
    amountMinor: snapshot.amountMinor ?? 0,
    currency: snapshot.currency || "",
    cadence: snapshot.cadence || "",
    taxBehaviour: snapshot.taxBehaviour || "",
    guardQuantity: snapshot.guardQuantity ?? 0,
    livemode: snapshot.livemode === true,
    subscriptionState: snapshot.subscriptionState || "",
    stripeSubscriptionId: snapshot.stripeSubscriptionId ?? null,
    cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd === true,
    evidence: snapshot.evidence ?? [],
  }
}

function receiptFrom(snapshot: Snapshot, eventType: string, objectId: string): ReceiptFacts {
  return {
    received: snapshot.status === "success" && snapshot.objectId === objectId && snapshot.eventType === eventType,
    eventId: snapshot.eventId || "",
    eventType: snapshot.eventType || "",
    objectId: snapshot.objectId || "",
    livemode: snapshot.livemode === true,
  }
}

export async function observeCommercialCheckout(input: {
  rpc: JobRpc
  provider: Pick<PaymentProvider, "retrieveCheckout">
  eventId: string
  eventType: string
  objectId: string
  env?: Record<string, string | undefined>
}): Promise<{ handled: boolean; result?: SettlementResult }> {
  let checkout
  try {
    checkout = await input.provider.retrieveCheckout(input.objectId)
  } catch {
    return { handled: true, result: { status: "pending", route: "unmatched", reason: "provider_timeout", retryable: true } }
  }
  if (!checkout || checkout.mode !== "subscription") return { handled: false }
  const commercialClaim = claimsCommercial(checkout.metadata)
  const guardClaim = claimsGuard(checkout.metadata)
  if (commercialClaim && guardClaim) return { handled: true, result: { status: "mismatch", route: "suspicious", reason: "conflicting_metadata", retryable: false } }
  if (!commercialPaymentVerificationEnabled(input.env)) {
    if (commercialClaim) return { handled: true, result: disabled("unmatched", "verification_disabled") }
    return { handled: false }
  }
  const receipt = await input.rpc.rpc<Snapshot>("commercial_payment_receipt_v1", { p_event_id: input.eventId })
  const snapshot = await input.rpc.rpc<Snapshot>("commercial_payment_preparation_for_session_v1", { p_session_id: checkout.id })
  const preparation = preparationFrom(snapshot)
  const checkoutFacts: CheckoutFacts = {
    id: checkout.id,
    mode: checkout.mode,
    status: checkout.status,
    paymentStatus: checkout.paymentStatus,
    customerId: checkout.customerId,
    livemode: checkout.livemode,
    metadata: checkout.metadata,
    subscriptionId: checkout.subscriptionId ?? null,
  }
  const classified = classifyStripeEvent({
    eventType: input.eventType,
    checkout: checkoutFacts,
    invoice: null,
    preparation,
    guardLinked: false,
    recoveryLinked: false,
  })
  if (classified.route !== "telloya" && classified.route !== "complete" && classified.route !== "suspicious") {
    return { handled: false }
  }
  return {
    handled: true,
    result: assessCommercialSettlement({
      enabled: true,
      route: classified.route,
      eventType: input.eventType,
      receipt: receiptFrom(receipt, input.eventType, input.objectId),
      preparation,
      checkout: checkoutFacts,
      invoice: null,
      classificationReason: classified.reason,
    }),
  }
}

type CommercialInvoiceReader = {
  rpc: JobRpc
  provider: Pick<PaymentProvider, "retrieveRecurringInvoice" | "retrieveCheckout" | "retrieveSubscription">
  eventId: string
  eventType: string
  objectId: string
}

type RetrievedInvoice = Awaited<ReturnType<PaymentProvider["retrieveRecurringInvoice"]>>
type RetrievedCheckout = Awaited<ReturnType<PaymentProvider["retrieveCheckout"]>>
type RetrievedSubscription = Awaited<ReturnType<PaymentProvider["retrieveSubscription"]>>

type CommercialInvoiceRead =
  | { ok: false; result: SettlementResult }
  | {
    ok: true
    result: SettlementResult
    invoice: NonNullable<RetrievedInvoice>
    checkout: NonNullable<RetrievedCheckout>
    subscription: NonNullable<RetrievedSubscription>
    preparation: PreparationFacts
  }

function metadataConflicts(metadata: Record<string, string> | null | undefined) {
  return claimsGuard(metadata) || claimsRecovery(metadata)
}

/** One provider read plus the signed receipt and durable preparation. The result is not a settlement grant. */
async function readCommercialInvoice(input: CommercialInvoiceReader): Promise<CommercialInvoiceRead> {
  let invoice: RetrievedInvoice
  try {
    invoice = await input.provider.retrieveRecurringInvoice(input.objectId)
  } catch {
    return { ok: false, result: { ...disabled("unmatched", "provider_timeout"), retryable: true } }
  }
  if (!invoice) {
    return { ok: false, result: { status: "pending", route: "unmatched", reason: "provider_timeout", retryable: true } }
  }
  const receipt = await input.rpc.rpc<Snapshot>("commercial_payment_receipt_v1", { p_event_id: input.eventId })
  const snapshot = invoice.priceId && invoice.customerId
    ? await input.rpc.rpc<Snapshot>("commercial_payment_preparation_for_price_v1", {
      p_price_id: invoice.priceId,
      p_stripe_customer_id: invoice.customerId,
    })
    : { status: "unmatched" }
  const preparation = preparationFrom(snapshot)
  let checkout: RetrievedCheckout = null
  if (preparation?.checkoutSessionId) {
    try {
      checkout = await input.provider.retrieveCheckout(preparation.checkoutSessionId)
    } catch {
      return { ok: false, result: { ...disabled(preparation.productCode === "COMPLETE" ? "complete" : "telloya", "provider_timeout"), retryable: true } }
    }
  }
  let subscription: RetrievedSubscription = null
  let subscriptionFacts: SubscriptionFacts | null = null
  if (invoice.subscriptionId) {
    try {
      subscription = await input.provider.retrieveSubscription(invoice.subscriptionId)
      if (subscription) {
        subscriptionFacts = {
          id: subscription.id,
          customerId: subscription.customerId,
          priceId: subscription.priceId,
          quantity: subscription.quantity,
          livemode: subscription.livemode,
          status: subscription.status,
          currentPeriodStart: subscription.currentPeriodStart,
          currentPeriodEnd: subscription.currentPeriodEnd,
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd === true,
          scheduleId: subscription.scheduleId,
          metadata: subscription.metadata ?? {},
        }
      }
    } catch {
      return { ok: false, result: { ...disabled(preparation?.productCode === "COMPLETE" ? "complete" : "telloya", "provider_timeout"), retryable: true } }
    }
  }
  const invoiceFacts: InvoiceFacts = {
    id: invoice.id,
    status: invoice.status,
    customerId: invoice.customerId,
    amountDueMinor: invoice.amountDueMinor,
    amountPaidMinor: invoice.amountPaidMinor,
    currency: invoice.currency,
    livemode: invoice.livemode,
    metadata: invoice.metadata,
    subscriptionId: invoice.subscriptionId ?? null,
    priceId: invoice.priceId ?? null,
    quantity: invoice.quantity ?? null,
    periodStart: invoice.periodStart ?? null,
    periodEnd: invoice.periodEnd ?? null,
    discountMinor: invoice.discountMinor ?? null,
    taxMinor: invoice.taxMinor ?? null,
    automaticTax: invoice.automaticTax ?? null,
    trial: subscriptionFacts?.status === "trialing" ? true : invoice.trial ?? null,
    refunded: invoice.refunded ?? null,
    disputed: invoice.disputed ?? null,
    lineCount: invoice.lineCount ?? null,
    billingReason: invoice.billingReason ?? null,
    subscriptionStatus: subscriptionFacts?.status ?? null,
    cancelAtPeriodEnd: subscriptionFacts?.cancelAtPeriodEnd === true,
  }
  const checkoutFacts: CheckoutFacts | null = checkout ? {
    id: checkout.id,
    mode: checkout.mode,
    status: checkout.status,
    paymentStatus: checkout.paymentStatus,
    customerId: checkout.customerId,
    livemode: checkout.livemode,
    metadata: checkout.metadata,
    subscriptionId: checkout.subscriptionId ?? null,
  } : null
  const classified = classifyStripeEvent({
    eventType: input.eventType,
    checkout: checkoutFacts,
    invoice: invoiceFacts,
    preparation,
    guardLinked: (claimsGuard(invoice.metadata) || claimsGuard(subscriptionFacts?.metadata)) && !preparation,
    recoveryLinked: false,
  })
  const useRecurring = isRecurringCommercialInvoice({
    eventType: input.eventType,
    billingReason: invoiceFacts.billingReason,
    subscriptionState: preparation?.subscriptionState,
  })
  const result = classified.route === "guard" || classified.route === "recovery"
    ? { status: "pending" as const, route: classified.route, reason: classified.reason, retryable: false }
    : useRecurring
      ? assessCommercialRecurringSettlement({
        enabled: true,
        route: classified.route,
        eventType: input.eventType,
        receipt: receiptFrom(receipt, input.eventType, input.objectId),
        preparation,
        checkout: checkoutFacts,
        invoice: invoiceFacts,
        subscription: subscriptionFacts,
        classificationReason: classified.reason,
      })
      : assessCommercialSettlement({
        enabled: true,
        route: classified.route,
        eventType: input.eventType,
        receipt: receiptFrom(receipt, input.eventType, input.objectId),
        preparation,
        checkout: checkoutFacts,
        invoice: invoiceFacts,
        subscription: subscriptionFacts,
        classificationReason: classified.reason,
      })
  if (result.status !== "verified" || !checkout || !subscription || !preparation || !invoice.priceId || !invoice.customerId) {
    return { ok: false, result }
  }
  return { ok: true, result, invoice, checkout, subscription, preparation }
}

export async function observeCommercialInvoice(input: CommercialInvoiceReader): Promise<SettlementResult> {
  const read = await readCommercialInvoice(input)
  return read.result
}

export type CommercialSettlementFacts =
  | {
    ok: true
    priceId: string
    stripeCustomerId: string
    facts: Record<string, string | number | boolean | null>
  }
  | { ok: false; reason: string; retryable: boolean }

function textOrNull(value: string | null | undefined) {
  return value ?? null
}

export type CommercialSettlementFactsBundle = CommercialSettlementFacts & {
  action?: RecurringAction | null
}

function buildInvoiceFactsPayload(input: {
  eventId: string
  invoice: NonNullable<RetrievedInvoice>
  checkout: NonNullable<RetrievedCheckout>
  subscription: NonNullable<RetrievedSubscription>
  preparation: PreparationFacts
}): Record<string, string | number | boolean | null> {
  const checkoutMetadata = input.checkout.metadata ?? {}
  const invoiceMetadata = input.invoice.metadata ?? {}
  const subscriptionMetadata = input.subscription.metadata ?? {}
  const facts: Record<string, string | number | boolean | null> = {
    eventId: input.eventId,
    invoiceId: input.invoice.id,
    checkoutSessionId: input.checkout.id,
    stripeCustomerId: input.invoice.customerId,
    stripeSubscriptionId: input.invoice.subscriptionId ?? null,
    checkoutSubscriptionId: input.checkout.subscriptionId ?? null,
    stripePriceId: input.invoice.priceId ?? null,
    currency: input.invoice.currency,
    invoiceStatus: input.invoice.status,
    amountDueMinor: input.invoice.amountDueMinor,
    amountPaidMinor: input.invoice.amountPaidMinor,
    quantity: input.invoice.quantity ?? null,
    lineCount: input.invoice.lineCount ?? null,
    discountMinor: input.invoice.discountMinor ?? null,
    taxMinor: input.invoice.taxMinor ?? null,
    periodStart: input.invoice.periodStart ?? null,
    periodEnd: input.invoice.periodEnd ?? null,
    billingReason: input.invoice.billingReason ?? null,
    livemode: input.invoice.livemode,
    automaticTax: input.invoice.automaticTax ?? null,
    trial: input.subscription.status === "trialing" ? true : input.invoice.trial ?? null,
    refunded: input.invoice.refunded ?? null,
    disputed: input.invoice.disputed ?? null,
    subscriptionStatus: input.subscription.status,
    cancelAtPeriodEnd: input.subscription.cancelAtPeriodEnd === true,
    schedulePresent: Boolean(input.subscription.scheduleId),
    subscriptionLivemode: input.subscription.livemode,
    subscriptionCustomerId: input.subscription.customerId,
    subscriptionPriceId: input.subscription.priceId,
    subscriptionQuantity: input.subscription.quantity,
    subscriptionPeriodStart: input.subscription.currentPeriodStart,
    subscriptionPeriodEnd: input.subscription.currentPeriodEnd,
    checkoutMode: input.checkout.mode,
    checkoutStatus: input.checkout.status,
    checkoutPaymentStatus: input.checkout.paymentStatus,
    checkoutLivemode: input.checkout.livemode,
    checkoutCustomerId: input.checkout.customerId,
    conflictingMetadata: metadataConflicts(checkoutMetadata) || metadataConflicts(invoiceMetadata) || metadataConflicts(subscriptionMetadata),
    commercialCustomerId: input.preparation.customerId,
    commercialSubscriptionId: input.preparation.commercialSubscriptionId,
    acceptanceId: input.preparation.acceptanceId,
    checkoutOperationId: input.preparation.checkoutOperationId,
    checkoutMetadataCustomerId: textOrNull(checkoutMetadata.customerId),
    checkoutMetadataSubscriptionId: textOrNull(checkoutMetadata.commercialSubscriptionId),
    checkoutMetadataAcceptanceId: textOrNull(checkoutMetadata.acceptanceId),
    checkoutMetadataOperationId: textOrNull(checkoutMetadata.providerOperationId),
    subscriptionMetadataCustomerId: textOrNull(subscriptionMetadata.customerId),
    subscriptionMetadataSubscriptionId: textOrNull(subscriptionMetadata.commercialSubscriptionId),
    subscriptionMetadataAcceptanceId: textOrNull(subscriptionMetadata.acceptanceId),
    subscriptionMetadataOperationId: textOrNull(subscriptionMetadata.providerOperationId),
  }
  if (
    invoiceMetadata.customerId
    || invoiceMetadata.commercialSubscriptionId
    || invoiceMetadata.acceptanceId
    || invoiceMetadata.providerOperationId
  ) {
    facts.invoiceMetadataCustomerId = textOrNull(invoiceMetadata.customerId)
    facts.invoiceMetadataSubscriptionId = textOrNull(invoiceMetadata.commercialSubscriptionId)
    facts.invoiceMetadataAcceptanceId = textOrNull(invoiceMetadata.acceptanceId)
    facts.invoiceMetadataOperationId = textOrNull(invoiceMetadata.providerOperationId)
  }
  return facts
}

/** Fresh provider evidence for the settlement command. A verified status here is not sent to the database. */
export async function retrieveCommercialSettlementFacts(input: {
  rpc: JobRpc
  provider: Pick<PaymentProvider, "retrieveRecurringInvoice" | "retrieveCheckout" | "retrieveSubscription">
  eventId: string
  invoiceId: string
  eventType?: string
}): Promise<CommercialSettlementFactsBundle> {
  const eventType = input.eventType ?? "invoice.paid"
  const read = await readCommercialInvoice({
    rpc: input.rpc,
    provider: input.provider,
    eventId: input.eventId,
    eventType,
    objectId: input.invoiceId,
  })
  if (!read.ok || read.result.status !== "verified") {
    const result = read.result
    const providerGap = result.reason === "provider_timeout" || result.reason === "provider_incomplete"
    return { ok: false, reason: result.reason, retryable: providerGap ? true : result.retryable }
  }
  const { invoice, checkout, subscription, preparation } = read
  if (
    checkout.mode !== "subscription"
    || checkout.status !== "complete"
    || checkout.livemode !== false
    || checkout.id !== preparation.checkoutSessionId
  ) {
    return { ok: false, reason: "session", retryable: false }
  }
  const action = recurringActionFor(read.result)
  // Initial settlement and renewals require a paid Checkout; failure recording does not.
  if (action !== "payment_failed" && checkout.paymentStatus !== "paid") {
    return { ok: false, reason: "session", retryable: false }
  }
  if (!invoice.priceId || !invoice.customerId) return { ok: false, reason: "provider_incomplete", retryable: true }
  return {
    ok: true,
    priceId: invoice.priceId,
    stripeCustomerId: invoice.customerId,
    action: action ?? null,
    facts: buildInvoiceFactsPayload({
      eventId: input.eventId,
      invoice,
      checkout,
      subscription,
      preparation,
    }),
  }
}

/** Provider facts for a commercial subscription lifecycle event. */
export async function retrieveCommercialLifecycleFacts(input: {
  rpc: JobRpc
  provider: Pick<PaymentProvider, "retrieveSubscription">
  eventId: string
  eventType: string
  subscriptionId: string
}): Promise<CommercialSettlementFactsBundle> {
  let subscription: RetrievedSubscription
  try {
    subscription = await input.provider.retrieveSubscription(input.subscriptionId)
  } catch {
    return { ok: false, reason: "provider_timeout", retryable: true }
  }
  if (!subscription) return { ok: false, reason: "provider_timeout", retryable: true }
  const receipt = await input.rpc.rpc<Snapshot>("commercial_payment_receipt_v1", { p_event_id: input.eventId })
  const snapshot = subscription.priceId && subscription.customerId
    ? await input.rpc.rpc<Snapshot>("commercial_payment_preparation_for_price_v1", {
      p_price_id: subscription.priceId,
      p_stripe_customer_id: subscription.customerId,
    })
    : { status: "unmatched" }
  const preparation = preparationFrom(snapshot)
  const subscriptionFacts: SubscriptionFacts = {
    id: subscription.id,
    customerId: subscription.customerId,
    priceId: subscription.priceId,
    quantity: subscription.quantity,
    livemode: subscription.livemode,
    status: subscription.status,
    currentPeriodStart: subscription.currentPeriodStart,
    currentPeriodEnd: subscription.currentPeriodEnd,
    cancelAtPeriodEnd: subscription.cancelAtPeriodEnd === true,
    scheduleId: subscription.scheduleId,
    metadata: subscription.metadata ?? {},
  }
  const classified = classifyStripeEvent({
    eventType: input.eventType,
    checkout: null,
    invoice: null,
    preparation,
    subscription: subscriptionFacts,
    guardLinked: claimsGuard(subscriptionFacts.metadata) && !preparation,
    recoveryLinked: false,
  })
  if (classified.route === "guard" || classified.route === "recovery") {
    return { ok: false, reason: classified.reason, retryable: false }
  }
  const assessed = assessCommercialRecurringSettlement({
    enabled: true,
    route: classified.route,
    eventType: input.eventType,
    receipt: receiptFrom(receipt, input.eventType, input.subscriptionId),
    preparation,
    checkout: null,
    invoice: null,
    subscription: subscriptionFacts,
    classificationReason: classified.reason,
  })
  if (assessed.status !== "verified" || !preparation || !subscription.priceId || !subscription.customerId) {
    const providerGap = assessed.reason === "provider_timeout" || assessed.reason === "provider_incomplete"
    return { ok: false, reason: assessed.reason, retryable: providerGap ? true : assessed.retryable }
  }
  const subscriptionMetadata = subscription.metadata ?? {}
  return {
    ok: true,
    priceId: subscription.priceId,
    stripeCustomerId: subscription.customerId,
    action: recurringActionFor(assessed),
    facts: {
      eventId: input.eventId,
      eventType: input.eventType,
      stripeSubscriptionId: subscription.id,
      stripeCustomerId: subscription.customerId,
      stripePriceId: subscription.priceId,
      subscriptionStatus: subscription.status,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd === true,
      periodStart: subscription.currentPeriodStart,
      periodEnd: subscription.currentPeriodEnd,
      livemode: subscription.livemode,
      conflictingMetadata: metadataConflicts(subscriptionMetadata),
      commercialCustomerId: preparation.customerId,
      commercialSubscriptionId: preparation.commercialSubscriptionId,
      acceptanceId: preparation.acceptanceId,
      checkoutOperationId: preparation.checkoutOperationId,
      subscriptionMetadataCustomerId: textOrNull(subscriptionMetadata.customerId),
      subscriptionMetadataSubscriptionId: textOrNull(subscriptionMetadata.commercialSubscriptionId),
      subscriptionMetadataAcceptanceId: textOrNull(subscriptionMetadata.acceptanceId),
      subscriptionMetadataOperationId: textOrNull(subscriptionMetadata.providerOperationId),
    },
  }
}

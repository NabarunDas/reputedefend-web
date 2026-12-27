/**
 * The case Commercial and money workspace, as a reading of facts already loaded.
 *
 * Quote rank, acceptance expiry and payment flags come from `summariseCommercial`
 * and `summarisePayment`. The next action is the one `resolveCaseFlow` already
 * chose. Journey controls (create quote, offer, acceptance, upfront payment,
 * Managed setup) are enabled only when that action says so. This module
 * arranges those answers for the page. It does not decide a second meaning of
 * ready, paid, accepted or set up, and it does not read the database.
 *
 * Quote and order detail are the exact records for the identifiers the case
 * projection already named. This module does not search a global queue for a
 * substitute.
 */

import { ukDate } from "../admin/activity"
import {
  commercialQuotesTied,
  summariseCommercial,
  summarisePayment,
  type CommercialView,
  type PaymentView,
} from "../case-flow/resolve"
import { isInternalPath } from "../case-flow/destinations"
import type { CaseFlowFacts, CaseFlowOrderFact, CaseNextAction } from "../case-flow/model"
import {
  formatGbp,
  paymentModelLabel,
  serviceLabel,
  taxLabel,
  type PriceVersion,
  type QuoteListItem,
  type ServiceOrder,
} from "../commerce/model"
import type { MoneyOrder } from "../payments/model"
import { isQualifyingSuccessFeeOutcome } from "../payments/success-fee"
import { isUuid } from "../records/model"
import { actionPanelTarget } from "../../app/cases/presentation"

export type JourneyTone = "complete" | "current" | "attention" | "not_started" | "not_applicable" | "unknown"

export type JourneyStage = {
  id: "quote" | "acceptance" | "order" | "payment"
  label: string
  tone: JourneyTone
  toneLabel: string
  symbol: string
  detail: string
}

const toneLabels: Record<JourneyTone, string> = {
  complete: "Complete",
  current: "In progress",
  attention: "Needs attention",
  not_started: "Not started",
  not_applicable: "Not applicable",
  unknown: "Unknown — source data is incomplete",
}

const toneSymbols: Record<JourneyTone, string> = {
  complete: "✓",
  current: "●",
  attention: "!",
  not_started: "○",
  not_applicable: "—",
  unknown: "?",
}

export type QuoteKind =
  | "none"
  | "draft_unconfigured"
  | "draft_ready"
  | "offered_awaiting"
  | "offered_expired"
  | "offered_no_action"
  | "accepted"
  | "declined"
  | "superseded"
  | "cancelled"
  | "expired"
  | "unknown"
  | "ambiguous"

export type GuidedPaymentKind =
  | "not_started"
  | "due"
  | "action_issued"
  | "action_expired"
  | "collecting"
  | "authentication"
  | "failed"
  | "paid"
  | "void"
  | "unknown"
  | "contradictory"

export type CommercialCaseAction =
  | { kind: "here"; label: string; description: string }
  | { kind: "elsewhere"; label: string; description: string; href: string | null; destinationLabel: string | null }
  | { kind: "none" }

export type CommercialPriceChoice = {
  id: string
  serviceCode: string
  serviceName: string
  amountLabel: string
  paymentLabel: string
}

export type CommercialCommands = {
  createQuote: boolean
  setTax: boolean
  offer: boolean
  cancel: boolean
  newVersion: boolean
  issueAcceptance: boolean
  revokeAcceptance: boolean
  supersede: boolean
  issueUpfront: boolean
  issueRecovery: boolean
  issueManagedSetup: boolean
  approveSuccessFee: boolean
}

export type ManagedSetupRow = {
  label: string
  state: string
  detail: string
}

export type CommercialWorkspaceModel = {
  notices: string[]
  failClosed: boolean
  caseAction: CommercialCaseAction
  journey: JourneyStage[]
  summary: Array<{ label: string; value: string }>
  quoteHeadline: string
  orderHeadline: string
  orderDetail: string
  paymentHeadline: string
  paymentSectionTitle: string
  paymentDetail: string
  guided: { kind: GuidedPaymentKind; label: string; detail: string } | null
  managed: { rows: ManagedSetupRow[]; collectedNow: string | null; approval: string | null } | null
  guardNote: string | null
  /**
   * Shown before a Managed quote is drafted here. The case form does not
   * record a Guard qualification or apply a discount.
   */
  guardDiscount: { message: string; href: string; hrefLabel: string } | null
  commands: CommercialCommands
  priceChoices: CommercialPriceChoice[]
  priceGap: { message: string; href: string; hrefLabel: string } | null
  quoteContext: {
    quoteId: string
    version: number
    quoteVersionId: string
    actionId: string | null
    validUntil: string
    publicRef: string
    acceptedAt: string | null
    taxBehaviour: string
    status: string
  } | null
  orderContext: {
    orderId: string
    version: number
    obligationId: string | null
    evidence: Array<{ id: string; filename: string; versionNumber: number }>
  } | null
  technical: Array<{ label: string; value: string }>
}

const quoteHeadlines: Record<QuoteKind, string> = {
  none: "No quote",
  draft_unconfigured: "Draft quote — tax treatment is not confirmed",
  draft_ready: "Draft quote — ready to offer",
  offered_awaiting: "Offered — waiting for the customer",
  offered_expired: "Offered — the acceptance link has expired",
  offered_no_action: "Offered — the customer has no usable acceptance link",
  accepted: "Quote accepted",
  declined: "Quote declined",
  superseded: "Quote superseded",
  cancelled: "Quote cancelled",
  expired: "Quote expired",
  unknown: "Commercial records are incomplete",
  ambiguous: "More than one quote could be the current one",
}

const guidedLabels: Record<GuidedPaymentKind, string> = {
  not_started: "Payment not started",
  due: "Payment due",
  action_issued: "Waiting for the customer to pay",
  action_expired: "The payment link has expired",
  collecting: "Collection processing",
  authentication: "Customer needs to complete bank authentication",
  failed: "Payment failed",
  paid: "Paid",
  void: "Payment void",
  unknown: "Payment records are incomplete",
  contradictory: "The obligation is marked paid, but no receipt is recorded",
}

function stage(id: JourneyStage["id"], label: string, tone: JourneyTone, detail: string): JourneyStage {
  return { id, label, tone, toneLabel: toneLabels[tone], symbol: toneSymbols[tone], detail }
}

/** The service a case quote is allowed to sell. The command checks this again. */
export function quoteServiceForCase(track: string, caseType: string): string | null {
  if (track === "GUIDED" && caseType === "PROFILE_RECOVERY") return "GUIDED_RELAUNCH"
  if (track === "MANAGED" && caseType === "PROFILE_RECOVERY") return "MANAGED_RELAUNCH"
  if (track === "GUIDED" && caseType === "REVIEW_PROTECTION") return "GUIDED_REVIEW"
  if (track === "MANAGED" && caseType === "REVIEW_PROTECTION") return "MANAGED_REVIEW"
  return null
}

/**
 * The single approved price already in effect, or nothing.
 * More than one match is not a choice: `price_version_current_v1` refuses
 * that case, and this filter does not pick a winner for it.
 */
export function currentApprovedPrice(prices: PriceVersion[], serviceCode: string, now: string): PriceVersion | "ambiguous" | null {
  const nowMs = Date.parse(now)
  if (!Number.isFinite(nowMs)) return null
  const inForce = prices.filter(price => {
    if (price.serviceCode !== serviceCode || price.status !== "APPROVED") return false
    const from = Date.parse(price.effectiveFrom)
    if (!Number.isFinite(from) || from > nowMs) return false
    if (price.effectiveTo) {
      const to = Date.parse(price.effectiveTo)
      if (!Number.isFinite(to) || to <= nowMs) return false
    }
    return true
  })
  if (inForce.length === 0) return null
  if (inForce.length !== 1) return "ambiguous"
  return inForce[0]
}

function quoteKindOf(view: CommercialView): QuoteKind {
  if (view.truncated && !view.quote) return "unknown"
  if (!view.quote || view.state === "NONE") return "none"
  if (view.state === "UNKNOWN") return "unknown"
  if (view.state === "DRAFT_UNCONFIGURED") return "draft_unconfigured"
  if (view.state === "DRAFT_READY") return "draft_ready"
  if (view.state === "OFFERED_AWAITING") return "offered_awaiting"
  if (view.state === "OFFERED_NO_LINK") return view.acceptanceExpired ? "offered_expired" : "offered_no_action"
  if (view.state === "ACCEPTED") return "accepted"
  if (view.state === "DECLINED") return "declined"
  if (view.state === "EXPIRED") {
    if (view.quote.status === "SUPERSEDED") return "superseded"
    if (view.quote.status === "CANCELLED") return "cancelled"
    if (view.quote.status === "EXPIRED") return "expired"
    return "unknown"
  }
  return "unknown"
}

function expectedModel(serviceCode: string | null | undefined): string | null {
  if (serviceCode === "GUIDED_RELAUNCH" || serviceCode === "GUIDED_REVIEW") return "UPFRONT"
  if (serviceCode === "MANAGED_RELAUNCH" || serviceCode === "MANAGED_REVIEW") return "SUCCESS_FEE"
  if (serviceCode === "RELAUNCH_GUARD") return "RECURRING_MONTHLY"
  return null
}

function presentCaseAction(action: CaseNextAction | null, caseId: string): CommercialCaseAction {
  if (!action) return { kind: "none" }
  if (action.destination?.kind === "CASE_COMMERCIAL") {
    return { kind: "here", label: action.label, description: action.description }
  }
  if (action.id === "VERIFY_MANAGER_ACCESS") {
    const target = actionPanelTarget(action, caseId)
    return {
      kind: "elsewhere",
      label: action.label,
      description: action.description,
      href: target?.href ?? null,
      destinationLabel: target?.label ?? null,
    }
  }
  const href = action.destination && isInternalPath(action.destination.href) ? action.destination.href : null
  return {
    kind: "elsewhere",
    label: action.label,
    description: action.description,
    href,
    destinationLabel: href ? action.destination?.label ?? null : null,
  }
}

function guidedKind(payment: PaymentView, facts: CaseFlowFacts, now: string): GuidedPaymentKind {
  if (payment.truncated && !payment.upfrontOrder) return "unknown"
  if (!payment.upfrontOrder) return "not_started"
  if (payment.upfrontPaid && !payment.upfrontOrder.receiptRecorded) return "contradictory"
  if (payment.upfrontPaid) return "paid"
  if (payment.upfrontState === "VOID") return "void"
  if (payment.upfrontAuthenticationRequired) return "authentication"
  if (payment.upfrontFailed) return "failed"
  if (payment.upfrontCollecting) return "collecting"
  if (expiredCustomerAction(facts, ["GUIDED_PAYMENT", "PAYMENT_RECOVERY"], now)) return "action_expired"
  if (activeCustomerAction(facts, ["GUIDED_PAYMENT", "PAYMENT_RECOVERY"], now)) return "action_issued"
  if (payment.upfrontState === "DUE") return "due"
  if (!payment.upfrontState) return "not_started"
  return "unknown"
}

/** Wording only. CaseFlow decides whether the link is still the next action. */
function activeCustomerAction(facts: CaseFlowFacts, kinds: string[], now: string) {
  return facts.customerActions.find(item => kinds.includes(item.kind) && item.status === "OPEN" && item.expiresAt > now) ?? null
}

function expiredCustomerAction(facts: CaseFlowFacts, kinds: string[], now: string) {
  return facts.customerActions.find(item => kinds.includes(item.kind) && item.status === "OPEN" && item.expiresAt <= now) ?? null
}

function moneyMode(serviceCode: string | null, paymentModel: string | null, track: string): "guided" | "managed" | "guard" | "none" {
  const model = paymentModel ?? expectedModel(serviceCode)
  if (model === "RECURRING_MONTHLY" || serviceCode === "RELAUNCH_GUARD") return "guard"
  if (model === "SUCCESS_FEE" || (model === null && track === "MANAGED")) return "managed"
  if (model === "UPFRONT" || (model === null && track === "GUIDED")) return "guided"
  return "none"
}

export function buildCommercialWorkspaceModel(input: {
  facts: CaseFlowFacts
  primaryAction: CaseNextAction | null
  now: string
  /** Exact `loadQuote` result for the quote id CaseFlow already named. */
  quote: QuoteListItem | null
  /** The named quote id did not come back from that exact read. */
  quoteDetailMissing?: boolean
  /** Exact `loadOrder` result for the order id the accepted quote already named. */
  order: ServiceOrder | null
  /** That order id did not come back, or the row that came back is a different order. */
  orderDetailMissing?: boolean
  /** Payment rows already restricted to the authoritative order id. */
  money: MoneyOrder[]
  prices: PriceVersion[]
  /** Database answer for the two-observation, 48-hour success check. Omitted means not ready. */
  verificationReady?: boolean
}): CommercialWorkspaceModel {
  const { facts, now } = input
  const commercial = summariseCommercial(facts, now)
  const payment = summarisePayment(facts)
  const tied = commercialQuotesTied(facts)
  const kind: QuoteKind = tied ? "ambiguous" : quoteKindOf(commercial)
  const notices: string[] = []
  const caseId = facts.caseId
  const quoteId = commercial.quote?.id ?? null
  const detail = input.quote && input.quote.id === quoteId ? input.quote : null
  const namedQuoteMissing = !!quoteId && (input.quoteDetailMissing || !detail)

  if (commercial.truncated) {
    notices.push("The commercial projection for this case is incomplete, so this is not proof of the full commercial position.")
  }
  if (payment.truncated) {
    notices.push("The payment projection for this case is incomplete, so this is not proof of the full payment position.")
  }
  if (tied) {
    notices.push("Commercial records disagree: more than one quote shares the same relevance, so none is treated as the current quote.")
  }
  if (namedQuoteMissing) {
    notices.push("Commercial records disagree: the quote named for this case could not be loaded.")
  }
  if (detail && commercial.quote && detail.status !== commercial.quote.status) {
    notices.push("Commercial records disagree: the quote detail and the case projection do not show the same quote status.")
  }

  const quoteOrderId = commercial.quote?.orderId ?? null
  if (detail?.orderId && quoteOrderId && detail.orderId !== quoteOrderId) {
    notices.push("Commercial records disagree: the quote detail names a different service order from the case projection.")
  }
  if (detail?.orderId && !quoteOrderId) {
    notices.push("Commercial records disagree: the quote detail names a service order the case projection does not.")
  }

  const loadedOrder = input.order
  const orderIdMismatch = !!loadedOrder && !!quoteOrderId && loadedOrder.id !== quoteOrderId
  const serviceOrder = loadedOrder && !orderIdMismatch && (!quoteOrderId || loadedOrder.id === quoteOrderId) ? loadedOrder : null
  if (orderIdMismatch || (!!quoteOrderId && !!input.orderDetailMissing && !serviceOrder)) {
    notices.push("Commercial records disagree: the loaded service order is not the order this case names.")
  }
  if (serviceOrder?.quoteId && quoteId && serviceOrder.quoteId !== quoteId) {
    notices.push("Commercial records disagree: the loaded service order does not belong to the quote this case names.")
  }

  const strayMoney = input.money.some(row => row.orderId !== quoteOrderId)
  if (quoteOrderId && strayMoney) {
    notices.push("Commercial records disagree: a payment record does not belong to the accepted service order.")
  }
  const moneyMatches = quoteOrderId ? input.money.filter(row => row.orderId === quoteOrderId) : []
  if (moneyMatches.length > 1) {
    notices.push("Commercial records disagree: more than one payment record matches this service order.")
  }
  const moneyOrder = moneyMatches.length === 1 ? moneyMatches[0] : null
  const flowOrder = quoteOrderId
    ? facts.payment.orders.find(order => order.orderId === quoteOrderId) ?? null
    : facts.payment.orders.length === 1 ? facts.payment.orders[0] : null

  const serviceCode = detail?.currentVersion.serviceCode ?? null
  const paymentModel = flowOrder?.paymentModel ?? serviceOrder?.paymentModel ?? detail?.currentVersion.paymentModel ?? null
  const mode = moneyMode(serviceCode, paymentModel, facts.serviceTrack)

  const accepted = kind === "accepted"
  const listsComplete = !commercial.truncated && !payment.truncated
  const orderPresent = !!(serviceOrder || moneyOrder || (flowOrder && (!quoteOrderId || flowOrder.orderId === quoteOrderId)))
  const orderMissing = accepted && listsComplete && !orderPresent && !namedQuoteMissing
  const orderUnexpected = listsComplete && !!flowOrder && !quoteOrderId && kind !== "accepted" && kind !== "ambiguous" && kind !== "unknown"
  const orphanOrder = listsComplete && accepted && facts.payment.orders.some(order => !!quoteOrderId && order.orderId !== quoteOrderId)
  if (orderMissing) {
    notices.push(quoteOrderId
      ? "Commercial records disagree: the accepted quote names a service order that is not in the loaded records."
      : "Commercial records disagree: the quote is accepted but no service order was created.")
  }
  if (orderUnexpected || orphanOrder) {
    notices.push("Commercial records disagree: a service order is recorded without the matching accepted quote.")
  }

  const modelMismatch = !!paymentModel && !!serviceCode && expectedModel(serviceCode) !== null && expectedModel(serviceCode) !== paymentModel
  const quoteModelMismatch = !!detail && !!flowOrder && detail.currentVersion.paymentModel !== flowOrder.paymentModel
  const orderModelMismatch = !!serviceOrder && !!flowOrder && serviceOrder.paymentModel !== flowOrder.paymentModel
  if (modelMismatch || quoteModelMismatch || orderModelMismatch) {
    notices.push("Commercial records disagree: the payment model does not match the accepted service.")
  }

  const paidWithoutReceipt = !!payment.upfrontOrder && payment.upfrontPaid && !payment.upfrontOrder.receiptRecorded
  const receiptWithoutPaid = !!payment.upfrontOrder && payment.upfrontOrder.receiptRecorded && !payment.upfrontPaid
  if (paidWithoutReceipt || receiptWithoutPaid) {
    notices.push("Commercial records disagree: the paid obligation and the receipt do not match.")
  }

  const guidedExpiresAt = activeCustomerAction(facts, ["GUIDED_PAYMENT", "PAYMENT_RECOVERY"], now)?.expiresAt ?? null
  const managedSetupExpired = !!expiredCustomerAction(facts, ["MANAGED_PAYMENT_SETUP"], now)
  const guided = mode === "guided" && !orderMissing && (accepted || !!payment.upfrontOrder) ? guidedKind(payment, facts, now) : null

  const failClosed = notices.some(notice => notice.startsWith("Commercial records disagree"))
  const quoteBlocked = failClosed || commercial.truncated || !detail
  const paymentBlocked = failClosed || payment.truncated

  const summary = summaryRows(detail, serviceOrder, moneyOrder, kind, commercial)
  const journey = buildJourney({ kind, commercial, accepted, orderMissing, orderUnexpected, orderPresent, mode, guided, payment, setupConflict: false, managedSetupExpired, listsComplete })

  const serviceForQuote = quoteServiceForCase(facts.serviceTrack, facts.caseType)
  const creatingQuote = input.primaryAction?.id === "CREATE_QUOTE" && input.primaryAction.state === "ACTION_REQUIRED"
  const price = serviceForQuote ? currentApprovedPrice(input.prices, serviceForQuote, now) : null
  const priceChoices: CommercialPriceChoice[] = creatingQuote && price && price !== "ambiguous" ? [{
    id: price.id,
    serviceCode: price.serviceCode,
    serviceName: price.displayName || serviceLabel(price.serviceCode),
    amountLabel: formatGbp(price.amountMinor),
    paymentLabel: paymentModelLabel(price.paymentModel),
  }] : []
  const priceGap = priceGapFor({
    canStartQuote: creatingQuote,
    blocked: commercial.truncated || tied || failClosed,
    serviceForQuote,
    price,
    caseHref: isUuid(caseId) ? `/cases/${caseId}` : "/cases",
  })

  const qualifyingOutcome = isQualifyingSuccessFeeOutcome(facts.caseType, facts.outcome)
  const verificationReady = input.verificationReady === true
  const commands = commandsFor({
    primary: input.primaryAction,
    kind,
    quoteBlocked,
    paymentBlocked,
    creatingQuote: creatingQuote && !commercial.truncated && !tied && !failClosed,
    actionOpen: commercial.quote?.actionStatus === "OPEN" && !!detail?.action?.id,
    hasOrderContext: !!moneyOrder,
    approvalId: moneyOrder?.approvalId ?? null,
    qualifyingOutcome,
    verificationReady,
    recovery: !!moneyOrder && moneyOrder.paymentModel === "SUCCESS_FEE" && moneyOrder.obligationState === "AUTHENTICATION_REQUIRED" && !!moneyOrder.obligationId,
    paymentsEnabled: facts.capabilities.paymentsEnabled,
  })

  const managed = mode === "managed" && (accepted || !!payment.successFeeOrder)
    ? managedSection(payment, moneyOrder, verificationReady, qualifyingOutcome)
    : null
  const guardNote = mode === "guard"
    ? "This is a recurring Guard subscription, not a one-off case payment. Accepting the quote does not start billing or take money. Guard billing exceptions stay on Money."
    : null
  const guardDiscount = commands.createQuote && (serviceForQuote === "MANAGED_RELAUNCH" || serviceForQuote === "MANAGED_REVIEW")
    ? {
        message: "Paid Direct Guard may qualify for the existing discount policy. This form creates a normal quote. It does not record a qualification snapshot and it does not apply a discount.",
        href: "/commercial?tab=quotes",
        hrefLabel: "Open Guard qualification",
      }
    : null
  const detailText = paymentDetail(mode, guided, guidedExpiresAt)

  return {
    notices,
    failClosed: notices.some(notice => notice.startsWith("Commercial records disagree")),
    caseAction: presentCaseAction(input.primaryAction, input.facts.caseId),
    journey,
    summary,
    quoteHeadline: quoteHeadlines[kind],
    orderHeadline: orderHeadline(kind, orderMissing, orderUnexpected || orphanOrder, orderPresent, serviceOrder, moneyOrder, listsComplete),
    orderDetail: orderDetail(serviceOrder, moneyOrder, flowOrder, accepted, orderMissing),
    paymentHeadline: paymentHeadline(mode, guided, managed, guardNote, accepted),
    paymentSectionTitle: paymentStageLabel(mode, paymentTone({
      mode,
      guided,
      payment,
      setupConflict: false,
      accepted,
      kind,
      orderMissing,
    })),
    paymentDetail: detailText,
    guided: guided ? { kind: guided, label: guidedLabels[guided], detail: detailText } : null,
    managed,
    guardNote,
    guardDiscount,
    commands,
    priceChoices,
    priceGap,
    quoteContext: detail && !failClosed ? {
      quoteId: detail.id,
      version: detail.version,
      quoteVersionId: detail.currentVersion.id,
      validUntil: detail.currentVersion.validUntil,
      actionId: detail.action?.status === "OPEN" ? detail.action.id : null,
      publicRef: detail.publicRef,
      acceptedAt: detail.acceptedAt,
      taxBehaviour: detail.currentVersion.taxBehaviour,
      status: detail.status,
    } : null,
    orderContext: moneyOrder && !failClosed ? {
      orderId: moneyOrder.orderId,
      version: moneyOrder.version,
      obligationId: moneyOrder.obligationId,
      evidence: moneyOrder.acceptedEvidence ?? [],
    } : null,
    technical: technicalRows(detail, serviceOrder, moneyOrder, commercial),
  }
}

function summaryRows(
  detail: QuoteListItem | null,
  serviceOrder: ServiceOrder | null,
  moneyOrder: MoneyOrder | null,
  kind: QuoteKind,
  commercial: CommercialView,
): Array<{ label: string; value: string }> {
  if (!detail) {
    const rows = [{ label: "Quote", value: quoteHeadlines[kind] }]
    if (commercial.acceptanceExpiresAt) rows.push({ label: "Acceptance link expires", value: ukDate(commercial.acceptanceExpiresAt) })
    return rows
  }
  const version = detail.currentVersion
  const rows: Array<{ label: string; value: string }> = [
    { label: "Service", value: version.serviceName || serviceLabel(version.serviceCode) },
    { label: "Quotation number", value: `${detail.publicRef} · version ${version.versionNumber}` },
    { label: "Standard amount", value: formatGbp(version.standardAmountMinor) },
    { label: "Discount", value: formatGbp(version.discountAmountMinor) },
    ...(version.paymentModel === "SUCCESS_FEE"
      ? [
        { label: "Payable today", value: formatGbp(0) },
        { label: "Conditional success fee", value: `${formatGbp(version.totalAmountMinor)} ${version.currency}` },
      ]
      : [{ label: "Quoted amount", value: `${formatGbp(version.totalAmountMinor)} ${version.currency}` }]),
    { label: "Tax", value: taxLabel(version.taxBehaviour) },
    { label: "Payment", value: `${paymentModelLabel(version.paymentModel)}. ${version.paymentTiming}` },
    { label: "Valid until", value: ukDate(version.validUntil) },
    { label: "Scope", value: version.scope },
    { label: "Exclusions", value: version.exclusions },
    { label: "Acceptance", value: quoteHeadlines[kind] },
  ]
  if (detail.acceptedAt) rows.push({ label: "Accepted", value: ukDate(detail.acceptedAt) })
  const orderRef = serviceOrder?.publicRef || detail.orderRef || moneyOrder?.orderRef
  if (orderRef) rows.push({ label: "Service order", value: orderRef })
  if (commercial.acceptanceExpiresAt && kind === "offered_awaiting") {
    rows.push({ label: "Acceptance link expires", value: ukDate(commercial.acceptanceExpiresAt) })
  }
  return rows
}

function orderHeadline(
  kind: QuoteKind,
  missing: boolean,
  unexpected: boolean,
  present: boolean,
  serviceOrder: ServiceOrder | null,
  moneyOrder: MoneyOrder | null,
  listsComplete: boolean,
): string {
  if (unexpected) return "A service order is recorded without a matching accepted quote"
  if (missing) return "The quote is accepted, but the service order is missing"
  if (!listsComplete && kind === "accepted" && !present) return "The order position is incomplete"
  if (present) return "Customer accepted the quote — service order created"
  if (kind === "unknown" || kind === "ambiguous") return "No service order can be confirmed"
  return "No service order yet"
}

function orderDetail(
  serviceOrder: ServiceOrder | null,
  moneyOrder: MoneyOrder | null,
  flowOrder: CaseFlowOrderFact | null,
  accepted: boolean,
  missing: boolean,
): string {
  if (missing) return "Actions that need the service order are unavailable until the quote and the order agree."
  if (!serviceOrder && !moneyOrder && !flowOrder) {
    return accepted ? "The accepted quote has not produced an order in the loaded records." : "An order is created only when the customer accepts a quote."
  }
  const ref = serviceOrder?.publicRef || moneyOrder?.orderRef || "Service order"
  const amount = serviceOrder ? formatGbp(serviceOrder.amountMinor) : moneyOrder ? formatGbp(moneyOrder.amountMinor) : null
  const model = paymentModelLabel(serviceOrder?.paymentModel || moneyOrder?.paymentModel || flowOrder?.paymentModel || "")
  const when = serviceOrder?.acceptedAt ? ukDate(serviceOrder.acceptedAt) : null
  return [ref, amount, model, when].filter(Boolean).join(" · ")
}

function buildJourney(input: {
  kind: QuoteKind
  commercial: CommercialView
  accepted: boolean
  orderMissing: boolean
  orderUnexpected: boolean
  orderPresent: boolean
  mode: "guided" | "managed" | "guard" | "none"
  guided: GuidedPaymentKind | null
  payment: PaymentView
  setupConflict: boolean
  managedSetupExpired: boolean
  listsComplete: boolean
}): JourneyStage[] {
  const quoteTone: JourneyTone =
    input.kind === "unknown" || input.kind === "ambiguous" ? "unknown"
    : input.kind === "none" ? "not_started"
    : input.kind === "draft_unconfigured" || input.kind === "declined" || input.kind === "cancelled" || input.kind === "superseded" || input.kind === "expired" || input.kind === "offered_expired" || input.kind === "offered_no_action"
      ? "attention"
    : input.kind === "draft_ready" ? "current"
    : "complete"
  const acceptanceTone: JourneyTone =
    input.kind === "unknown" || input.kind === "ambiguous" ? "unknown"
    : input.kind === "accepted" ? "complete"
    : input.kind === "offered_awaiting" ? "current"
    : input.kind === "offered_expired" || input.kind === "offered_no_action" || input.kind === "declined" ? "attention"
    : input.kind === "none" || input.kind === "draft_ready" || input.kind === "draft_unconfigured" ? "not_started"
    : "not_applicable"
  const orderTone: JourneyTone =
    input.orderMissing || input.orderUnexpected ? "attention"
    : input.orderPresent ? "complete"
    : input.accepted && !input.listsComplete ? "unknown"
    : input.kind === "unknown" || input.kind === "ambiguous" ? "unknown"
    : input.kind === "declined" || input.kind === "cancelled" || input.kind === "superseded" || input.kind === "expired" ? "not_applicable"
    : "not_started"
  return [
    stage("quote", "Quote", quoteTone, quoteHeadlines[input.kind]),
    stage("acceptance", "Acceptance", acceptanceTone, acceptanceDetail(input.kind, input.commercial)),
    stage("order", "Order", orderTone, orderTone === "complete" ? "Service order created" : orderTone === "attention" ? "The quote and the order do not agree" : orderTone === "unknown" ? "The order position is incomplete" : orderTone === "not_applicable" ? "No order follows this quote" : "No order expected yet"),
    stage("payment", paymentStageLabel(input.mode, paymentTone(input)), paymentTone(input), paymentJourneyDetail(input)),
  ]
}

function acceptanceDetail(kind: QuoteKind, commercial: CommercialView): string {
  if (kind === "offered_awaiting" && commercial.acceptanceExpiresAt) return `Waiting for the customer. Link expires ${ukDate(commercial.acceptanceExpiresAt)}.`
  if (kind === "offered_expired") return "The acceptance link has expired."
  if (kind === "offered_no_action") return "No usable acceptance link."
  if (kind === "accepted") return "The customer accepted."
  if (kind === "declined") return "The customer declined."
  if (kind === "none" || kind === "draft_ready" || kind === "draft_unconfigured") return "Not offered for acceptance yet."
  if (kind === "unknown" || kind === "ambiguous") return "Acceptance cannot be confirmed."
  return "This quote is closed."
}

function paymentTone(input: {
  mode: "guided" | "managed" | "guard" | "none"
  guided: GuidedPaymentKind | null
  payment: PaymentView
  setupConflict: boolean
  accepted: boolean
  kind: QuoteKind
  orderMissing: boolean
}): JourneyTone {
  if (input.kind === "unknown" || input.kind === "ambiguous") return "unknown"
  if (input.orderMissing) return "attention"
  if (!input.accepted && input.mode !== "guard") {
    if (input.kind === "declined" || input.kind === "cancelled" || input.kind === "superseded" || input.kind === "expired") return "not_applicable"
    return "not_started"
  }
  if (input.payment.truncated && !input.payment.upfrontOrder && !input.payment.successFeeOrder) return "unknown"
  if (input.mode === "guard") return input.accepted ? "complete" : "not_started"
  if (input.mode === "guided") {
    if (input.guided === "paid") return "complete"
    if (input.guided === "unknown" || input.guided === "contradictory") return "unknown"
    if (input.guided === "failed" || input.guided === "authentication" || input.guided === "void" || input.guided === "action_expired") return "attention"
    if (input.guided === "not_started") return "not_started"
    return "current"
  }
  if (input.mode === "managed") {
    if (!input.payment.successFeeOrder) return "not_started"
    const order = input.payment.successFeeOrder
    if (order.obligationState === "PAID" && order.receiptRecorded) return "complete"
    return "current"
  }
  return "not_started"
}

function paymentJourneyDetail(input: {
  mode: "guided" | "managed" | "guard" | "none"
  guided: GuidedPaymentKind | null
  payment: PaymentView
  setupConflict: boolean
  accepted: boolean
  orderMissing: boolean
}): string {
  if (input.orderMissing) return "Payment cannot start without the service order."
  if (input.mode === "guard" && input.accepted) return "Recurring Guard billing, not an upfront payment."
  if (input.mode === "guided" && input.guided) return guidedLabels[input.guided]
  if (input.mode === "managed") {
    if (!input.payment.successFeeOrder) return "No accepted success-fee order yet."
    const order = input.payment.successFeeOrder
    if (order.obligationState === "PAID" && order.receiptRecorded) return "The success fee is settled by the provider receipt."
    return "No upfront payment. A saved card is not required and nothing is charged automatically."
  }
  if (!input.accepted) return "Payment starts after acceptance."
  return "Payment cannot be confirmed."
}

function paymentStageLabel(mode: "guided" | "managed" | "guard" | "none", tone: JourneyTone): string {
  if (mode === "managed") return tone === "complete" ? "Payment" : "Service setup"
  if (mode === "guard") return "Billing"
  return "Payment"
}

function paymentHeadline(
  mode: "guided" | "managed" | "guard" | "none",
  guided: GuidedPaymentKind | null,
  managed: CommercialWorkspaceModel["managed"],
  guardNote: string | null,
  accepted: boolean,
): string {
  if (guardNote) return "Recurring Guard"
  if (guided) return guidedLabels[guided]
  if (managed) return managed.collectedNow?.startsWith("The success fee is settled") ? "Success fee settled" : managed.rows.some(row => row.label === "Accepted quotation — success fee after verified outcome" && row.state === "In place") ? "No upfront payment" : "Success-fee order is missing"
  if (!accepted) return "No payment due yet"
  return "Payment cannot be confirmed"
}

function paymentDetail(
  mode: "guided" | "managed" | "guard" | "none",
  guided: GuidedPaymentKind | null,
  guidedExpiresAt: string | null,
): string {
  if (mode === "guard") return "Recurring collection is a later Guard billing step. It is not taken by accepting this quote."
  if (guided === "collecting") return "Collection has started. A completed checkout page is not a payment."
  if (guided === "paid") return "The payment provider has confirmed the money was taken."
  if (guided === "authentication") return "The bank asked for extra authentication and it has not been given."
  if (guided === "failed") return "The last attempt failed and nothing has been collected."
  if (guided === "due") return "The upfront amount is due. It has not been collected."
  if (guided === "action_issued") {
    return guidedExpiresAt
      ? `A payment link is open until ${ukDate(guidedExpiresAt)}. Returning from checkout does not mean the payment succeeded.`
      : "A payment link is open. Returning from checkout does not mean the payment succeeded."
  }
  if (guided === "action_expired") return "The payment link has expired. It cannot be shown again. Another link is issued only when that is this case's next action."
  if (guided === "contradictory") return "Do not treat this as paid until the obligation and the receipt agree."
  if (guided === "void") return "The obligation is void. Nothing is being collected."
  if (mode === "managed") return "No upfront payment. A saved card is not required, is not authority to start work, and is not charged automatically. The success fee is invoiced only after two observations at least 48 hours apart."
  return "Nothing is due until a quote has been accepted and an order exists."
}

function managedSection(
  payment: PaymentView,
  moneyOrder: MoneyOrder | null,
  verificationReady: boolean,
  qualifyingOutcome: boolean,
): NonNullable<CommercialWorkspaceModel["managed"]> {
  const hasOrder = !!payment.successFeeOrder
  const settled = !!payment.successFeeOrder && payment.successFeeOrder.obligationState === "PAID" && payment.successFeeOrder.receiptRecorded
  const rows: ManagedSetupRow[] = [
    {
      label: "Accepted quotation — success fee after verified outcome",
      state: hasOrder ? "In place" : "Missing",
      detail: hasOrder ? "The accepted quote created the order. The fee is invoiced only after verified success." : "There is no accepted success-fee order.",
    },
    {
      label: "Saved card",
      state: "Not required",
      detail: "This agreement does not collect a card in advance. A saved method is not authority and nothing is charged automatically.",
    },
    {
      label: "Success verification",
      state: verificationReady ? "In place" : "Missing",
      detail: verificationReady
        ? "Two observations of the same target are at least 48 hours apart, and the original issue is not known to have returned between them."
        : "Two observations of the same profile or review, at least 48 hours apart, are still required before a success fee can be approved.",
    },
  ]
  const collectedNow = !hasOrder ? null : settled ? "The success fee is settled by the provider receipt." : "£0 collected now. Nothing has been collected."
  let approval: string | null = null
  if (hasOrder && moneyOrder?.approvalId) {
    approval = "Success-fee approval is recorded. That is not a collection, and it is not a charge."
  } else if (hasOrder && moneyOrder && !qualifyingOutcome) {
    approval = "No success fee is due yet. Approval becomes available only after the qualifying service outcome has been recorded. For Profile Recovery, the qualifying outcome is restoration. For Review Protection, the qualifying outcome is removal."
  } else if (hasOrder && moneyOrder && !verificationReady) {
    approval = "Approval needs two recorded observations of the same target, at least 48 hours apart. A saved card is not required and nothing is charged automatically."
  } else if (hasOrder && moneyOrder && qualifyingOutcome && verificationReady) {
    approval = "Success-fee approval uses the immutable accepted amount and accepted evidence. Approval is not itself proof of payment, and it does not charge a card."
  }
  return { rows, collectedNow, approval }
}

function priceGapFor(input: {
  canStartQuote: boolean
  blocked: boolean
  serviceForQuote: string | null
  price: PriceVersion | "ambiguous" | null
  caseHref: string
}): CommercialWorkspaceModel["priceGap"] {
  if (!input.canStartQuote || input.blocked) return null
  if (!input.serviceForQuote) {
    return {
      message: "A quote cannot be created until this case has a service track that matches its case type. No price has been invented.",
      href: input.caseHref,
      hrefLabel: "Back to the case",
    }
  }
  if (input.price === "ambiguous") {
    return {
      message: `More than one approved ${serviceLabel(input.serviceForQuote)} price is in effect, so none can be selected from this case.`,
      href: "/commercial?tab=catalogue",
      hrefLabel: "Open the catalogue",
    }
  }
  if (!input.price) {
    return {
      message: `No current approved price is available for ${serviceLabel(input.serviceForQuote)}. A price has to be approved and already in effect before a quote can be drafted.`,
      href: "/commercial?tab=catalogue",
      hrefLabel: "Open the catalogue",
    }
  }
  return null
}

/**
 * Journey commands follow `primaryAction`.
 *
 * Create quote, offer, acceptance, upfront payment and Managed setup are the
 * case's next step only when CaseFlow names that step and it is
 * `ACTION_REQUIRED`. A `BLOCKED` or `WAITING` action does not gain an enabled
 * control because a lower-level command might accept the call.
 *
 * These are quote administration, not the next step, so they stay available
 * on a live quote whose exact detail loaded: cancel, new version, supersede,
 * and revoke of an open acceptance link. They do not stand in for verify
 * contact, verify authority, or any earlier prerequisite.
 *
 * Success-fee approval is not a CaseFlow action. It is offered only when the
 * two-observation verification is ready, no approval exists, the records are
 * complete, and `isQualifyingSuccessFeeOutcome` matches the case. A saved
 * card is not required. `approve_success_fee` checks the rule again.
 * Approval does not charge a card. It is not gated by the payment-link
 * switch. Recovery is the existing success-fee authentication command, and
 * it stays hidden when payment collection is off.
 *
 * `quoteServiceForCase`, `currentApprovedPrice`, `expectedModel` and
 * `moneyMode` only choose presentation. The database remains the authority
 * for service compatibility, the current price and the payment model.
 */
function commandsFor(input: {
  primary: CaseNextAction | null
  kind: QuoteKind
  quoteBlocked: boolean
  paymentBlocked: boolean
  creatingQuote: boolean
  actionOpen: boolean
  hasOrderContext: boolean
  approvalId: string | null
  qualifyingOutcome: boolean
  verificationReady: boolean
  recovery: boolean
  paymentsEnabled: boolean
}): CommercialCommands {
  const liveDraft = input.kind === "draft_unconfigured" || input.kind === "draft_ready"
  const liveOffered = input.kind === "offered_awaiting" || input.kind === "offered_expired" || input.kind === "offered_no_action"
  const quoteOpen = !input.quoteBlocked
  const payOpen = !input.paymentBlocked && input.hasOrderContext && input.paymentsEnabled && input.primary?.state !== "BLOCKED"
  const journey = (id: string) => input.primary?.id === id && input.primary.state === "ACTION_REQUIRED"
  return {
    createQuote: input.creatingQuote,
    setTax: quoteOpen && input.primary?.id === "COMPLETE_QUOTE_CONFIGURATION",
    offer: quoteOpen && journey("OFFER_QUOTE"),
    cancel: quoteOpen && (liveDraft || liveOffered),
    newVersion: quoteOpen && (liveDraft || liveOffered),
    issueAcceptance: quoteOpen && journey("ISSUE_QUOTE_ACCEPTANCE"),
    revokeAcceptance: quoteOpen && liveOffered && input.actionOpen,
    supersede: quoteOpen && liveOffered,
    issueUpfront: payOpen && journey("START_UPFRONT_PAYMENT"),
    issueRecovery: payOpen && input.recovery,
    issueManagedSetup: payOpen && journey("START_MANAGED_PAYMENT_SETUP"),
    approveSuccessFee: !input.paymentBlocked && input.hasOrderContext && input.verificationReady && !input.approvalId && input.qualifyingOutcome,
  }
}

function technicalRows(
  detail: QuoteListItem | null,
  serviceOrder: ServiceOrder | null,
  moneyOrder: MoneyOrder | null,
  commercial: CommercialView,
): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = []
  if (commercial.quote) rows.push({ label: "Quote id", value: commercial.quote.id })
  if (detail) rows.push({ label: "Quote version id", value: detail.currentVersion.id })
  if (detail?.action) rows.push({ label: "Acceptance action", value: `${detail.action.id} · ${detail.action.status}` })
  const orderId = serviceOrder?.id || moneyOrder?.orderId || commercial.quote?.orderId
  if (orderId) rows.push({ label: "Service order id", value: orderId })
  if (moneyOrder?.obligationId) rows.push({ label: "Obligation id", value: `${moneyOrder.obligationId} · ${moneyOrder.obligationState ?? "none"}` })
  if (moneyOrder?.receiptRef && /^RC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/.test(moneyOrder.receiptRef)) {
    rows.push({ label: "Receipt reference", value: moneyOrder.receiptRef })
  }
  if (moneyOrder?.receiptId) rows.push({ label: "Receipt id", value: moneyOrder.receiptId })
  return rows
}

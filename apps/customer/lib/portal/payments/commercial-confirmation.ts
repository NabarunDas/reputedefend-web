import "server-only"
import { cookies } from "next/headers"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { portalSessionCookieName } from "../config"
import { OFFER_REF } from "../onboarding/offer-types"
import { COMMERCIAL_CHECKOUT_SESSION_ID } from "../../../../../lib/payments/commercial-settlement"

export type CommercialConfirmationStatus =
  | "verified"
  | "pending"
  | "unavailable"
  | "unauthorized"

export type CommercialPaymentConfirmation = {
  status: CommercialConfirmationStatus
  offerRef: string
  product: "Telloya" | "Complete"
  businessName: string
  amountMinor: number
  currency: "GBP"
  cadence: "MONTH" | "YEAR" | "ONCE"
  subscriptionState: string
  checkoutMatched: boolean
  checkoutStarted?: boolean
  paidAt: string | null
  periodStart: string | null
  periodEnd: string | null
  transactionRef: string | null
  providerTransactionRef: string | null
  receiptSelector: string | null
  setupEligible: boolean
  paymentScope: "initial_settlement" | null
  message: string
}

export type CommercialConfirmationLoad =
  | { status: "ready"; confirmation: CommercialPaymentConfirmation }
  | { status: "unauthenticated" }
  | { status: "unavailable" }

const RECEIPT_SELECTOR = /^cm-[a-f0-9]{64}$/
const TRANSACTION_REF = /^CM-[0-9]{2}-[A-F0-9]{6}$/

function instant(value: unknown): string | null {
  if (value == null) return null
  if (typeof value !== "string" || Number.isNaN(new Date(value).getTime())) return null
  return value
}

function parseConfirmation(value: unknown): CommercialPaymentConfirmation | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (row.status !== "verified" && row.status !== "pending" && row.status !== "unavailable" && row.status !== "unauthorized") {
    return null
  }
  if (row.status === "unavailable" || row.status === "unauthorized") {
    return {
      status: row.status,
      offerRef: typeof row.offerRef === "string" ? row.offerRef : "",
      product: "Telloya",
      businessName: "",
      amountMinor: 0,
      currency: "GBP",
      cadence: "MONTH",
      subscriptionState: "",
      checkoutMatched: false,
      paidAt: null,
      periodStart: null,
      periodEnd: null,
      transactionRef: null,
      providerTransactionRef: null,
      receiptSelector: null,
      setupEligible: false,
      paymentScope: null,
      message: typeof row.message === "string" ? row.message : "",
    }
  }
  if (typeof row.offerRef !== "string" || !OFFER_REF.test(row.offerRef)) return null
  if (row.product !== "Telloya" && row.product !== "Complete") return null
  if (typeof row.businessName !== "string" || row.businessName.trim().length === 0) return null
  if (!Number.isInteger(row.amountMinor) || (row.amountMinor as number) < 1) return null
  if (row.currency !== "GBP") return null
  if (row.cadence !== "MONTH" && row.cadence !== "YEAR" && row.cadence !== "ONCE") return null
  if (typeof row.subscriptionState !== "string") return null
  if (typeof row.checkoutMatched !== "boolean") return null
  if (typeof row.message !== "string" || row.message.trim().length === 0) return null
  if (typeof row.setupEligible !== "boolean") return null
  const paidAt = instant(row.paidAt)
  const periodStart = instant(row.periodStart)
  const periodEnd = instant(row.periodEnd)
  if (row.status === "verified") {
    if (!paidAt || !periodStart || !periodEnd) return null
    if (typeof row.transactionRef !== "string" || !TRANSACTION_REF.test(row.transactionRef)) return null
    if (typeof row.receiptSelector !== "string" || !RECEIPT_SELECTOR.test(row.receiptSelector)) return null
    if (row.paymentScope !== "initial_settlement") return null
  } else if (row.transactionRef != null || row.receiptSelector != null || row.paidAt != null || row.providerTransactionRef != null) {
    return null
  }
  let providerTransactionRef: string | null = null
  if (row.providerTransactionRef != null) {
    if (typeof row.providerTransactionRef !== "string" || !/^in_[A-Za-z0-9]+$/.test(row.providerTransactionRef)) {
      return null
    }
    providerTransactionRef = row.providerTransactionRef
  }
  return {
    status: row.status,
    offerRef: row.offerRef,
    product: row.product,
    businessName: row.businessName,
    amountMinor: row.amountMinor as number,
    currency: "GBP",
    cadence: row.cadence,
    subscriptionState: row.subscriptionState,
    checkoutMatched: row.checkoutMatched,
    checkoutStarted: typeof row.checkoutStarted === "boolean" ? row.checkoutStarted : undefined,
    paidAt,
    periodStart,
    periodEnd,
    transactionRef: typeof row.transactionRef === "string" ? row.transactionRef : null,
    providerTransactionRef,
    receiptSelector: typeof row.receiptSelector === "string" ? row.receiptSelector : null,
    setupEligible: row.setupEligible,
    paymentScope: row.paymentScope === "initial_settlement" ? "initial_settlement" : null,
    message: row.message,
  }
}

async function portalToken(): Promise<string | null> {
  const jar = await cookies()
  const token = jar.get(portalSessionCookieName())?.value
  return validToken(token) ? token : null
}

/**
 * Session-owned commercial confirmation. Offer and checkout selectors are
 * correlation only. Verified status requires durable settlement evidence.
 */
export async function loadCommercialPaymentConfirmation(
  offerRef: string,
  checkoutSessionId: string | null,
): Promise<CommercialConfirmationLoad> {
  const token = await portalToken()
  if (!token) return { status: "unauthenticated" }
  if (!OFFER_REF.test(offerRef)) return { status: "unavailable" }
  if (checkoutSessionId && !COMMERCIAL_CHECKOUT_SESSION_ID.test(checkoutSessionId)) {
    return { status: "unavailable" }
  }
  try {
    const row = await backend().rpc<unknown>("customer_portal_commercial_payment_confirmation_v1", {
      p_token_hash: tokenHash(token),
      p_selector: offerRef,
      p_checkout_session_id: checkoutSessionId,
    })
    if (row == null) return { status: "unauthenticated" }
    const parsed = parseConfirmation(row)
    if (!parsed) return { status: "unavailable" }
    if (parsed.status === "unavailable" || parsed.status === "unauthorized") {
      return { status: "unavailable" }
    }
    if (parsed.offerRef !== offerRef) return { status: "unavailable" }
    return { status: "ready", confirmation: parsed }
  } catch {
    return { status: "unavailable" }
  }
}

export type CommercialReceiptDocument = {
  selector: string
  transactionRef: string
  providerTransactionRef: string | null
  offerRef: string
  product: "Telloya" | "Complete"
  businessName: string
  amountMinor: number
  currency: "GBP"
  cadence: "MONTH" | "YEAR" | "ONCE"
  taxBehaviour: string
  taxAmountMinor: number
  paidAt: string
  periodStart: string
  periodEnd: string
  paymentScope: "initial_settlement"
}

export type CommercialReceiptLoad =
  | { status: "ready"; document: CommercialReceiptDocument }
  | { status: "unauthenticated" }
  | { status: "not_found" }
  | { status: "unavailable" }

export async function loadCommercialReceipt(selector: string): Promise<CommercialReceiptLoad> {
  const token = await portalToken()
  if (!token) return { status: "unauthenticated" }
  if (!RECEIPT_SELECTOR.test(selector)) return { status: "not_found" }
  try {
    const row = await backend().rpc<unknown>("customer_portal_commercial_receipt_v1", {
      p_token_hash: tokenHash(token),
      p_selector: selector,
    })
    if (row == null) return { status: "unauthenticated" }
    if (!row || typeof row !== "object" || Array.isArray(row)) return { status: "unavailable" }
    const body = row as Record<string, unknown>
    if (body.status === "not_found") return { status: "not_found" }
    if (body.status !== "ready") return { status: "unavailable" }
    if (typeof body.selector !== "string" || body.selector !== selector) return { status: "unavailable" }
    if (typeof body.transactionRef !== "string" || !TRANSACTION_REF.test(body.transactionRef)) return { status: "unavailable" }
    const providerTransactionRef =
      body.providerTransactionRef == null
        ? null
        : typeof body.providerTransactionRef === "string" && /^in_[A-Za-z0-9]+$/.test(body.providerTransactionRef)
          ? body.providerTransactionRef
          : null
    if (body.providerTransactionRef != null && providerTransactionRef == null) return { status: "unavailable" }
    if (typeof body.offerRef !== "string" || !OFFER_REF.test(body.offerRef)) return { status: "unavailable" }
    if (body.product !== "Telloya" && body.product !== "Complete") return { status: "unavailable" }
    if (typeof body.businessName !== "string" || body.businessName.trim().length === 0) return { status: "unavailable" }
    if (!Number.isInteger(body.amountMinor) || (body.amountMinor as number) < 1) return { status: "unavailable" }
    if (body.currency !== "GBP") return { status: "unavailable" }
    if (body.cadence !== "MONTH" && body.cadence !== "YEAR" && body.cadence !== "ONCE") return { status: "unavailable" }
    if (typeof body.taxBehaviour !== "string") return { status: "unavailable" }
    if (!Number.isInteger(body.taxAmountMinor) || (body.taxAmountMinor as number) < 0) return { status: "unavailable" }
    const paidAt = instant(body.paidAt)
    const periodStart = instant(body.periodStart)
    const periodEnd = instant(body.periodEnd)
    if (!paidAt || !periodStart || !periodEnd) return { status: "unavailable" }
    if (body.paymentScope !== "initial_settlement") return { status: "unavailable" }
    return {
      status: "ready",
      document: {
        selector,
        transactionRef: body.transactionRef,
        providerTransactionRef,
        offerRef: body.offerRef,
        product: body.product,
        businessName: body.businessName,
        amountMinor: body.amountMinor as number,
        currency: "GBP",
        cadence: body.cadence,
        taxBehaviour: body.taxBehaviour,
        taxAmountMinor: body.taxAmountMinor as number,
        paidAt,
        periodStart,
        periodEnd,
        paymentScope: "initial_settlement",
      },
    }
  } catch {
    return { status: "unavailable" }
  }
}

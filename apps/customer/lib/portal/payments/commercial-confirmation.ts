import "server-only"
import { cookies } from "next/headers"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { portalSessionCookieName } from "../config"
import { OFFER_REF } from "../onboarding/offer-types"
import { COMMERCIAL_CHECKOUT_SESSION_ID } from "../../../../../lib/payments/commercial-settlement"
import { parseCommercialBilling, type CommercialBillingSubscription } from "./commercial-billing"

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

export type CommercialReceiptTaxBehaviour = "NOT_APPLICABLE" | "INCLUSIVE" | "EXCLUSIVE"
export type CommercialReceiptPlanTier = "Basic" | "Growth" | "Pro" | "Custom"

export type CommercialReceiptDocument = {
  selector: string
  transactionRef: string
  providerTransactionRef: string | null
  offerRef: string
  product: "Telloya" | "Complete"
  /** Authoritative accepted plan tier when present. Never inferred from price. */
  planTier: CommercialReceiptPlanTier | null
  businessName: string
  /** Customer email when known. Null when absent. */
  billToEmail: string | null
  amountMinor: number
  currency: "GBP"
  cadence: "MONTH" | "YEAR" | "ONCE"
  taxBehaviour: CommercialReceiptTaxBehaviour
  /**
   * Null is valid only for NOT_APPLICABLE (non-VAT) settlements. Taxable
   * INCLUSIVE / EXCLUSIVE receipts require a non-negative integer amount.
   */
  taxAmountMinor: number | null
  paidAt: string
  periodStart: string
  periodEnd: string
  paymentScope: "initial_settlement" | "renewal_settlement"
  /** Authoritative accepted-offer lines when the snapshot is present. */
  lines?: CommercialReceiptLine[]
}

export type CommercialReceiptLine = {
  description: string
  detail?: string | null
  amountMinor: number
}

export type CommercialReceiptSummary = {
  selector: string
  transactionRef: string
  product: "Telloya" | "Complete"
  planTier: CommercialReceiptPlanTier | null
  amountMinor: number
  currency: "GBP"
  paidAt: string
  recordedAt: string
  businessName: string
}

export type CommercialReceiptLoad =
  | { status: "ready"; document: CommercialReceiptDocument }
  | { status: "unauthenticated" }
  | { status: "not_found" }
  | { status: "unavailable" }

function parseCommercialReceiptTax(
  taxBehaviour: unknown,
  taxAmountMinor: unknown,
): { taxBehaviour: CommercialReceiptTaxBehaviour; taxAmountMinor: number | null } | null {
  if (taxBehaviour !== "NOT_APPLICABLE" && taxBehaviour !== "INCLUSIVE" && taxBehaviour !== "EXCLUSIVE") {
    return null
  }
  if (taxBehaviour === "NOT_APPLICABLE") {
    // Legitimate non-VAT settlements may store tax_amount_minor as null.
    if (taxAmountMinor == null) return { taxBehaviour, taxAmountMinor: null }
    if (!Number.isInteger(taxAmountMinor) || (taxAmountMinor as number) < 0) return null
    return { taxBehaviour, taxAmountMinor: taxAmountMinor as number }
  }
  // Taxable receipts keep strict validation: tax amount must be present.
  if (!Number.isInteger(taxAmountMinor) || (taxAmountMinor as number) < 0) return null
  return { taxBehaviour, taxAmountMinor: taxAmountMinor as number }
}

function parseOptionalPlanTier(value: unknown): CommercialReceiptPlanTier | null | undefined {
  if (value === undefined) return null
  if (value === null) return null
  if (value === "Basic" || value === "Growth" || value === "Pro" || value === "Custom") return value
  return undefined
}

function parseOptionalBillToEmail(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.length > 200 || !/^[^\s@]+@[^\s@]+$/.test(trimmed)) return undefined
  return trimmed
}

/**
 * Pure parser for session-owned commercial receipt RPC payloads.
 * Ownership is enforced by the RPC; this only validates the contract shape.
 * planTier and billToEmail are optional for older payloads.
 */
export function parseCommercialReceiptDocument(
  value: unknown,
  expectedSelector: string,
): CommercialReceiptDocument | "not_found" | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const body = value as Record<string, unknown>
  if (body.status === "not_found") return "not_found"
  if (body.status !== "ready") return null
  if (typeof body.selector !== "string" || body.selector !== expectedSelector) return null
  if (typeof body.transactionRef !== "string" || !TRANSACTION_REF.test(body.transactionRef)) return null
  const providerTransactionRef =
    body.providerTransactionRef == null
      ? null
      : typeof body.providerTransactionRef === "string" && /^in_[A-Za-z0-9]+$/.test(body.providerTransactionRef)
        ? body.providerTransactionRef
        : null
  if (body.providerTransactionRef != null && providerTransactionRef == null) return null
  if (typeof body.offerRef !== "string" || !OFFER_REF.test(body.offerRef)) return null
  if (body.product !== "Telloya" && body.product !== "Complete") return null
  const planTier = parseOptionalPlanTier(body.planTier)
  if (planTier === undefined) return null
  const billToEmail = parseOptionalBillToEmail(body.billToEmail)
  if (billToEmail === undefined) return null
  if (typeof body.businessName !== "string" || body.businessName.trim().length === 0) return null
  if (!Number.isInteger(body.amountMinor) || (body.amountMinor as number) < 1) return null
  if (body.currency !== "GBP") return null
  if (body.cadence !== "MONTH" && body.cadence !== "YEAR" && body.cadence !== "ONCE") return null
  const tax = parseCommercialReceiptTax(body.taxBehaviour, body.taxAmountMinor)
  if (!tax) return null
  const paidAt = instant(body.paidAt)
  const periodStart = instant(body.periodStart)
  const periodEnd = instant(body.periodEnd)
  if (!paidAt || !periodStart || !periodEnd) return null
  if (body.paymentScope !== "initial_settlement" && body.paymentScope !== "renewal_settlement") return null
  const lines = parseCommercialReceiptLines(body.lines, body.amountMinor as number)
  if (lines === null) return null
  return {
    selector: expectedSelector,
    transactionRef: body.transactionRef,
    providerTransactionRef,
    offerRef: body.offerRef,
    product: body.product,
    planTier,
    businessName: body.businessName,
    billToEmail,
    amountMinor: body.amountMinor as number,
    currency: "GBP",
    cadence: body.cadence,
    taxBehaviour: tax.taxBehaviour,
    taxAmountMinor: tax.taxAmountMinor,
    paidAt,
    periodStart,
    periodEnd,
    paymentScope: body.paymentScope,
    ...(lines ? { lines } : {}),
  }
}

function parseCommercialReceiptLines(value: unknown, totalMinor: number): CommercialReceiptLine[] | null | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length < 1) return null
  const lines: CommercialReceiptLine[] = []
  let sum = 0
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null
    const row = item as Record<string, unknown>
    if (typeof row.description !== "string" || row.description.trim().length === 0 || row.description.length > 120) return null
    if (row.detail != null && (typeof row.detail !== "string" || row.detail.length > 200)) return null
    if (!Number.isInteger(row.amountMinor) || (row.amountMinor as number) < 1) return null
    sum += row.amountMinor as number
    lines.push({
      description: row.description.trim(),
      detail: typeof row.detail === "string" && row.detail.trim() ? row.detail.trim() : null,
      amountMinor: row.amountMinor as number,
    })
  }
  if (sum !== totalMinor) return null
  return lines
}

export function parseCommercialReceiptSummaries(value: unknown): CommercialReceiptSummary[] | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const body = value as Record<string, unknown>
  if (!Array.isArray(body.receipts)) return null
  const receipts: CommercialReceiptSummary[] = []
  for (const item of body.receipts) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null
    const row = item as Record<string, unknown>
    if (typeof row.selector !== "string" || !RECEIPT_SELECTOR.test(row.selector)) return null
    if (typeof row.transactionRef !== "string" || !TRANSACTION_REF.test(row.transactionRef)) return null
    if (row.product !== "Telloya" && row.product !== "Complete") return null
    const planTier = parseOptionalPlanTier(row.planTier)
    if (planTier === undefined) return null
    if (!Number.isInteger(row.amountMinor) || (row.amountMinor as number) < 1) return null
    if (row.currency !== "GBP") return null
    const paidAt = instant(row.paidAt)
    const recordedAt = instant(row.recordedAt) ?? paidAt
    if (!paidAt || !recordedAt) return null
    if (typeof row.businessName !== "string" || row.businessName.trim().length === 0) return null
    receipts.push({
      selector: row.selector,
      transactionRef: row.transactionRef,
      product: row.product,
      planTier,
      amountMinor: row.amountMinor as number,
      currency: "GBP",
      paidAt,
      recordedAt,
      businessName: row.businessName,
    })
  }
  return receipts
}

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
    const parsed = parseCommercialReceiptDocument(row, selector)
    if (parsed === "not_found") return { status: "not_found" }
    if (!parsed) return { status: "unavailable" }
    return { status: "ready", document: parsed }
  } catch {
    return { status: "unavailable" }
  }
}

/** Missing or unapplied commercial receipt history must not hide the payments page. */
export async function loadCommercialReceiptSummaries(): Promise<CommercialReceiptSummary[]> {
  const token = await portalToken()
  if (!token) return []
  try {
    const row = await backend().rpc<unknown>("customer_portal_commercial_receipts_v1", {
      p_token_hash: tokenHash(token),
    })
    if (row == null) return []
    return parseCommercialReceiptSummaries(row) ?? []
  } catch {
    return []
  }
}

/** Missing or unapplied billing posture must not hide the payments page. */
export async function loadCommercialBilling(): Promise<CommercialBillingSubscription[]> {
  const token = await portalToken()
  if (!token) return []
  try {
    const row = await backend().rpc<unknown>("customer_portal_commercial_billing_v1", {
      p_token_hash: tokenHash(token),
    })
    if (row == null) return []
    return parseCommercialBilling(row) ?? []
  } catch {
    return []
  }
}

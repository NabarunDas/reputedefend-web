import { formatPortalDate, serviceLabel } from "@/lib/portal/cases/model"
import type { CaseType } from "@/lib/portal/cases/parse"
import { formatMoney } from "../../../../../lib/money"
import { customerFacingTaxNote } from "../../../../../lib/pricing"
import type { PaymentOrder } from "@/lib/portal/payments/parse"
import type { AgreementStatus, PaymentNext, ServiceAgreement, ServiceQuote, TaxBehaviour } from "./parse"

export function moneyLabel(minor: number, currency: string): string {
  return formatMoney(minor, currency)
}

export function taxExplanation(behaviour: TaxBehaviour): string | null {
  return customerFacingTaxNote(behaviour)
}

export function quoteStatusText(quote: ServiceQuote): string {
  if (quote.status === "offered") return "This quote is ready for you to review."
  if (quote.status === "accepted") return quote.acceptedAt ? `You accepted this quote on ${formatPortalDate(quote.acceptedAt)}.` : "You accepted this quote."
  if (quote.status === "declined") return "You declined this quote."
  if (quote.status === "expired") return "This quote has expired."
  return "This quote is no longer available."
}

export function verifiedSuccessPhrase(serviceCode?: string | null): string {
  if (serviceCode === "MANAGED_RELAUNCH" || serviceCode === "GUIDED_RELAUNCH") {
    return "the contractually defined and verified successful restoration"
  }
  return "the contractually defined and verified successful removal"
}

export function paymentFollowUp(next: PaymentNext, serviceCode?: string | null): string {
  if (next === "payment") return "Payment is the next step. Continue in Payments in the customer portal."
  return `The Managed success fee is invoiced only after ${verifiedSuccessPhrase(serviceCode)}. No automatic card charge. Google makes the final platform decision.`
}

export function agreementStatusText(kind: "agreement" | "permission", item: ServiceAgreement): string {
  if (item.status === "review") return "Please read this and confirm whether you agree."
  if (item.status === "accepted") {
    const when = item.acceptedAt ? ` on ${formatPortalDate(item.acceptedAt)}` : ""
    return kind === "agreement" ? `You accepted this Service Agreement${when}.` : `You accepted this case management permission${when}.`
  }
  if (item.status === "declined") return kind === "agreement" ? "You declined this Service Agreement." : "You declined this case management permission."
  if (item.status === "revoked") {
    return kind === "agreement"
      ? "This Service Agreement is no longer in effect. That does not cancel a service order."
      : "This case management permission has been withdrawn."
  }
  if (item.status === "review_required") return "This needs a further review before it can be used."
  return "This is no longer available."
}

export function caseTypeFromServiceCode(code: string | null | undefined): CaseType | undefined {
  if (code === "GUIDED_REVIEW" || code === "MANAGED_REVIEW") return "REVIEW_PROTECTION"
  if (code === "GUIDED_RELAUNCH" || code === "MANAGED_RELAUNCH") return "PROFILE_RECOVERY"
  return undefined
}

export function trackLabel(
  track: Parameters<typeof serviceLabel>[0],
  caseType?: CaseType,
): string | null {
  return serviceLabel(track, caseType)
}

export const AGREEMENT_STATUSES_VISIBLE: AgreementStatus[] = ["review", "accepted", "declined", "revoked", "review_required", "unavailable"]

export type AcceptedQuotePaymentFacts = {
  amountDueLabel: string | null
  amountDueValue: string | null
  paymentDue: string | null
  conditional: string | null
  paymentsUnknown: boolean
}

/**
 * Amount due on an accepted quotation comes from recorded payment
 * obligations, not from the quotation payment model. Missing payments data
 * is not shown as £0.00.
 */
export function acceptedQuotePaymentFacts(
  quote: ServiceQuote,
  order: PaymentOrder | null | undefined,
  paymentsLoaded: boolean,
): AcceptedQuotePaymentFacts {
  const successFee = quote.paymentModel === "SUCCESS_FEE"
  const conditional = successFee
    ? `Success fee payable only after ${verifiedSuccessPhrase(quote.serviceCode)}. No automatic card charge. Google makes the final platform decision.`
    : null
  if (!paymentsLoaded || !order) {
    return {
      amountDueLabel: null,
      amountDueValue: null,
      paymentDue: null,
      conditional,
      paymentsUnknown: true,
    }
  }
  const obligation = successFee
    ? order.obligations.find(item => item.kind === "success_fee") ?? order.obligations[0] ?? null
    : order.obligations.find(item => item.kind === "upfront") ?? order.obligations[0] ?? null
  const invoice = obligation?.invoice ?? null
  const paid = obligation?.state === "PAID" || invoice?.status === "PAID"
  const failed = obligation?.state === "FAILED"
  const pending = obligation?.state === "COLLECTING" || obligation?.state === "AUTHENTICATION_REQUIRED"
  const issued = invoice?.status === "ISSUED"
  const voided = invoice?.status === "VOID" || obligation?.state === "VOID"
  const due = obligation?.state === "DUE" && (!successFee || issued)
  if (paid) {
    const receipt = order.receipts[0]
    return {
      amountDueLabel: "Amount paid",
      amountDueValue: receipt ? moneyLabel(receipt.amountMinor, receipt.currency) : moneyLabel(obligation!.amountMinor, obligation!.currency),
      paymentDue: "No",
      conditional,
      paymentsUnknown: false,
    }
  }
  if (failed) {
    const issuedFailed = issued || !successFee
    return {
      amountDueLabel: issuedFailed ? "Amount due today" : null,
      amountDueValue: issuedFailed ? moneyLabel(obligation!.amountMinor, obligation!.currency) : null,
      paymentDue: "Payment was not completed",
      conditional,
      paymentsUnknown: false,
    }
  }
  if (pending) {
    return {
      amountDueLabel: "Amount due today",
      amountDueValue: moneyLabel(obligation!.amountMinor, obligation!.currency),
      paymentDue: "Payment pending",
      conditional,
      paymentsUnknown: false,
    }
  }
  if (voided) {
    return {
      amountDueLabel: null,
      amountDueValue: null,
      paymentDue: "Invoice voided. No charge is due.",
      conditional,
      paymentsUnknown: false,
    }
  }
  if (due) {
    return {
      amountDueLabel: "Amount due today",
      amountDueValue: moneyLabel(obligation!.amountMinor, obligation!.currency),
      paymentDue: "Yes",
      conditional,
      paymentsUnknown: false,
    }
  }
  if (successFee) {
    return {
      amountDueLabel: "Payable today",
      amountDueValue: moneyLabel(0, order.currency),
      paymentDue: "No",
      conditional,
      paymentsUnknown: false,
    }
  }
  return {
    amountDueLabel: null,
    amountDueValue: null,
    paymentDue: null,
    conditional,
    paymentsUnknown: false,
  }
}

import { formatPortalDate, serviceLabel } from "@/lib/portal/cases/model"
import type { CaseType } from "@/lib/portal/cases/parse"
import { formatMoney } from "../../../../../lib/money"
import { customerFacingTaxNote } from "../../../../../lib/pricing"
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

export function paymentFollowUp(next: PaymentNext): string {
  if (next === "payment") return "Payment is the next step. Continue in Payments in the customer portal."
  return "The Managed success fee is invoiced after documented success. Saving a card for an off-session charge is not available."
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

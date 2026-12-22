/**
 * Adapts commercial settlement evidence into the shared ProfileRelaunch
 * BillingDocument. Catalogue prices are never inferred from the amount.
 */
import {
  billingDateTimeLabel,
  billingPeriodLabel,
  buildBillingDocument,
  sellerFromLegalIdentity,
  type BillingDocument,
} from "../../../../../lib/billing/document"
import { paymentReceiptDocument } from "../../../../../lib/billing/recorded"
import type { CommercialReceiptDocument } from "../payments/commercial-confirmation"

function commercialServiceName(receipt: CommercialReceiptDocument): string {
  if (receipt.product === "Complete") return "Complete"
  if (receipt.planTier) return `Telloya ${receipt.planTier}`
  return "Telloya"
}

function paymentModelFor(cadence: CommercialReceiptDocument["cadence"]) {
  if (cadence === "MONTH") return "RECURRING_MONTHLY" as const
  if (cadence === "ONCE") return "UPFRONT" as const
  return null
}

function receiptNotes(receipt: CommercialReceiptDocument): string[] {
  const notes: string[] = []
  if (receipt.taxBehaviour === "NOT_APPLICABLE") {
    notes.push("VAT has not been charged.")
  }
  notes.push("This is a payment receipt for the amount received. It is not a VAT invoice.")
  return notes
}

function withStripeReference(document: BillingDocument, receipt: CommercialReceiptDocument): BillingDocument {
  const details = [...document.details]
  if (receipt.providerTransactionRef) {
    details.push({
      label: "Stripe invoice reference",
      value: receipt.providerTransactionRef,
    })
  }
  return {
    ...document,
    title: "Payment receipt",
    details,
    notes: receiptNotes(receipt),
  }
}

/**
 * Maps a session-owned commercial receipt into the shared billing document.
 * NOT_APPLICABLE settlements with a null tax amount pass taxMinor 0 so the
 * shared arithmetic stays valid. paidAt is reconciliation time only.
 * Accepted commercial snapshot lines, when present, are shown separately.
 */
export function documentFromCommercialReceipt(
  receipt: CommercialReceiptDocument,
): BillingDocument | null {
  const taxAmountMinor = receipt.taxAmountMinor ?? 0
  if (receipt.lines && receipt.lines.length > 0) {
    const period = billingPeriodLabel(receipt.periodStart, receipt.periodEnd)
    try {
      const built = buildBillingDocument({
        kind: "receipt",
        reference: receipt.transactionRef,
        issuedOn: receipt.paidAt,
        currency: receipt.currency,
        seller: sellerFromLegalIdentity(),
        billTo: {
          name: receipt.businessName,
          email: receipt.billToEmail ?? undefined,
        },
        lines: receipt.lines.map(line => ({
          description: line.description,
          detail: line.detail ?? undefined,
          quantity: 1,
          unitAmountMinor: line.amountMinor,
        })),
        taxMinor: taxAmountMinor,
        taxBehaviour: taxAmountMinor > 0 ? receipt.taxBehaviour : "NOT_APPLICABLE",
        totalMinor: receipt.amountMinor,
        details: [
          { label: "Receipt number", value: receipt.transactionRef },
          { label: "Recorded", value: billingDateTimeLabel(receipt.paidAt) },
          { label: "Payment method", value: "Card payment through Stripe" },
          { label: "Billing period", value: period },
        ],
      })
      return withStripeReference({
        ...built,
        brandMark: receipt.product === "Telloya" ? "telloya" : "profilerelaunch",
      }, receipt)
    } catch {
      return null
    }
  }
  const built = paymentReceiptDocument({
    state: "PAID",
    reference: receipt.transactionRef,
    issuedOn: receipt.paidAt,
    serviceName: commercialServiceName(receipt),
    amountMinor: receipt.amountMinor,
    currency: receipt.currency,
    taxBehaviour: receipt.taxBehaviour,
    taxAmountMinor,
    paymentModel: paymentModelFor(receipt.cadence),
    paymentMethod: "Card payment through Stripe",
    billTo: {
      name: receipt.businessName,
      email: receipt.billToEmail,
    },
    seller: sellerFromLegalIdentity(),
    periodStart: receipt.periodStart,
    periodEnd: receipt.periodEnd,
    paymentSettled: false,
  })
  if (!built) return null
  return withStripeReference({
    ...built,
    brandMark: receipt.product === "Telloya" ? "telloya" : "profilerelaunch",
  }, receipt)
}

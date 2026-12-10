import { notFound } from "next/navigation"
import { documentFromCommercialReceipt } from "@/lib/portal/billing/commercial-present"
import { BillingDocumentView } from "@/lib/portal/billing/view"
import { BillingPrintButton } from "@/lib/portal/billing/print-button"
import type { CommercialReceiptDocument } from "@/lib/portal/payments/commercial-confirmation"
import styles from "@/lib/portal/billing/document.module.css"

export const metadata = { title: "Commercial receipt visual" }

const selector = `cm-${"ab".repeat(32)}`

const fixture: CommercialReceiptDocument = {
  selector,
  transactionRef: "CM-26-8E894A",
  providerTransactionRef: "in_ABCPlumbingReceipt01",
  offerRef: "VC-26-W6WUPJ",
  product: "Telloya",
  planTier: "Growth",
  businessName: "ABC Plumbing",
  billToEmail: "accounts@abc.example",
  amountMinor: 4900,
  currency: "GBP",
  cadence: "MONTH",
  taxBehaviour: "NOT_APPLICABLE",
  taxAmountMinor: null,
  paidAt: "2026-12-01T12:00:00.000Z",
  periodStart: "2026-12-01T12:00:00.000Z",
  periodEnd: "2027-01-01T12:00:00.000Z",
  paymentScope: "initial_settlement",
}

export default async function CommercialReceiptVisualPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const query = await searchParams
  const from = typeof query.from === "string" ? query.from : "setup"
  const document = documentFromCommercialReceipt(fixture)
  if (!document) notFound()
  const back = from === "billing"
    ? { href: "/portal/payments?product=telloya", label: "Back to billing" }
    : from === "neutral"
      ? { href: "/portal/payments", label: "Back to billing" }
      : { href: "/portal/onboarding/setup", label: "Back to Setup Centre" }
  return (
    <div className={`billing-page ${styles.page}`}>
      <p className={`billing-page-tools ${styles.tools}`}>
        <p className="ty-fine">Sample for layout review. Not a customer record.</p>
        <a className="portal-button secondary" href={back.href}>{back.label}</a>
        <a className="portal-button" href={`/api/portal/payments/commercial-receipt?selector=${selector}`}>
          Download PDF
        </a>
        <BillingPrintButton />
      </p>
      <BillingDocumentView document={document} />
    </div>
  )
}

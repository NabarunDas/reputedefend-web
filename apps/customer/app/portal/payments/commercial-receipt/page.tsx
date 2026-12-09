import { notFound, redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { documentFromCommercialReceipt } from "@/lib/portal/billing/commercial-present"
import { BillingDocumentView, BillingUnavailable } from "@/lib/portal/billing/view"
import { BillingPrintButton } from "@/lib/portal/billing/print-button"
import { loadCommercialReceipt } from "@/lib/portal/payments/commercial-confirmation"
import { parseProductContext, withProductContext } from "@/lib/portal/product-context"
import styles from "@/lib/portal/billing/document.module.css"

export const metadata = { title: "Payment receipt" }

const SELECTOR = /^cm-[a-f0-9]{64}$/

export default async function CommercialReceiptPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (!portalAvailable()) redirect("/")
  const query = await searchParams
  const selector = typeof query.selector === "string" ? query.selector : ""
  const productValue = typeof query.product === "string" ? query.product : null
  const product = parseProductContext(productValue)
  const keys = Object.keys(query)
  if (!SELECTOR.test(selector) || keys.some(key => key !== "selector" && key !== "product")) notFound()
  if (productValue != null && !product) notFound()
  const loaded = await loadCommercialReceipt(selector)
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "not_found") notFound()
  if (loaded.status === "unavailable") {
    return <BillingUnavailable title="We couldn't load this receipt" />
  }
  const document = documentFromCommercialReceipt(loaded.document)
  if (!document) notFound()
  return (
    <div className={`billing-page ${styles.page}`}>
      <p className={`billing-page-tools ${styles.tools}`}>
        <a className="portal-button secondary" href={withProductContext("/portal/payments", product)}>Back to billing</a>
        <a className="portal-button secondary" href="/portal/onboarding/setup">Back to Setup Centre</a>
        <a className="portal-button" href={`/api/portal/payments/commercial-receipt?selector=${selector}`}>
          Download PDF
        </a>
        <BillingPrintButton />
      </p>
      <BillingDocumentView document={document} />
    </div>
  )
}

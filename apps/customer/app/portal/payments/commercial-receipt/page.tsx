import { notFound, redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { loadCommercialReceipt } from "@/lib/portal/payments/commercial-confirmation"
import { formatMoney } from "../../../../../../lib/money"

export const metadata = { title: "Payment receipt" }

const SELECTOR = /^cm-[a-f0-9]{64}$/

function when(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)} UK`
}

export default async function CommercialReceiptPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (!portalAvailable()) redirect("/")
  const query = await searchParams
  const selector = typeof query.selector === "string" ? query.selector : ""
  if (Object.keys(query).length !== 1 || !SELECTOR.test(selector)) notFound()
  const loaded = await loadCommercialReceipt(selector)
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "not_found") notFound()
  if (loaded.status === "unavailable") {
    return (
      <section className="commercial-return">
        <article className="commercial-return-card">
          <h1>We couldn&apos;t load this receipt</h1>
          <p>Refresh this page in a moment. This does not say whether a payment was recorded.</p>
          <p className="commercial-return-links">
            <a className="portal-button secondary" href="/portal/payments">Back to billing</a>
          </p>
        </article>
      </section>
    )
  }
  const doc = loaded.document
  const amount = formatMoney(doc.amountMinor, doc.currency)
  return (
    <section className="commercial-return">
      <article className="commercial-return-card">
        <p className="commercial-return-kicker">{doc.product} payment receipt</p>
        <h1>{doc.transactionRef}</h1>
        <p>This is a payment receipt for the amount received. It is not a VAT invoice.</p>
        <dl className="commercial-return-facts">
          <div><dt>Offer</dt><dd>{doc.offerRef}</dd></div>
          <div><dt>Business</dt><dd>{doc.businessName}</dd></div>
          <div><dt>Amount</dt><dd>{amount}</dd></div>
          <div><dt>Payment reference</dt><dd>{doc.transactionRef}</dd></div>
          {doc.providerTransactionRef ? (
            <div><dt>Stripe transaction reference</dt><dd>{doc.providerTransactionRef}</dd></div>
          ) : null}
          <div><dt>Confirmed in your account</dt><dd>{when(doc.paidAt)}</dd></div>
          <div><dt>Period</dt><dd>{when(doc.periodStart)} – {when(doc.periodEnd)}</dd></div>
          <div><dt>Billing</dt><dd>{doc.cadence === "MONTH" ? "Monthly subscription" : doc.cadence}</dd></div>
        </dl>
        <p className="commercial-return-links">
          <a className="portal-button" href={`/portal/onboarding/offer/${doc.offerRef}`}>View accepted offer</a>
          <a className="portal-button secondary" href="/portal/payments">Back to billing</a>
        </p>
      </article>
    </section>
  )
}

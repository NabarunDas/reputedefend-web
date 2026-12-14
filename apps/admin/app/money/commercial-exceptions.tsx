import { ukDate } from "@/lib/admin/activity"
import { formatGbp } from "@/lib/commerce/model"
import type { CommercialBillingException } from "@/lib/payments/commercial-exceptions"
import { Badge, EmptyState } from "../ui"

function exceptionLabel(kind: CommercialBillingException["kind"]): string {
  if (kind === "payment_needs_attention") return "Payment needs attention"
  if (kind === "cancellation_requested") return "Cancellation requested"
  if (kind === "cancellation_confirmed") return "Cancellation confirmed"
  if (kind === "subscription_ended") return "Subscription ended"
  if (kind === "service_suspended") return "Admission suspended"
  return "Reconciliation"
}

function exceptionDetail(row: CommercialBillingException): string {
  if (row.kind === "payment_needs_attention") {
    const cancellation = row.cancelAtPeriodEnd
      ? "The provider has also confirmed cancellation at period end."
      : row.requestedCancelAtPeriodEnd
        ? "A cancellation request is also recorded and is not yet confirmed by the provider."
        : "This is not a cancellation."
    return `The previous paid evidence is unchanged. ${cancellation} It does not suspend answering.`
  }
  if (row.kind === "cancellation_requested") {
    return "The customer request is recorded. The provider has not confirmed the end date. Paid access continues through the current period."
  }
  if (row.kind === "cancellation_confirmed") {
    const through = row.periodEnd ? ukDate(row.periodEnd) : "the recorded period end"
    return `The provider confirmed cancellation at period end. Paid access continues until ${through}.`
  }
  if (row.kind === "subscription_ended") return "The subscription has ended. This row does not start a refund."
  if (row.kind === "service_suspended") {
    const location = row.locationName ?? "this location"
    return `New admission is closed for ${location}. This control does not by itself stop a provider that is already answering. Recovery is a separate operator command.`
  }
  const count = row.deadLetterCount ?? 0
  return `${count} payment ${count === 1 ? "event" : "events"} could not be applied. Nothing was marked paid.`
}

export function CommercialExceptionsPanel({
  exceptions,
}: {
  exceptions: CommercialBillingException[]
}) {
  return <section className="panel" aria-labelledby="commercial-billing-exceptions">
    <h2 id="commercial-billing-exceptions">Telloya billing exceptions</h2>
    <p>Payment failure, cancellation, admission suspension, and payment events that could not be applied. Ordinary renewals are not listed here. This page cannot mark a payment paid, refund a charge, or cancel a provider subscription.</p>
    {!exceptions.length ? <EmptyState>No commercial billing exceptions.</EmptyState> : <div className="table-scroll" role="region" aria-label="Telloya billing exceptions" tabIndex={0}>
      <table>
        <thead><tr><th>Exception</th><th>Subscription</th><th>Amount</th><th>What to do</th></tr></thead>
        <tbody>{exceptions.map((row, index) => <tr key={`${row.kind}:${row.offerRef ?? "none"}:${row.locationName ?? index}`}>
          <td><Badge tone={row.kind === "payment_needs_attention" || row.kind === "reconciliation" ? "warning" : "neutral"}>{exceptionLabel(row.kind)}</Badge></td>
          <td>
            {row.offerRef ?? "Payment events"}
            {row.businessName ? <><br /><span className="muted">{row.businessName}</span></> : null}
            {row.state ? <><br /><span className="muted">{row.state}</span></> : null}
          </td>
          <td>{row.amountMinor != null ? `${formatGbp(row.amountMinor)} ${row.currency ?? ""}` : "—"}</td>
          <td>{exceptionDetail(row)}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>
}

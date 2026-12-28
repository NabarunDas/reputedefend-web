import Link from "next/link"
import { ukDate } from "@/lib/admin/activity"
import { isUuid } from "@/lib/records/model"
import { formatGbp, paymentModelLabel, serviceLabel } from "@/lib/commerce/model"
import { loadGuard } from "@/lib/guard/queries"
import { billingStateLabel } from "@/lib/guard/model"
import { paymentsEnabled } from "../../../../lib/payments/config"
import { loadMoney } from "@/lib/payments/queries"
import { loadCommercialBillingExceptions } from "@/lib/payments/commercial-exceptions"
import { CommercialExceptionsPanel } from "./commercial-exceptions"
import { obligationLabel } from "@/lib/payments/model"
import { loadSuccessFeeCaseOutcomes, loadSuccessVerification } from "@/lib/payments/success-fee-cases"
import { successFeeApprovalOffer } from "@/lib/payments/success-fee-offer"
import { Badge, EmptyState, Notice, PageHeader } from "../ui"
import { ApproveSuccessFeeForm, IssuePaymentActionForm } from "./forms"
import type { MoneyOrder } from "@/lib/payments/model"
import type { SuccessFeeCaseOutcome } from "@/lib/payments/success-fee-offer"

export const metadata = { title: "Money" }

function openInvoice(row: MoneyOrder): boolean {
  return !!row.obligationId
    && !!row.obligationState
    && !["PAID", "VOID"].includes(row.obligationState)
    && row.invoiceStatus !== "ISSUED"
    && row.invoiceStatus !== "PAID"
    && !row.receiptId
}

function MoneyOrderActions({
  row,
  outcomes,
  verified,
  paymentsOn,
}: {
  row: MoneyOrder
  outcomes: Map<string, SuccessFeeCaseOutcome> | null
  verified: Awaited<ReturnType<typeof loadSuccessVerification>>
  paymentsOn: boolean
}) {
  const approval = successFeeApprovalOffer(row, outcomes, verified?.ready.has(row.orderId) === true)
  return <>
    {paymentsOn && row.paymentModel === "UPFRONT" && row.obligationState !== "PAID" && <IssuePaymentActionForm serviceOrderId={row.orderId} version={row.version} operation="issue_guided_payment_action" label="Issue upfront payment action" />}
    {paymentsOn && row.paymentModel === "SUCCESS_FEE" && row.obligationState === "AUTHENTICATION_REQUIRED" && row.obligationId && <IssuePaymentActionForm serviceOrderId={row.orderId} version={row.version} operation="issue_recovery_action" label="Issue recovery action" obligationId={row.obligationId} />}
    {approval.kind === "approve" && <ApproveSuccessFeeForm serviceOrderId={row.orderId} version={row.version} evidence={row.acceptedEvidence} />}
    {approval.kind === "explain" && <Notice tone="blocked">{approval.message}</Notice>}
    {paymentsOn && row.paymentModel === "UPFRONT" && openInvoice(row) && <IssuePaymentActionForm serviceOrderId={row.orderId} version={row.version} operation="issue_invoice_fallback" label="Issue TEST-MODE hosted invoice fallback" obligationId={row.obligationId} />}
    {paymentsOn && row.paymentModel === "SUCCESS_FEE" && openInvoice(row) && <IssuePaymentActionForm serviceOrderId={row.orderId} version={row.version} operation="issue_invoice_fallback" label="Issue success-fee invoice" obligationId={row.obligationId} />}
    {row.invoiceStatus === "ISSUED" && <p>An invoice has been issued. That does not mark the obligation paid. Payment is confirmed only when the provider reports it.</p>}
    {row.receiptId && <p>Receipt recorded.</p>}
  </>
}

export default async function MoneyPage() {
  const [money, guard, commercialExceptions] = await Promise.all([loadMoney(), loadGuard(), loadCommercialBillingExceptions()])
  const [successFeeOutcomes, verified] = await Promise.all([
    loadSuccessFeeCaseOutcomes(money.orders),
    loadSuccessVerification(money.orders.map(row => row.orderId)),
  ])
  const paymentsOn = paymentsEnabled()
  return <section className="page">
    <PageHeader title="Money" description="Payment obligations, success-fee invoices and Guard subscriptions. A Managed success fee is not collected in advance and a saved card is not required. This page cannot mark a payment paid, mark a refund, force a success, change an amount, or override paid-through." />
    {!paymentsOn ? <Notice tone="blocked">Payment issue is switched off. Issue actions stay closed until the payments capability is enabled. Success-fee approval is a recorded decision, not a charge.</Notice> : null}
    <section className="panel">
      <h2 id="service-orders">Service orders</h2>
      {!money.orders.length ? <EmptyState>No accepted service orders.</EmptyState> : <div className="table-scroll" role="region" aria-label="Money" tabIndex={0}>
        <table>
          <thead><tr><th>Order</th><th>Amount</th><th>Model</th><th>Obligation</th><th>Setup</th><th>Next action</th></tr></thead>
          <tbody>{money.orders.map(row => <tr key={row.orderId}>
            <td>
              {row.orderRef}<br />
              <span className="muted">{serviceLabel(row.serviceCode)}</span>
              {row.caseId && isUuid(row.caseId) && <><br /><Link href={`/cases/${row.caseId}/commercial`}>Open case commercial and money</Link></>}
            </td>
            <td>{formatGbp(row.amountMinor)} {row.currency}</td>
            <td>{paymentModelLabel(row.paymentModel)}</td>
            <td><Badge tone={row.obligationState === "PAID" ? "success" : row.obligationState === "AUTHENTICATION_REQUIRED" ? "warning" : "neutral"}>{obligationLabel(row.obligationState)}</Badge></td>
            <td>{row.paymentModel === "SUCCESS_FEE" ? (row.setupReady ? "Optional method saved" : "Not required") : row.setupReady ? "Payment method saved" : row.consentId ? "Consent recorded" : "Not set up"}</td>
            <td><MoneyOrderActions row={row} outcomes={successFeeOutcomes} verified={verified} paymentsOn={paymentsOn} /></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
    <section className="panel">
      <h2 id="guard-subscriptions">Guard subscriptions</h2>
      <p>One Stripe subscription per location. Subscription active is not entitlement. Confirmed invoice payment sets paid-through.</p>
      {!(guard.subscriptions || []).length ? <EmptyState>No Guard subscriptions.</EmptyState> : <div className="table-scroll" role="region" aria-label="Guard subscriptions" tabIndex={0}>
        <table>
          <thead><tr><th>Location</th><th>Billing</th><th>Provider</th><th>Paid through</th><th>Exceptions</th></tr></thead>
          <tbody>{(guard.subscriptions || []).map(row => <tr key={row.id}>
            <td>{row.locationName}<br /><span className="muted">{row.businessName} · {row.customerName}</span></td>
            <td>
              <Badge>{billingStateLabel(row.billingState || "PENDING")}</Badge>
              <p className="muted">{formatGbp(row.amountMinor)} {row.currency} / month</p>
            </td>
            <td>
              <p>{row.lifecycleState} · Stripe {row.providerStatus}</p>
              {row.cancelAtPeriodEnd && <p>Scheduled cancellation</p>}
              {row.latestInvoiceFailure && <p>Failure {row.latestInvoiceFailure}</p>}
            </td>
            <td>
              {row.paidThroughAt ? <p>{ukDate(row.paidThroughAt)}</p> : <p className="muted">No confirmed invoice</p>}
              {row.currentPeriodEnd && <p className="muted">Renewal {ukDate(row.currentPeriodEnd)}</p>}
              {row.latestPaidInvoiceId && <p className="muted">Invoice {row.latestPaidInvoiceId}</p>}
            </td>
            <td>
              {row.refundStatus && <p>Refund {row.refundStatus}</p>}
              {row.disputeStatus && <p>Dispute {row.disputeStatus}</p>}
              {row.priceChangeStatus && <p>Price change {row.priceChangeStatus}</p>}
              {row.reconciliationOpen && <p>Reconciliation mismatch</p>}
            </td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
    {commercialExceptions ? <CommercialExceptionsPanel exceptions={commercialExceptions} /> : null}
  </section>
}

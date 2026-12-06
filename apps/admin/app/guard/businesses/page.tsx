import Link from "next/link"
import { ukDate } from "@/lib/admin/activity"
import { formatGbp } from "@/lib/commerce/model"
import { loadGuard } from "@/lib/guard/queries"
import { billingStateLabel, coverageStateLabel } from "@/lib/guard/model"
import { Badge, EmptyState, PageHeader } from "../../ui"
import {
  AcknowledgeExceptionForm, ApproveRefundForm, CoverageActionForm, CreateContinuationForm,
  IssuePermissionForm, IssuePriceChangeForm, IssueSubscriptionStartForm, RecordBaselineForm,
  RevokePermissionForm, SubscriptionActionForm,
} from "../forms"

export const metadata = { title: "Protected businesses" }

export default async function GuardBusinessesPage() {
  const guard = await loadGuard()
  return <section className="page">
    <Link className="back-link" href="/guard">Back to Relaunch Guard</Link>
    <PageHeader title="Protected businesses" description="Coverage and subscription commands stay on the location they belong to. Activation, permission and billing safeguards are unchanged. There is no Mark paid, Mark refunded, or override paid-through control." />
    <section className="panel">
      <h2>Coverages</h2>
      {!guard.coverages.length ? <EmptyState>No Guard coverages.</EmptyState> : <div className="table-scroll" role="region" aria-label="Guard coverages" tabIndex={0}>
        <table>
          <thead><tr><th>Location</th><th>Coverage</th><th>Billing</th><th>Readiness</th><th>Next action</th></tr></thead>
          <tbody>{guard.coverages.map(row => <tr key={row.id}>
            <td>{row.locationName}<br /><span className="muted">{row.businessName} · <Link href={`/records/client/${row.customerId}`}>{row.customerName}</Link></span></td>
            <td>
              <Badge tone={row.state === "ACTIVE" ? "success" : "neutral"}>{coverageStateLabel(row.state)}</Badge>
              <p className="muted">{row.coverageBasis === "INCLUDED" ? "Included recovery" : "Direct Guard"}</p>
              {row.activatedAt && <p>Activated {ukDate(row.activatedAt)}</p>}
              {row.includedStartAt && row.includedEndAt && <p>Included {ukDate(row.includedStartAt)} to {ukDate(row.includedEndAt)}</p>}
            </td>
            <td>
              <Badge tone={row.billingState === "CURRENT" || row.billingState === "NOT_REQUIRED" ? "success" : "warning"}>{billingStateLabel(row.billingState)}</Badge>
              {row.coverageBasis === "DIRECT_GUARD" && <p className="muted">Paid entitlement begins only after a confirmed recurring invoice. Subscription active is not enough. No Mark paid.</p>}
              {row.coverageBasis === "INCLUDED" && <p className="muted">Included 30 days never create a subscription or automatic charge.</p>}
            </td>
            <td>
              {row.readiness.readyToActivate ? <Badge tone="success">Ready to activate</Badge> : <Badge tone="warning">Blocked</Badge>}
              {!row.readiness.readyToActivate && <p className="muted">{(row.readiness.blockerCodes || []).join(", ") || "Not ready"}</p>}
              {row.exceptionId && <p>Open exception {row.exceptionStatus}</p>}
            </td>
            <td>
              {row.state !== "ENDED" && row.state !== "ACTIVE" && <>
                <IssuePermissionForm coverageId={row.id} />
                <RecordBaselineForm coverageId={row.id} version={row.version} />
                <CoverageActionForm coverageId={row.id} version={row.version} operation="assign_rota" label="Assign monitoring rota" />
                <CoverageActionForm coverageId={row.id} version={row.version} operation="activate" label="Activate Guard" />
                <CoverageActionForm coverageId={row.id} version={row.version} operation="record_activation_exception" label="Record activation exception" />
                <RevokePermissionForm coverageId={row.id} version={row.version} />
              </>}
              {row.exceptionId && <AcknowledgeExceptionForm exceptionId={row.exceptionId} />}
              {row.coverageBasis === "DIRECT_GUARD" && row.state !== "ENDED" && <IssueSubscriptionStartForm coverageId={row.id} />}
              {row.coverageBasis === "INCLUDED" && row.state !== "ENDED" && <CreateContinuationForm
                coverageId={row.id}
                orders={guard.guardOrders.filter(order => order.locationId === row.locationId)}
              />}
            </td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
    <section className="panel">
      <h2>Subscriptions</h2>
      <p>One Stripe subscription per location. Cancelling one location cannot change another. Checkout return and subscription active do not grant CURRENT entitlement.</p>
      {!(guard.subscriptions || []).length ? <EmptyState>No Guard subscriptions.</EmptyState> : <div className="table-scroll" role="region" aria-label="Guard subscriptions" tabIndex={0}>
        <table>
          <thead><tr><th>Location</th><th>Coverage / billing</th><th>Provider</th><th>Paid through</th><th>Exceptions</th><th>Next action</th></tr></thead>
          <tbody>{(guard.subscriptions || []).map(row => <tr key={row.id}>
            <td>{row.locationName}<br /><span className="muted">{row.businessName} · {row.customerName}</span></td>
            <td>
              <Badge>{row.coverageState || "No paid coverage yet"}</Badge>
              <p>{billingStateLabel(row.billingState || "PENDING")}</p>
              <p className="muted">{formatGbp(row.amountMinor)} {row.currency} / month</p>
            </td>
            <td>
              <p>{row.lifecycleState} · Stripe {row.providerStatus}</p>
              <p className="muted">{row.stripePriceId || "No mapped Price yet"}</p>
              {row.cancelAtPeriodEnd && <p>Scheduled cancellation</p>}
            </td>
            <td>
              {row.paidThroughAt ? <p>{ukDate(row.paidThroughAt)}</p> : <p className="muted">No confirmed invoice</p>}
              {row.currentPeriodEnd && <p className="muted">Period end {ukDate(row.currentPeriodEnd)}</p>}
              {row.latestPaidInvoiceId && <p className="muted">Invoice {row.latestPaidInvoiceId}</p>}
              {row.latestInvoiceFailure && <p>Failure {row.latestInvoiceFailure}</p>}
            </td>
            <td>
              {row.refundStatus && <p>Refund {row.refundStatus}</p>}
              {row.disputeStatus && <p>Dispute {row.disputeStatus} — urgent Finance work</p>}
              {row.priceChangeStatus && <p>Price change {row.priceChangeStatus}</p>}
              {row.reconciliationOpen && <p>Reconciliation mismatch</p>}
            </td>
            <td>
              {row.coverageId && <IssueSubscriptionStartForm coverageId={row.coverageId} />}
              {row.continuationId && !row.coverageId && <IssueSubscriptionStartForm continuationId={row.continuationId} />}
              <SubscriptionActionForm subscriptionId={row.id} version={row.version} operation="schedule_period_end_cancellation" label="Schedule period-end cancellation" />
              {row.cancelAtPeriodEnd && <SubscriptionActionForm subscriptionId={row.id} version={row.version} operation="undo_scheduled_cancellation" label="Undo scheduled cancellation" />}
              <SubscriptionActionForm subscriptionId={row.id} version={row.version} operation="request_immediate_cancellation" label="Request immediate cancellation review" requireReason />
              <SubscriptionActionForm subscriptionId={row.id} version={row.version} operation="approve_immediate_cancellation" label="Approve immediate cancellation" />
              <IssuePriceChangeForm subscriptionId={row.id} version={row.version} />
            </td>
          </tr>)}</tbody>
        </table>
      </div>}
      {(guard.adjustments || []).length > 0 && <div>
        <h3>Refund and credit review</h3>
        <p className="muted">No automatic pro-rata formula. Approve a specific integer amount after fresh authentication. A submitted refund is not succeeded.</p>
        {(guard.adjustments || []).map(adjustment => <div key={adjustment.id}>
          <p>{adjustment.kind} · {adjustment.status} · {formatGbp(adjustment.amountMinor)}</p>
          {adjustment.kind === "REFUND" && adjustment.status === "REQUESTED" && <ApproveRefundForm adjustmentId={adjustment.id} />}
        </div>)}
      </div>}
      {(guard.reminders || []).length > 0 && <div>
        <h3>Included reminder readiness</h3>
        <p className="muted">Reminder records are Admin-visible only. Delivery remains disabled, so no reminder email is sent.</p>
        {(guard.reminders || []).map(reminder => <p key={reminder.id}>Coverage {reminder.coverageId} · {reminder.offsetDays} days · due {ukDate(reminder.dueAt)}</p>)}
      </div>}
    </section>
  </section>
}

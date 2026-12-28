import type { JourneyActivationPanel } from "@/lib/case-journey/activation"
import { emptyPaymentRequestEmail, offerPaymentRequestSend, type PaymentRequestEmailView } from "@/lib/case-journey/payment-request-email"
import { orderStateLabel, paymentModelLabel } from "@/lib/commerce/model"
import { obligationLabel } from "@/lib/payments/model"
import { AuthorizationPanel } from "../authorization-forms"
import { ContinueAcceptedServiceForm } from "./continue-payment"
import { PaymentRequestForm } from "./payment-request-form"

/**
 * Guided and Managed activation on Step 7.
 * A new Guided acceptance queues one portal email. This step recovers an unpaid order that does not yet have that email.
 * Pack preparation and Google submission stay on later steps.
 */
export function ActivationPanel({
  caseId, version, panel, email = emptyPaymentRequestEmail, businessName, allowDevIsolated,
}: { caseId: string; version: number; panel: JourneyActivationPanel; email?: PaymentRequestEmailView; businessName?: string; allowDevIsolated?: boolean }) {
  const order = panel.order
  const next = panel.nextAction
  return <div className="guided-facts" data-activation={panel.headline}>
    <p>{panel.trackNote}</p>
    <p><strong>{panel.headline}.</strong> {panel.detail}</p>
    {order && <dl>
      <div><dt>Service order</dt><dd>{order.reference}</dd></div>
      <div><dt>Payment model</dt><dd>{paymentModelLabel(order.paymentModel)}</dd></div>
      {order.amountLabel && <div><dt>Amount</dt><dd>{order.amountLabel}</dd></div>}
      <div><dt>Order state</dt><dd>{orderStateLabel(order.orderState)}</dd></div>
      <div><dt>Obligation</dt><dd>{obligationLabel(order.obligationState)}</dd></div>
    </dl>}
    {next ? (
      <div className="activation-next" id="activation-next">
        <p><strong>Next action:</strong> {next.label}</p>
        <p>{next.detail}</p>
        <p><strong>Who must act.</strong> {next.who}</p>
        <p><a className="button" href={next.href}>{next.button}</a></p>
      </div>
    ) : <p><strong>Who must act.</strong> {panel.who}</p>}
    {panel.statusRecordNote ? <p className="muted">{panel.statusRecordNote}</p> : null}
    {panel.outstandingRequirements.length > 0 && (
      <ul>
        {panel.outstandingRequirements.map(item => <li key={item.label}><strong>{item.label}: {item.state}.</strong> {item.detail}</li>)}
      </ul>
    )}
    {panel.requirements.length > 0 && (
      <details>
        <summary>All activation requirements</summary>
        <ul>
          {panel.requirements.map(item => <li key={item.label}><strong>{item.label}: {item.state}.</strong> {item.detail}</li>)}
        </ul>
      </details>
    )}
    {panel.notices.map(notice => <p key={notice} className="notice">{notice}</p>)}
    {panel.continueToPayment && <ContinueAcceptedServiceForm caseId={caseId} version={version} label={panel.continueToPayment.label} />}
    {panel.paymentRequestStatus && <>
      <p>Payment status: outstanding. Stripe has not confirmed settlement, and a receipt is not stored. This step is not complete.</p>
      <p>Email status: {email.detail}</p>
      {panel.paymentRequest && offerPaymentRequestSend(email) && <PaymentRequestForm serviceOrderId={panel.paymentRequest.serviceOrderId} version={panel.paymentRequest.version} />}
    </>}
    {panel.track === "MANAGED" && <p>Email status: no upfront payment email is sent for a Managed success fee.</p>}
    {panel.authorization && <AuthorizationPanel
      caseId={caseId}
      data={panel.authorization}
      scope="activation"
      businessName={businessName}
      allowDevIsolated={allowDevIsolated}
      nowIso={new Date().toISOString()}
      recommendedKind={next?.id === "ISSUE_CASE_PERMISSION"
        ? "CASE_MANAGEMENT_PERMISSION"
        : next?.id === "ISSUE_SERVICE_AGREEMENT"
          ? "SERVICE_AGREEMENT"
          : undefined}
      waitingKind={next?.id === "WAIT_FOR_CASE_PERMISSION"
        ? "CASE_MANAGEMENT_PERMISSION"
        : next?.id === "WAIT_FOR_SERVICE_AGREEMENT"
          ? "SERVICE_AGREEMENT"
          : undefined}
    />}
    <p>Saving a link or recording manager access does not prepare a pack, submit anything to Google, or change the commercial agreement.</p>
  </div>
}

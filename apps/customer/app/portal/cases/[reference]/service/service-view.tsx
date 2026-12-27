"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { formatPortalDate } from "@/lib/portal/cases/model"
import { AgreementAcceptanceClosed, PaidServiceAgreementDocument } from "@/lib/commercial/agreement-document"
import { CustomerQuotation } from "@/lib/commercial/quotation"
import { QUOTATION_ACCEPTANCE } from "../../../../../../../lib/commercial/quotation-presentation"
import { acceptedQuotePaymentFacts, agreementStatusText, caseTypeFromServiceCode, moneyLabel, paymentFollowUp, quoteStatusText, trackLabel } from "@/lib/portal/service/model"
import type { AcceptedQuotePaymentFacts } from "@/lib/portal/service/model"
import { googleAccessSetupPending, presentGoogleAccess } from "@/lib/portal/service/google-access"
import type { CustomerCaseService, ServiceAction, ServiceAgreement, ServiceQuote } from "@/lib/portal/service/parse"
import type { PaymentOrder } from "@/lib/portal/payments/parse"
import type { WorkStage } from "@/lib/portal/cases/parse"
import styles from "../../../payments/transaction.module.css"

type Operation = "accept_quote" | "decline_quote" | "accept_agreement" | "decline_agreement" | "revoke_authorization"

const CONFIRMATION: Record<Operation, Record<string, boolean>> = {
  accept_quote: { accepted: true },
  decline_quote: { confirmed: true },
  accept_agreement: { accepted: true },
  decline_agreement: { confirmed: true },
  revoke_authorization: { confirmed: true },
}

const BUSINESS_PURPOSE = "I confirm that I am acting for the business named on this quotation and that I am authorised to bind it for the location on this quotation."
const MANAGED_FEE = "I acknowledge that the Managed success fee is payable only after documented success, within 14 calendar days of the invoice. No card is charged automatically and the fee is not collected before that documented success."
const GUARD_FEE = "I authorise monthly billing for Relaunch Guard for this exact location at the accepted monthly amount until cancelled under the agreed cancellation terms. This consent covers only this location and this accepted price. Opening a link or verifying a one-time code is not acceptance."

function actionFor(actions: ServiceAction[], kind: ServiceAction["kind"], target?: ServiceAction["target"]) {
  return actions.find(item => item.kind === kind && (kind !== "revocation" || item.target === target)) ?? null
}

export function ServiceUnavailable() {
  return (
    <div className="service-page state-panel">
      <h1>We couldn&apos;t load service details</h1>
      <p>Refresh the page and try again. If the problem continues, contact ProfileRelaunch.</p>
      <p className="case-back"><a href="/portal/cases">Back to cases</a></p>
    </div>
  )
}

const HISTORICAL_ACTIVATION: ReadonlySet<WorkStage> = new Set([
  "READY_TO_SUBMIT", "SUBMITTED", "WAITING_GOOGLE", "OWNER_ACTION", "FURTHER_REVIEW", "OUTCOME_REVIEW", "FINISHED",
])

function setupDone(status: ServiceAgreement["status"] | undefined): boolean {
  return status === "accepted"
}

function setupPending(status: ServiceAgreement["status"] | undefined, pending: string, label: string): string {
  if (status === "declined") return `${label} declined`
  if (status === "revoked") return `${label} revoked`
  if (status === "unavailable") return `${label} unavailable`
  return pending
}

export function ServiceView({
  service,
  workStage = null,
  paymentOrder = null,
  paymentsLoaded = false,
}: {
  service: CustomerCaseService
  workStage?: WorkStage | null
  paymentOrder?: PaymentOrder | null
  paymentsLoaded?: boolean
}) {
  const router = useRouter()
  const item = service.case
  const track = trackLabel(item.serviceTrack, caseTypeFromServiceCode(service.quote?.serviceCode))
  const [busy, setBusy] = useState<Operation | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [permissionAgreed, setPermissionAgreed] = useState(false)
  const [purposeAgreed, setPurposeAgreed] = useState(false)
  const [termsAgreed, setTermsAgreed] = useState(false)
  const [feeAgreed, setFeeAgreed] = useState(false)
  const keys = useRef<Record<string, string>>({})

  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "")
    if (!hash) return
    const node = document.getElementById(hash)
    if (!(node instanceof HTMLElement)) return
    node.scrollIntoView({ block: "start" })
    node.focus({ preventScroll: true })
  }, [])

  async function submit(operation: Operation, selector: string, confirmation?: Record<string, unknown>) {
    if (busy) return
    setBusy(operation)
    setNotice(null)
    const slot = `${operation}:${selector}`
    const requestKey = keys.current[slot] ?? crypto.randomUUID()
    keys.current[slot] = requestKey
    try {
      const response = await fetch("/api/portal/service", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": requestKey,
        },
        body: JSON.stringify({
          reference: item.reference,
          selector,
          operation,
          confirmation: confirmation ?? CONFIRMATION[operation],
        }),
      })
      const payload = await response.json().catch(() => null) as { message?: string; status?: string } | null
      if (response.ok && payload?.status === "success") {
        delete keys.current[slot]
        setOpen(null)
        setAgreed(false)
        setPermissionAgreed(false)
        setPurposeAgreed(false)
        setTermsAgreed(false)
        setFeeAgreed(false)
        router.refresh()
        return
      }
      setNotice(typeof payload?.message === "string" ? payload.message : "We couldn't complete that step. Please try again shortly.")
    } catch {
      setNotice("We couldn't complete that step. Please try again shortly.")
    } finally {
      setBusy(null)
    }
  }

  const quoteAction = actionFor(service.actions, "quote")
  const agreementAction = actionFor(service.actions, "service_agreement")
  const permissionAction = actionFor(service.actions, "case_permission")
  const agreementRevoke = actionFor(service.actions, "revocation", "service_agreement")
  const permissionRevoke = actionFor(service.actions, "revocation", "case_permission")
  const quoteAccepted = service.quote?.status === "accepted"
  const agreementAccepted = setupDone(service.serviceAgreement?.status)
  const permissionAccepted = setupDone(service.casePermission?.status)
  const managed = item.serviceTrack === "MANAGED"
  const historicalActivation = managed && workStage != null && HISTORICAL_ACTIVATION.has(workStage)
  const google = presentGoogleAccess({
    serviceTrack: item.serviceTrack,
    loaded: true,
    locationName: item.locationName,
    permissionRecorded: Boolean(service.casePermission),
    historicalActivation,
    google: service.googleAccess,
  })
  const outstandingKind = !quoteAccepted
    ? null
    : agreementAction ? "agreement" : permissionAction ? "permission" : null

  const quoteSection = (
    <QuoteSection
      reference={item.reference}
      businessName={item.businessName}
      locationName={item.locationName}
      quote={service.quote}
      compact={Boolean(quoteAccepted)}
      paymentFacts={service.quote ? acceptedQuotePaymentFacts(service.quote, paymentOrder, paymentsLoaded) : null}
      action={quoteAction}
      busy={busy}
      open={open}
      setOpen={setOpen}
      purposeAgreed={purposeAgreed}
      termsAgreed={termsAgreed}
      feeAgreed={feeAgreed}
      setPurposeAgreed={setPurposeAgreed}
      setTermsAgreed={setTermsAgreed}
      setFeeAgreed={setFeeAgreed}
      onSubmit={submit}
    />
  )
  const agreementSection = (
    <AgreementSection
      heading="Service agreement"
      headingId="agreement-heading"
      sectionId="agreement"
      kind="agreement"
      item={service.serviceAgreement}
      empty="Not issued yet. ProfileRelaunch will send this when it is needed."
      acceptLabel="I have read and agree to this Service Agreement."
      agreed={agreed}
      setAgreed={setAgreed}
      action={agreementAction}
      revoke={agreementRevoke}
      busy={busy}
      open={open}
      setOpen={setOpen}
      onSubmit={submit}
      declineEffect="Declining this Service Agreement means you do not agree to it. It does not cancel a service order."
      revokeLabel="Withdraw this agreement"
      revokeEffect="Withdrawing this Service Agreement means it is no longer in effect. It does not cancel a service order."
    />
  )
  const permissionSection = (
    <AgreementSection
      heading="Case management permission"
      headingId="permission-heading"
      sectionId="permission"
      kind="permission"
      item={service.casePermission}
      empty="Not issued yet. No action is required from you until it is."
      acceptLabel="I have read and agree to this case management permission."
      agreed={permissionAgreed}
      setAgreed={setPermissionAgreed}
      action={permissionAction}
      revoke={permissionRevoke}
      busy={busy}
      open={open}
      setOpen={setOpen}
      onSubmit={submit}
      declineEffect="Declining this permission means ProfileRelaunch will not use it. It does not cancel a service order."
      revokeLabel="Withdraw this permission"
      revokeEffect="Withdrawing this permission stops ProfileRelaunch using it. It does not cancel a service order."
    />
  )

  return (
    <div className={`service-page ${styles.page}`}>
      <nav className="case-breadcrumb" aria-label="Breadcrumb">
        <ol>
          <li><a href="/portal/cases">Cases</a></li>
          <li><a href={`/portal/cases/${item.reference}`}>{item.reference}</a></li>
          <li aria-current="page">Service and permissions</li>
        </ol>
      </nav>
      <header className={styles.summary}>
        <div className={styles.summaryHead}>
          <div>
            <p className={styles.kicker}>Service</p>
            <h1>Service and permissions</h1>
          </div>
          {track ? <p className={`${styles.status} ${styles.good}`}>{track}</p> : null}
        </div>
        <dl className={styles.facts}>
          <div>
            <dt>Case</dt>
            <dd className="case-ref">{item.reference}</dd>
          </div>
          <div>
            <dt>Business</dt>
            <dd className="case-business">{item.businessName}</dd>
          </div>
          {item.locationName ? (
            <div>
              <dt>Location</dt>
              <dd className="case-location">{item.locationName}</dd>
            </div>
          ) : null}
        </dl>
      </header>
      {notice ? <p className="service-notice" role="alert">{notice}</p> : null}

      {quoteAccepted ? (
        <section className="service-setup" aria-labelledby="setup-heading">
          <h2 id="setup-heading">Service setup</h2>
          <p>The selected service arrangement is the commercial decision you accepted. It is not an activated service, Google Manager access, or case-management permission.</p>
          <ol className="service-setup-list">
            <SetupItem done label="Quotation accepted" />
            {managed ? (
              <>
                <SetupItem
                  done={agreementAccepted}
                  current={Boolean(agreementAction)}
                  label="Service agreement accepted"
                  pending={setupPending(service.serviceAgreement?.status, "Service agreement still required — this is a separate operational agreement, not the quotation wording you already accepted", "Service agreement")}
                />
                <SetupItem
                  done={permissionAccepted}
                  current={Boolean(!agreementAction && permissionAction)}
                  label="Case-management permission accepted"
                  pending={setupPending(service.casePermission?.status, "Case-management permission still required", "Case-management permission")}
                />
                <SetupItem
                  done={google === "verified"}
                  label="Google Manager access verified"
                  pending={googleAccessSetupPending(google)}
                />
                <SetupItem
                  done={false}
                  label="Service activation"
                  pending={historicalActivation
                    ? "Historical service activation recorded — this is not current Google access"
                    : "Not activated yet"}
                />
              </>
            ) : null}
          </ol>
        </section>
      ) : null}

      {outstandingKind === "agreement" ? agreementSection : null}
      {outstandingKind === "permission" ? permissionSection : null}
      {quoteSection}
      {outstandingKind !== "agreement" ? agreementSection : null}
      {outstandingKind !== "permission" ? permissionSection : null}
    </div>
  )
}

function SetupItem({
  done,
  current = false,
  label,
  pending,
}: {
  done: boolean
  current?: boolean
  label: string
  pending?: string
}) {
  const state = done ? "completed" : current ? "current" : "pending"
  const text = done ? label : pending ?? label
  const status = done ? "Completed" : current ? "Current" : "Pending"
  return (
    <li className={`service-setup-item is-${state}`}>
      <span className="service-setup-mark" aria-hidden="true">{done ? "✓" : current ? "●" : "○"}</span>
      <span>
        {text}
        <span className="sr-only"> {status}</span>
      </span>
    </li>
  )
}

function QuoteSection({
  reference, businessName, locationName, quote, compact = false, paymentFacts = null, action, busy, open, setOpen, purposeAgreed, termsAgreed, feeAgreed,
  setPurposeAgreed, setTermsAgreed, setFeeAgreed, onSubmit,
}: {
  reference: string
  businessName: string
  locationName: string | null
  quote: ServiceQuote | null
  compact?: boolean
  paymentFacts?: AcceptedQuotePaymentFacts | null
  action: ServiceAction | null
  busy: Operation | null
  open: string | null
  setOpen: (value: string | null) => void
  purposeAgreed: boolean
  termsAgreed: boolean
  feeAgreed: boolean
  setPurposeAgreed: (value: boolean) => void
  setTermsAgreed: (value: boolean) => void
  setFeeAgreed: (value: boolean) => void
  onSubmit: (operation: Operation, selector: string, confirmation?: Record<string, unknown>) => void
}) {
  return (
    <section id="quote" tabIndex={-1} className="service-section" aria-labelledby="quote-heading">
      <h2 id="quote-heading">Your quotation</h2>
      {!quote ? <p>There isn&apos;t a quote for this case yet.</p> : (
        <>
          <p className={`${styles.status} ${quoteTone(quote.status)}`}>{quoteBadge(quote.status)}</p>
          <p>{quoteStatusText(quote)}</p>
          {compact && quote.status === "accepted" ? (
            <>
            <dl className="accepted-quote-facts">
              <div><dt>Selected service arrangement</dt><dd>{quote.serviceName}</dd></div>
              <div><dt>Agreed price</dt><dd>{moneyLabel(quote.totalAmountMinor, quote.currency)}</dd></div>
              {paymentFacts?.amountDueLabel && paymentFacts.amountDueValue ? (
                <div><dt>{paymentFacts.amountDueLabel}</dt><dd>{paymentFacts.amountDueValue}</dd></div>
              ) : null}
              {paymentFacts?.paymentDue ? (
                <div><dt>Payment due</dt><dd>{paymentFacts.paymentDue}</dd></div>
              ) : null}
              {paymentFacts?.paymentsUnknown ? (
                <div>
                  <dt>Payment status</dt>
                  <dd>
                    See{" "}
                    <a href={`/portal/cases/${reference}/payments`}>Payments</a>
                    {" "}for the current amount due.
                  </dd>
                </div>
              ) : null}
              {paymentFacts?.conditional ? (
                <div><dt>Conditional payment</dt><dd>{paymentFacts.conditional}</dd></div>
              ) : null}
              <div><dt>Acceptance</dt><dd>{quote.acceptedAt ? `Accepted on ${formatPortalDate(quote.acceptedAt)}` : "Accepted"}</dd></div>
            </dl>
            <details className="accepted-quote-summary">
              <summary>Accepted quotation — open the full wording</summary>
              <CustomerQuotation
            businessName={businessName}
            locationName={locationName}
            caseReference={reference}
            quoteReference={quote.reference}
            orderReference={quote.orderReference}
            serviceName={quote.serviceName}
            serviceCode={quote.serviceCode}
            paymentModel={quote.paymentModel}
            scope={quote.scope}
            exclusions={quote.exclusions}
            successDefinition={quote.successDefinition}
            paymentTiming={quote.paymentTiming}
            termsReference={quote.termsReference}
            standardAmountMinor={quote.standardAmountMinor}
            discountAmountMinor={quote.discountAmountMinor}
            quotedAmountMinor={quote.quotedAmountMinor}
            taxBehaviour={quote.taxBehaviour}
            taxAmountMinor={quote.taxAmountMinor}
            totalAmountMinor={quote.totalAmountMinor}
            currency={quote.currency}
            validUntilLabel={formatPortalDate(quote.validUntil)}
            validUntilIso={quote.validUntil}
            sectionHeading="h3"
          />
            </details>
            </>
          ) : (
          <CustomerQuotation
            businessName={businessName}
            locationName={locationName}
            caseReference={reference}
            quoteReference={quote.reference}
            orderReference={quote.orderReference}
            serviceName={quote.serviceName}
            serviceCode={quote.serviceCode}
            paymentModel={quote.paymentModel}
            scope={quote.scope}
            exclusions={quote.exclusions}
            successDefinition={quote.successDefinition}
            paymentTiming={quote.paymentTiming}
            termsReference={quote.termsReference}
            standardAmountMinor={quote.standardAmountMinor}
            discountAmountMinor={quote.discountAmountMinor}
            quotedAmountMinor={quote.quotedAmountMinor}
            taxBehaviour={quote.taxBehaviour}
            taxAmountMinor={quote.taxAmountMinor}
            totalAmountMinor={quote.totalAmountMinor}
            currency={quote.currency}
            validUntilLabel={formatPortalDate(quote.validUntil)}
            validUntilIso={quote.validUntil}
            sectionHeading="h3"
          />
          )}
          {quote.status === "offered" || quote.status === "accepted" ? (
            <p className="portal-actions">
              <a className="portal-button" href={`/portal/cases/${reference}/quotation`}>View quotation</a>
              <a className="portal-button secondary" href={`/api/portal/service/quotation?reference=${reference}`}>Download quotation PDF</a>
            </p>
          ) : null}
          {agreementReady(quote) ? (
            quote.status === "accepted" ? (
              <details className="quotation-agreement">
                <summary>Full paid-service agreement already accepted with this quotation</summary>
                <PaidServiceAgreementDocument
                  version={quote.commercialAgreementVersion}
                  hash={quote.commercialAgreementHash}
                  body={quote.commercialAgreementBody}
                  heading="h3"
                />
              </details>
            ) : (
              <PaidServiceAgreementDocument
                version={quote.commercialAgreementVersion}
                hash={quote.commercialAgreementHash}
                body={quote.commercialAgreementBody}
                heading="h3"
              />
            )
          ) : null}
          {quote.paymentNext ? (
            <p className={styles.next}>
              {paymentFollowUp(quote.paymentNext, quote.serviceCode)}{" "}
              <a href={`/portal/cases/${reference}/payments`}>Open payments for {reference}</a>
            </p>
          ) : quote.status === "offered" ? (
            <p className={styles.next}>Read the quotation and the agreement, then accept or decline. Accepting records your decision. It does not take a payment from this page.</p>
          ) : quote.status === "declined" ? (
            <p className={styles.next}>A declined quotation does not continue. ProfileRelaunch would need to send a new quotation if you want to go ahead.</p>
          ) : quote.status === "expired" ? (
            <p className={styles.next}>This quotation can no longer be accepted. Contact ProfileRelaunch if you still want to continue.</p>
          ) : null}
          {quote.canAccept && action && agreementReady(quote) ? (
            <div className="service-confirm">
              {open === "accept-quote" && agreementReady(quote) ? (
                  <BoundQuoteAcceptance
                    quote={quote}
                    busy={busy !== null}
                    purposeAgreed={purposeAgreed}
                    termsAgreed={termsAgreed}
                    feeAgreed={feeAgreed}
                    onPurpose={setPurposeAgreed}
                    onTerms={setTermsAgreed}
                    onFee={setFeeAgreed}
                    onBack={() => setOpen(null)}
                    onAccept={() => onSubmit("accept_quote", action.selector, {
                      accepted: true,
                      businessPurpose: { accepted: true },
                      terms: { accepted: true, version: quote.commercialAgreementVersion, hash: quote.commercialAgreementHash },
                      feeBasis: feeBasisFor(quote),
                    })}
                  />
              ) : (
                <button type="button" disabled={busy !== null} onClick={() => setOpen("accept-quote")}>Accept this quote</button>
              )}
            </div>
          ) : quote.commercialAgreementVersion && quote.commercialAgreementHash && !agreementReady(quote) ? (
            <AgreementAcceptanceClosed />
          ) : quote.canAccept && action ? (
            <div className="service-confirm">
              {open === "accept-quote" ? (
                <>
                  <p>Accepting this quote confirms the service and amount shown above.</p>
                  <div className="button-row">
                    <button type="button" disabled={busy !== null} onClick={() => onSubmit("accept_quote", action.selector)}>
                      {busy === "accept_quote" ? "Accepting quote" : "Confirm acceptance"}
                    </button>
                    <button type="button" className="secondary" disabled={busy !== null} onClick={() => setOpen(null)}>Back</button>
                  </div>
                </>
              ) : (
                <button type="button" disabled={busy !== null} onClick={() => setOpen("accept-quote")}>Accept this quote</button>
              )}
            </div>
          ) : null}
          {action && quote.status === "offered" ? (
            <div className="service-confirm">
              {open === "decline-quote" ? (
                <>
                  <p>Declining this quote means it will not go ahead. ProfileRelaunch would need to send a new quote if you want to continue.</p>
                  <div className="button-row">
                    <button type="button" className="secondary" disabled={busy !== null} onClick={() => onSubmit("decline_quote", action.selector)}>
                      {busy === "decline_quote" ? "Declining quote" : "Confirm decline"}
                    </button>
                    <button type="button" className="secondary" disabled={busy !== null} onClick={() => setOpen(null)}>Back</button>
                  </div>
                </>
              ) : (
                <button type="button" className="secondary" disabled={busy !== null} onClick={() => setOpen("decline-quote")}>Decline this quote</button>
              )}
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}

function AgreementSection({
  heading, headingId, sectionId, kind, item, empty, acceptLabel, agreed, setAgreed, action, revoke, busy, open, setOpen, onSubmit,   declineEffect, revokeLabel, revokeEffect,
}: {
  heading: string
  headingId: string
  sectionId: string
  kind: "agreement" | "permission"
  item: ServiceAgreement | null
  empty: string
  acceptLabel: string
  agreed: boolean
  setAgreed: (value: boolean) => void
  action: ServiceAction | null
  revoke: ServiceAction | null
  busy: Operation | null
  open: string | null
  setOpen: (value: string | null) => void
  onSubmit: (operation: Operation, selector: string) => void
  declineEffect: string
  revokeLabel: string
  revokeEffect: string
}) {
  const acceptKey = kind === "agreement" ? "accept-agreement" : "accept-permission"
  const declineKey = kind === "agreement" ? "decline-agreement" : "decline-permission"
  const revokeKey = kind === "agreement" ? "revoke-agreement" : "revoke-permission"
  const checkboxId = kind === "agreement" ? "agree-service" : "agree-permission"
  const compactAccepted = item?.status === "accepted" && !item.canAccept && !item.canDecline
  return (
    <section id={sectionId} tabIndex={-1} className="service-section" aria-labelledby={headingId}>
      <h2 id={headingId}>{heading}</h2>
      {!item ? <p>{empty}</p> : (
        <>
          <p className={`${styles.status} ${agreementTone(item.status)}`}>{agreementBadge(kind, item.status)}</p>
          <p>{agreementStatusText(kind, item)}</p>
          <p className="service-version">Version {item.versionNumber}</p>
          {compactAccepted ? (
            <details className="accepted-quote-summary">
              <summary>{item.title} — open the full wording</summary>
              <p className={`service-prose ${styles.prose}`}>{item.body}</p>
              <h3>Scope</h3>
              <p className="service-prose">{item.scope}</p>
            </details>
          ) : (
            <>
              <h3>{item.title}</h3>
              <p className={`service-prose ${styles.prose}`}>{item.body}</p>
              <h3>Scope</h3>
              <p className="service-prose">{item.scope}</p>
            </>
          )}
          {item.canAccept && action ? (
            <form className="service-confirm" onSubmit={event => { event.preventDefault(); if (agreed) onSubmit("accept_agreement", action.selector) }}>
              <label className="service-check" htmlFor={checkboxId}>
                <input id={checkboxId} type="checkbox" checked={agreed} onChange={event => setAgreed(event.target.checked)} />
                <span>{acceptLabel}</span>
              </label>
              {open === acceptKey ? (
                <div className="button-row">
                  <button type="submit" disabled={!agreed || busy !== null}>
                    {busy === "accept_agreement" ? "Saving your confirmation" : "Confirm acceptance"}
                  </button>
                  <button type="button" className="secondary" disabled={busy !== null} onClick={() => setOpen(null)}>Back</button>
                </div>
              ) : (
                <button type="button" disabled={!agreed || busy !== null} onClick={() => setOpen(acceptKey)}>
                  {kind === "agreement" ? "Continue with the Service Agreement" : "Continue with this permission"}
                </button>
              )}
            </form>
          ) : null}
          {item.canDecline && action ? (
            <div className="service-confirm">
              {open === declineKey ? (
                <>
                  <p>{declineEffect}</p>
                  <div className="button-row">
                    <button type="button" className="secondary" disabled={busy !== null} onClick={() => onSubmit("decline_agreement", action.selector)}>
                      {busy === "decline_agreement" ? "Saving your decision" : "Confirm decline"}
                    </button>
                    <button type="button" className="secondary" disabled={busy !== null} onClick={() => setOpen(null)}>Back</button>
                  </div>
                </>
              ) : (
                <button type="button" className="secondary" disabled={busy !== null} onClick={() => setOpen(declineKey)}>Decline</button>
              )}
            </div>
          ) : null}
          {revoke ? (
            <div className="service-confirm">
              {open === revokeKey ? (
                <>
                  <p>{revokeEffect}</p>
                  <div className="button-row">
                    <button type="button" className="secondary" disabled={busy !== null} onClick={() => onSubmit("revoke_authorization", revoke.selector)}>
                      {busy === "revoke_authorization" ? "Withdrawing permission" : "Confirm withdrawal"}
                    </button>
                    <button type="button" className="secondary" disabled={busy !== null} onClick={() => setOpen(null)}>Back</button>
                  </div>
                </>
              ) : (
                <button type="button" className="secondary" disabled={busy !== null} onClick={() => setOpen(revokeKey)}>{revokeLabel}</button>
              )}
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}

function quoteBadge(status: ServiceQuote["status"]): string {
  if (status === "offered") return "Pending your decision"
  if (status === "accepted") return "Accepted"
  if (status === "declined") return "Declined"
  if (status === "expired") return "Expired"
  return "No longer available"
}

function quoteTone(status: ServiceQuote["status"]): string {
  if (status === "accepted") return styles.good
  if (status === "offered") return styles.pending
  if (status === "declined" || status === "expired") return styles.problem
  return styles.quiet
}

function agreementBadge(kind: "agreement" | "permission", status: ServiceAgreement["status"]): string {
  const noun = kind === "agreement" ? "Agreement" : "Permission"
  if (status === "review") return `${noun} pending`
  if (status === "accepted") return `${noun} accepted`
  if (status === "declined") return `${noun} declined`
  if (status === "revoked") return `${noun} withdrawn`
  if (status === "review_required") return "Needs review"
  return "Not available"
}

function agreementTone(status: ServiceAgreement["status"]): string {
  if (status === "accepted") return styles.good
  if (status === "review" || status === "review_required") return styles.pending
  if (status === "declined" || status === "revoked") return styles.problem
  return styles.quiet
}

function agreementReady(quote: ServiceQuote): quote is ServiceQuote & {
  commercialAgreementVersion: string
  commercialAgreementHash: string
  commercialAgreementBody: string
} {
  return quote.commercialAgreementReady
    && quote.commercialAgreementVersion !== null
    && quote.commercialAgreementHash !== null
    && quote.commercialAgreementBody !== null
}

function feeBasisFor(quote: ServiceQuote) {
  if (quote.paymentModel === "SUCCESS_FEE") return { accepted: true, kind: "MANAGED_CONTINGENT_SUCCESS_FEE_V1" }
  if (quote.paymentModel === "RECURRING_MONTHLY") {
    return { accepted: true, kind: "GUARD_RECURRING_CONSENT_V1", amountMinor: quote.totalAmountMinor }
  }
  return null
}

function BoundQuoteAcceptance({
  quote, busy, purposeAgreed, termsAgreed, feeAgreed, onPurpose, onTerms, onFee, onBack, onAccept,
}: {
  quote: ServiceQuote
  busy: boolean
  purposeAgreed: boolean
  termsAgreed: boolean
  feeAgreed: boolean
  onPurpose: (value: boolean) => void
  onTerms: (value: boolean) => void
  onFee: (value: boolean) => void
  onBack: () => void
  onAccept: () => void
}) {
  const feeLabel = quote.paymentModel === "SUCCESS_FEE" ? MANAGED_FEE : quote.paymentModel === "RECURRING_MONTHLY" ? GUARD_FEE : null
  const ready = purposeAgreed && termsAgreed && (feeLabel === null || feeAgreed)
  return (
    <>
      <p>Each acknowledgement starts unchecked. Accepting records this quotation together with the agreement shown above.</p>
      <label className="checkbox">
        <input type="checkbox" checked={purposeAgreed} onChange={event => onPurpose(event.target.checked)} />
        {BUSINESS_PURPOSE}
      </label>
      <label className="checkbox">
        <input type="checkbox" checked={termsAgreed} onChange={event => onTerms(event.target.checked)} />
        {QUOTATION_ACCEPTANCE}
      </label>
      {feeLabel ? (
        <label className="checkbox">
          <input type="checkbox" checked={feeAgreed} onChange={event => onFee(event.target.checked)} />
          {feeLabel}
        </label>
      ) : null}
      <div className="button-row">
        <button type="button" disabled={busy || !ready} onClick={onAccept}>Confirm acceptance</button>
        <button type="button" className="secondary" disabled={busy} onClick={onBack}>Back</button>
      </div>
    </>
  )
}

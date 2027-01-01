import type { CommercialPaymentConfirmation } from "@/lib/portal/payments/commercial-confirmation"
import type { HandoverSubscription } from "@/lib/portal/onboarding/handover"
import type { SetupAssistanceView, SetupConsultationView } from "@/lib/portal/onboarding/setup-assistance-model"
import {
  presentSetupCentre,
  SETUP_CONTACT_SUPPORT_HREF,
  type SetupAssistanceInput,
  type SetupCentreModel,
  type SetupCentrePlanInput,
  type SetupMilestoneState,
  type SetupPrimaryAction,
  type SetupQuestionnaireInput,
  type SetupPreferenceReviewInput,
  type ConnectionPosture,
  type SetupReceptionistReviewInput,
} from "@/lib/portal/onboarding/setup-centre"
import { StateBanner, SupportLinks } from "@/components/portal-ui"
import { CallForwardingHelpCard } from "../../telloya/call-forwarding-help-card"
import { CopyForwardingNumber } from "./copy-number"
import { QuestionnaireIntro } from "./questionnaire-intro"

const milestoneStateLabel: Record<SetupMilestoneState, string> = {
  complete: "Complete",
  current: "Next",
  upcoming: "Upcoming",
  waiting_customer: "Waiting for you",
  waiting_telloya: "Waiting for Telloya",
}

export function HandoverUnavailable() {
  return (
    <div className="setup-centre">
      <h1>Setup Centre</h1>
      <StateBanner tone="pending">
        We couldn&apos;t load service setup just now. This does not say whether a payment was recorded. Do not start another payment.
      </StateBanner>
      <p className="setup-centre-actions">
        <a className="portal-button" href="/portal/onboarding/setup">Try again</a>
      </p>
      <SupportLinks contactHref={SETUP_CONTACT_SUPPORT_HREF} backHref="/portal/products" backLabel="Back to My Products" />
    </div>
  )
}

function SetupHero({ model, contactName }: { model: SetupCentreModel; contactName: string | null }) {
  if (model.heroMode === "pending_payment") {
    return (
      <header className="setup-centre-plain-hero setup-centre-span">
        <p className="setup-centre-kicker">{model.product} setup</p>
        <h1>Setup Centre</h1>
        <p className="lead">
          This page shows whether payment has been confirmed and which setup steps are still planned.
          It does not buy a number, configure an assistant, or activate a service.
        </p>
      </header>
    )
  }
  if (model.operationalStatus === "suspended") {
    return (
      <header className="ty-pagehead setup-centre-span">
        <div>
          <p className="ty-eyebrow">{model.businessName} · {model.payment.planLabel}</p>
          <h1>Your setup and connection history</h1>
          <p className="ty-sub">
            {model.showQuestionnaireIntro
              ? "Your service is suspended. You can review your submitted setup details and contact us for help."
              : "Your service is suspended. You can contact us for help."}
          </p>
        </div>
        <p className="ty-pill ty-wait">{model.nextActionLabel}</p>
      </header>
    )
  }
  const named = contactName?.trim()
  const waiting = model.nextActionLabel === "Waiting for Telloya"
  const telephoneOutstanding = waiting
    || model.nextActionLabel === "Telephone connection"
    || model.nextActionLabel === "Connection assistance"
    || model.nextActionLabel === "Awaiting verification"
  const status = model.heroMode === "active"
    ? "Your Telloya service is active. Setup history stays here for reference."
    : telephoneOutstanding
      ? "Your receptionist is ready. Telephone connection is still outstanding."
      : model.heroMode === "welcome"
        ? "The receptionist is not answering calls yet."
        : "Setup is underway."
  return (
    <header className="ty-pagehead setup-centre-span">
      <div>
        <p className="ty-eyebrow">{model.businessName} · {model.payment.planLabel}</p>
        <h1>{waiting ? "You're nearly ready!" : named ? `Welcome, ${named}` : "Welcome"}</h1>
        <p className="ty-sub">{status}</p>
      </div>
      <p className={model.heroMode === "active" ? "ty-pill" : "ty-pill ty-wait"}>{model.nextActionLabel}</p>
    </header>
  )
}

function PaymentSummary({ model }: { model: SetupCentreModel }) {
  const { payment } = model
  return (
    <section className="ty-card setup-centre-payment" aria-labelledby="setup-payment-heading">
      <div className="ty-card-title">
        <h2>Your subscription</h2>
        <p className="ty-pill">{payment.statusLabel}</p>
        <h2 id="setup-payment-heading" className="ty-sr">{payment.statusLabel}</h2>
      </div>
      {payment.confirmedAtLabel ? (
        <p className="ty-fine">Confirmed in your account {payment.confirmedAtLabel}</p>
      ) : null}
      <dl className="setup-centre-payment-facts">
        <div>
          <dt>Business</dt>
          <dd>
            {payment.businessName}
            {payment.locationLabel ? (
              <span className="setup-centre-payment-location">{payment.locationLabel}</span>
            ) : null}
          </dd>
        </div>
        <div>
          <dt>Plan</dt>
          <dd>{payment.planLabel}</dd>
        </div>
        {payment.amountLabel ? (
          <div>
            <dt>Amount received</dt>
            <dd>{payment.amountLabel}{payment.cadenceLabel ? ` · ${payment.cadenceLabel}` : ""}</dd>
          </div>
        ) : null}
        <div>
          <dt>Reference</dt>
          <dd>{payment.reference}</dd>
        </div>
        {payment.periodLabel ? (
          <div>
            <dt>Billing period</dt>
            <dd>{payment.periodLabel}</dd>
          </div>
        ) : null}
      </dl>
      {payment.receiptHref ? (
        <p className="setup-centre-payment-actions">
          <a className="portal-button secondary" href={payment.receiptHref}>View receipt</a>
        </p>
      ) : null}
    </section>
  )
}

function journeyGroupsFor(model: SetupCentreModel): { label: string; keys: string[] }[] {
  return [
    { label: "Payment confirmed", keys: ["payment"] },
    { label: "Business preferences", keys: ["business", "consultation", "preferences"] },
    { label: model.receptionistGroupLabel, keys: ["personalise"] },
    { label: "Review and approve", keys: ["preview"] },
    { label: "Telephone connection", keys: ["telephone"] },
    { label: "Verification and activation", keys: ["activation"] },
  ]
}

function groupState(steps: SetupCentreModel["milestones"]): SetupMilestoneState {
  if (steps.some(step => step.state === "current")) return "current"
  if (steps.some(step => step.state === "waiting_customer")) return "waiting_customer"
  if (steps.some(step => step.state === "waiting_telloya")) return "waiting_telloya"
  if (steps.length > 0 && steps.every(step => step.state === "complete")) return "complete"
  if (steps.every(step => step.state === "upcoming")) return "upcoming"
  if (steps.some(step => step.state === "complete") && steps.some(step => step.state !== "complete")) {
    return "current"
  }
  return steps.find(step => step.state !== "complete")?.state ?? "upcoming"
}

function ProgressJourney({ model }: { model: SetupCentreModel }) {
  const groups = journeyGroupsFor(model).map(group => {
    const steps = model.milestones.filter(step => group.keys.includes(step.key))
    return { ...group, steps, state: groupState(steps) }
  }).filter(group => group.steps.length > 0)
  const done = groups.filter(group => group.state === "complete").length
  const total = groups.length
  return (
    <section className="ty-card setup-centre-progress setup-centre-journey" aria-labelledby="setup-progress-heading">
      <div className="ty-card-title">
        <h2 id="setup-progress-heading">Your setup progress</h2>
        <p className="ty-fine">{done} of {total} complete</p>
      </div>
      <div
        className="setup-progress"
        role="progressbar"
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label="Setup progress"
      >
        <span style={{ width: total === 0 ? "0%" : `${Math.round((done / total) * 100)}%` }} />
      </div>
      <ol className="ty-steps setup-centre-milestones" aria-label={`${model.product} setup journey`}>
        {groups.map((group, index) => (
          <li key={group.label} className={`ty-step setup-centre-milestone is-${group.state}`}>
            <span className="ty-step-icon setup-centre-milestone-mark" aria-hidden="true">
              {group.state === "complete" ? "✓" : index + 1}
            </span>
            <div className="setup-centre-milestone-body">
              <p className="setup-centre-milestone-label">
                <b>{group.label === "Payment confirmed" && group.state !== "complete" ? "Payment" : group.label}</b>
                <span className="setup-centre-milestone-state">{milestoneStateLabel[group.state]}</span>
              </p>
              {group.steps.map(step => (
                <p key={step.key} className={`setup-centre-milestone-detail${group.state === "complete" || step.state === "upcoming" ? " is-quiet" : ""}`}>
                  <span className="setup-centre-milestone-step">{step.label}</span>
                  <span className="setup-centre-milestone-state">{milestoneStateLabel[step.state]}</span>
                  {step.state === "complete" ? null : <> {step.detail}</>}
                </p>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

function LocationProgress({ model }: { model: SetupCentreModel }) {
  // Single-location businesses fold any distinct branch label into the payment
  // summary. A dedicated card only duplicates the business name when the
  // location label matches the trading name on the handover.
  if (!model.multiLocation) return null
  return (
    <section className="setup-centre-locations setup-centre-span" aria-labelledby="setup-location-heading">
      <h2 id="setup-location-heading">Your locations</h2>
      <p className="lead">Each branch can progress at its own pace.</p>
      <div className="setup-centre-location-list">
        {model.locationCards.map(card => (
          <details key={card.locationId} className="setup-centre-location-card">
            <summary>
              <span>{card.locationName}</span>
              <span className="muted">
                {card.preferenceStatus === "recorded"
                  ? "Preferences recorded"
                  : card.preferenceStatus === "needed"
                    ? "Preferences needed"
                    : model.heroMode === "active"
                      ? "Active location"
                      : model.heroMode === "suspended"
                        ? "Suspended location"
                      : "Preferences pending"}
              </span>
            </summary>
            <div className="setup-centre-location-body">
              {card.configurationStatus ? <p>Receptionist configuration: {card.configurationStatus}</p> : null}
              {card.telephoneStatus ? <p>Telephone: {card.telephoneStatus}</p> : null}
              {card.detail ? <p>{card.detail}</p> : null}
            </div>
          </details>
        ))}
      </div>
    </section>
  )
}

function ForwardingSection({ model }: { model: SetupCentreModel }) {
  if (model.forwardingShared.length === 0) return null
  return (
    <section className="setup-centre-forwarding setup-centre-span" aria-labelledby="setup-forwarding-heading">
      <h2 id="setup-forwarding-heading">Telephone setup</h2>
      <p>
        Instructions ready — service testing pending. These notes prepare a later connection.
        They are not proof that forwarding is switched on or that your telephone is connected.
      </p>
      <ul>
        <li>A completed direct test of the Telloya number is recorded separately. It does not verify forwarding.</li>
        <li>A delivered test notice does not verify forwarding.</li>
        <li>Forwarding from your own number is outstanding. It is not marked verified.</li>
      </ul>
      {model.forwardingShared.map(location => (
        <article key={location.locationId} className="setup-centre-forwarding-card">
          <h3>{location.locationName}</h3>
          <p>Assigned forwarding number</p>
          <p>
            {location.e164} <CopyForwardingNumber number={location.e164} />
          </p>
          {location.forwardingLabel ? <p>Forwarding method: {location.forwardingLabel}.</p> : null}
          {location.carrierName ? (
            <p>Telephone provider: {location.carrierName}.</p>
          ) : (
            <p>Exact settings vary by telephone provider.</p>
          )}
          <p>{location.instruction}</p>
          <p>{location.notice}</p>
          <CallForwardingHelpCard
            carrierName={location.carrierName}
            headingId={`setup-forwarding-help-${location.locationId}`}
            compact
          />
        </article>
      ))}
    </section>
  )
}

function TelephoneSetupHelp({ model }: { model: SetupCentreModel }) {
  if (!model.telephoneHelp) return null
  return (
    <div className="setup-centre-span">
      <CallForwardingHelpCard
        carrierName={model.telephoneHelp.carrierName}
        headingId="setup-telephone-help-heading"
        compact
      />
    </div>
  )
}

function ActiveWorkspace({ model }: { model: SetupCentreModel }) {
  if (!model.workspaceHref || !model.primaryAction || model.primaryAction.kind !== "workspace") return null
  return (
    <section className="ty-hero setup-centre-questionnaire setup-centre-next setup-centre-span" aria-labelledby="setup-workspace-heading">
      <div className="setup-centre-section-head">
        <h2 id="setup-workspace-heading">Your Telloya workspace</h2>
        <p className="lead">Initial onboarding is complete. Continue in your operational workspace.</p>
      </div>
      <div className="setup-centre-actions">
        <a className="portal-button" href={model.workspaceHref}>{model.primaryAction.label}</a>
      </div>
      <p className="setup-centre-actions-note muted">{model.primaryAction.note}</p>
    </section>
  )
}

function ConsultationAppointment({ model }: { model: SetupCentreModel }) {
  if (!model.consultationAppointment) return null
  const appointment = model.consultationAppointment
  return (
    <section className="setup-centre-consultation setup-centre-span" aria-labelledby="setup-consultation-heading">
      <h2 id="setup-consultation-heading">Your consultation appointment</h2>
      <p className="lead">Confirmed by your setup team — this page does not invent available times.</p>
      <dl className="setup-centre-payment-facts">
        <div>
          <dt>When</dt>
          <dd>{appointment.arrangedAtLabel}</dd>
        </div>
        {appointment.timezone ? (
          <div>
            <dt>Timezone</dt>
            <dd>{appointment.timezone}</dd>
          </div>
        ) : null}
        {appointment.contactMethod ? (
          <div>
            <dt>How</dt>
            <dd>{appointment.contactMethod}</dd>
          </div>
        ) : null}
        {appointment.meetingDetails ? (
          <div>
            <dt>Details</dt>
            <dd>{appointment.meetingDetails}</dd>
          </div>
        ) : null}
      </dl>
    </section>
  )
}

function receptionistNextPresentation(
  review: SetupReceptionistReviewInput | null,
  action: SetupPrimaryAction,
): { eyebrow: string; heading: string; cta: string; telephoneLink: boolean } {
  if (review?.state === "approval_requested") {
    return {
      eyebrow: "Next step · Receptionist review",
      heading: "Meet your new receptionist.",
      cta: "Review my receptionist",
      telephoneLink: false,
    }
  }
  if (review?.state === "accepted") {
    return {
      eyebrow: "Next step",
      heading: "Telephone connection",
      cta: action.label,
      telephoneLink: action.kind === "deferred" && Boolean(action.href),
    }
  }
  if (review?.state === "changes_requested") {
    return {
      eyebrow: "Next step",
      heading: "Changes in progress",
      cta: action.label,
      telephoneLink: false,
    }
  }
  return {
    eyebrow: "Next step",
    heading: action.label,
    cta: action.label,
    telephoneLink: false,
  }
}

function ReceptionistNextCard({
  action,
  review,
}: {
  action: SetupPrimaryAction
  review: SetupReceptionistReviewInput | null
}) {
  const copy = receptionistNextPresentation(review, action)
  return (
    <section className="ty-hero setup-centre-questionnaire setup-centre-next setup-centre-span" aria-labelledby="setup-receptionist-next-heading">
      <div>
        <p className="ty-eyebrow">{copy.eyebrow}</p>
        <h2 id="setup-receptionist-next-heading">{copy.heading}</h2>
        <p>{action.note}</p>
        {copy.telephoneLink && action.href ? (
          <p className="ty-fine">
            <a className="ty-on-dark" href={action.href}>Telephone connection</a>
          </p>
        ) : null}
      </div>
      {action.kind !== "deferred" && action.href ? (
        <div className="setup-centre-actions">
          <a className="ty-primary portal-button" href={action.href}>{copy.cta}</a>
        </div>
      ) : null}
    </section>
  )
}

function SubscriptionSetup({
  subscription,
  confirmation,
  plan,
  questionnaire,
  evidence,
  preferenceReview,
  receptionistReview,
  connectionReleased,
  connectionPosture = null,
  testSummary,
  contact,
}: {
  subscription: HandoverSubscription
  confirmation: CommercialPaymentConfirmation | null
  plan: SetupCentrePlanInput | null
  questionnaire: SetupQuestionnaireInput | null
  evidence: SetupAssistanceInput | null
  preferenceReview: SetupPreferenceReviewInput | null
  receptionistReview: SetupReceptionistReviewInput | null
  connectionReleased: boolean
  connectionPosture?: ConnectionPosture | null
  testSummary: boolean
  contact: {
    contactName: string | null
    contactEmail: string | null
    contactPhone: string | null
    timezoneHint: string | null
  }
}) {
  const model = presentSetupCentre(subscription, confirmation, plan, questionnaire, evidence, preferenceReview, receptionistReview, connectionReleased, testSummary, connectionPosture)
  const welcomeName = contact.contactName
  return (
    <article className="setup-centre-subscription">
      <SetupHero model={model} contactName={welcomeName} />
      {model.showReceptionistNext && model.primaryAction ? (
        <ReceptionistNextCard action={model.primaryAction} review={receptionistReview} />
      ) : null}
      {model.showQuestionnaireIntro && model.primaryAction && model.introKind ? (
        <QuestionnaireIntro
          kind={model.introKind}
          primary={model.primaryAction}
          help={model.helpAction}
          reference={subscription.reference}
          contact={contact}
          assistance={evidence?.assistance ?? null}
        />
      ) : model.operationalStatus === "suspended" && !model.workspaceHref && model.helpAction ? (
        <section className="ty-card setup-centre-span" aria-labelledby="setup-suspended-help-heading">
          <h2 id="setup-suspended-help-heading">Need a hand?</h2>
          <p>Your service is suspended. Setup history is not available here right now.</p>
          <p className="setup-centre-actions">
            <a className="portal-button" href={model.helpAction.href}>{model.helpAction.label}</a>
          </p>
        </section>
      ) : null}
      <ActiveWorkspace model={model} />
      <div className="ty-cols setup-centre-pair setup-centre-span">
        {model.financialVerified || subscription.financialStatus === "awaiting_payment" ? (
          <PaymentSummary model={model} />
        ) : (
          <StateBanner tone="neutral">{subscription.customerDisplay}</StateBanner>
        )}
        <ProgressJourney model={model} />
      </div>
      <ConsultationAppointment model={model} />
      <LocationProgress model={model} />
      {model.showGuard && model.guardNote ? (
        <section className="setup-centre-guard setup-centre-span" aria-labelledby="setup-guard-heading">
          <h2 id="setup-guard-heading">Relaunch Guard</h2>
          <p>{model.guardNote}</p>
        </section>
      ) : null}
      <TelephoneSetupHelp model={model} />
      <ForwardingSection model={model} />
    </article>
  )
}

export function HandoverView({
  subscriptions,
  confirmations = {},
  plans = {},
  questionnaires = {},
  assistanceEvidence = {},
  preferenceReviews = {},
  receptionistReviews = {},
  connectionReleased = {},
  connectionPostures = {},
  contacts = {},
  testSummaryReferences = [],
}: {
  subscriptions: readonly HandoverSubscription[]
  confirmations?: Readonly<Record<string, CommercialPaymentConfirmation | null>>
  plans?: Readonly<Record<string, SetupCentrePlanInput | null>>
  questionnaires?: Readonly<Record<string, SetupQuestionnaireInput | null>>
  assistanceEvidence?: Readonly<Record<string, {
    assistance: SetupAssistanceView | null
    consultation: SetupConsultationView | null
  } | null>>
  preferenceReviews?: Readonly<Record<string, SetupPreferenceReviewInput | null>>
  receptionistReviews?: Readonly<Record<string, SetupReceptionistReviewInput | null>>
  connectionReleased?: Readonly<Record<string, boolean>>
  connectionPostures?: Readonly<Record<string, ConnectionPosture>>
  contacts?: Readonly<Record<string, {
    contactName: string | null
    contactEmail: string | null
    contactPhone: string | null
    timezoneHint: string | null
  }>>
  testSummaryReferences?: readonly string[]
}) {
  return (
    <div className="setup-centre">
      {subscriptions.length === 0 ? (
        <>
          <header className="setup-centre-plain-hero">
            <h1>Setup Centre</h1>
            <p className="lead">Paid Telloya and Complete subscriptions appear here after payment is confirmed.</p>
          </header>
          <StateBanner tone="neutral">
            There is no Telloya or Complete subscription waiting for setup on this account.
          </StateBanner>
          <SupportLinks />
        </>
      ) : (
        subscriptions.map(subscription => (
          <SubscriptionSetup
            key={subscription.reference}
            subscription={subscription}
            confirmation={confirmations[subscription.reference] ?? null}
            plan={plans[subscription.reference] ?? (subscription.plan ? { tier: subscription.plan } : null)}
            questionnaire={questionnaires[subscription.reference] ?? null}
            evidence={assistanceEvidence[subscription.reference] ?? null}
            preferenceReview={preferenceReviews[subscription.reference] ?? null}
            receptionistReview={receptionistReviews[subscription.reference] ?? null}
            connectionReleased={connectionReleased[subscription.reference] === true}
            connectionPosture={connectionPostures[subscription.reference] ?? null}
            testSummary={testSummaryReferences.includes(subscription.reference)}
            contact={contacts[subscription.reference] ?? {
              contactName: null,
              contactEmail: null,
              contactPhone: null,
              timezoneHint: null,
            }}
          />
        ))
      )}
    </div>
  )
}

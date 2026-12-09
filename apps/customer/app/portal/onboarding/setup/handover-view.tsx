import Image from "next/image"
import type { CommercialPaymentConfirmation } from "@/lib/portal/payments/commercial-confirmation"
import type { HandoverSubscription } from "@/lib/portal/onboarding/handover"
import type { SetupAssistanceView, SetupConsultationView } from "@/lib/portal/onboarding/setup-assistance-model"
import {
  presentSetupCentre,
  type SetupAssistanceInput,
  type SetupCentreModel,
  type SetupCentrePlanInput,
  type SetupMilestoneState,
  type SetupQuestionnaireInput,
  type SetupPreferenceReviewInput,
  type SetupReceptionistReviewInput,
} from "@/lib/portal/onboarding/setup-centre"
import { StateBanner, SupportLinks } from "@/components/portal-ui"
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
        We couldn&apos;t load service setup just now. This does not say whether a payment was recorded.
      </StateBanner>
      <SupportLinks backHref="/portal/products" backLabel="Back to My Products" />
    </div>
  )
}

function SetupHero({ model }: { model: SetupCentreModel }) {
  if (model.heroMode === "pending_payment") {
    return (
      <header className="setup-centre-plain-hero">
        <p className="setup-centre-kicker">{model.product} setup</p>
        <h1>Setup Centre</h1>
        <p className="lead">
          This page shows whether payment has been confirmed and which setup steps are still planned.
          It does not buy a number, configure an assistant, or activate a service.
        </p>
      </header>
    )
  }

  const lead = model.heroMode === "welcome"
    ? "Payment is confirmed. One next step is shown below. The receptionist is not answering calls yet."
    : model.heroMode === "active"
      ? "Your Telloya service is active. Setup history stays here for reference."
      : "Setup is underway. Payment does not mean the receptionist is answering calls."

  return (
    <div className="setup-centre-hero setup-centre-span">
      <div className="setup-centre-hero-glow" aria-hidden="true" />
      <Image
        className="setup-centre-hero-lockup"
        src="/brand/telloya-connected-t-lockup.webp"
        alt="Telloya"
        width={360}
        height={120}
        sizes="(max-width: 640px) 70vw, 192px"
        priority
      />
      <p className="setup-centre-kicker">Setup Centre</p>
      <h1 className="setup-centre-hero-title">{model.businessName}</h1>
      <p className="setup-centre-hero-lead">{lead}</p>
    </div>
  )
}

function PaymentSummary({ model }: { model: SetupCentreModel }) {
  const { payment } = model
  return (
    <section className="setup-centre-payment" aria-labelledby="setup-payment-heading">
      <div className="setup-centre-payment-head">
        <h2 id="setup-payment-heading">{payment.statusLabel}</h2>
        {payment.confirmedAtLabel ? (
          <p className="muted">Confirmed in your account {payment.confirmedAtLabel}</p>
        ) : null}
      </div>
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
      {model.financialVerified && model.message ? (
        <p className="setup-centre-payment-note">{model.message}</p>
      ) : null}
    </section>
  )
}

function ProgressJourney({ model }: { model: SetupCentreModel }) {
  return (
    <section className="setup-centre-progress setup-centre-journey" aria-labelledby="setup-progress-heading">
      <div className="setup-centre-section-head">
        <h2 id="setup-progress-heading">Your setup journey</h2>
        <p className="lead">Next: <strong>{model.nextActionLabel}</strong></p>
      </div>
      <ol className="setup-centre-milestones" aria-label={`${model.product} setup journey`}>
        {model.milestones.map((step, index) => (
          <li key={step.key} className={`setup-centre-milestone is-${step.state}`}>
            <span className="setup-centre-milestone-mark" aria-hidden="true">
              {step.state === "complete" ? "✓" : index + 1}
            </span>
            <div className="setup-centre-milestone-body">
              <p className="setup-centre-milestone-label">
                {step.label}
                <span className="setup-centre-milestone-state">{milestoneStateLabel[step.state]}</span>
              </p>
              <p className="setup-centre-milestone-detail">{step.detail}</p>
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
                    : model.operationalStatus === "active"
                      ? "Active location"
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
        </article>
      ))}
    </section>
  )
}

function ActiveWorkspace({ model }: { model: SetupCentreModel }) {
  if (!model.workspaceHref || !model.primaryAction || model.primaryAction.kind !== "workspace") return null
  return (
    <section className="setup-centre-questionnaire" aria-labelledby="setup-workspace-heading">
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

function SubscriptionSetup({
  subscription,
  confirmation,
  plan,
  questionnaire,
  evidence,
  preferenceReview,
  receptionistReview,
  connectionReleased,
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
  contact: {
    contactName: string | null
    contactEmail: string | null
    contactPhone: string | null
    timezoneHint: string | null
  }
}) {
  const model = presentSetupCentre(subscription, confirmation, plan, questionnaire, evidence, preferenceReview, receptionistReview, connectionReleased)
  return (
    <article className="setup-centre-subscription">
      <SetupHero model={model} />
      {model.financialVerified || subscription.financialStatus === "awaiting_payment" ? (
        <PaymentSummary model={model} />
      ) : (
        <StateBanner tone="neutral">{subscription.customerDisplay}</StateBanner>
      )}
      {model.showReceptionistNext && model.primaryAction ? (
        <section className="setup-centre-questionnaire" aria-labelledby="setup-receptionist-next-heading">
          <div className="setup-centre-section-head">
            <h2 id="setup-receptionist-next-heading">{model.primaryAction.label}</h2>
            <p className="lead">{model.primaryAction.note}</p>
          </div>
          {model.primaryAction.kind !== "deferred" && model.primaryAction.href ? (
            <div className="setup-centre-actions">
              <a className="portal-button" href={model.primaryAction.href}>{model.primaryAction.label}</a>
            </div>
          ) : null}
        </section>
      ) : null}
      {model.showQuestionnaireIntro && model.primaryAction && model.helpAction ? (
        <QuestionnaireIntro
          primary={model.primaryAction}
          help={model.helpAction}
          reference={subscription.reference}
          contact={contact}
          assistance={evidence?.assistance ?? null}
        />
      ) : null}
      <ActiveWorkspace model={model} />
      <ProgressJourney model={model} />
      <ConsultationAppointment model={model} />
      <LocationProgress model={model} />
      {model.showGuard && model.guardNote ? (
        <section className="setup-centre-guard setup-centre-span" aria-labelledby="setup-guard-heading">
          <h2 id="setup-guard-heading">Relaunch Guard</h2>
          <p>{model.guardNote}</p>
        </section>
      ) : null}
      <ForwardingSection model={model} />
      <div className="setup-centre-span">
        <SupportLinks backHref="/portal/products" backLabel="Back to My Products" />
      </div>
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
  contacts = {},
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
  contacts?: Readonly<Record<string, {
    contactName: string | null
    contactEmail: string | null
    contactPhone: string | null
    timezoneHint: string | null
  }>>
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

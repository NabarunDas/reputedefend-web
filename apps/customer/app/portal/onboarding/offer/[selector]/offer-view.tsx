import Image from "next/image"
import { commercialOfferAcceptEnabled } from "@/lib/portal/onboarding/flag"
import type { AcceptedOffer, CommercialOfferRead, PricedOffer, ReadyOffer } from "@/lib/portal/onboarding/offer-types"
import { OfferAgreementDocument } from "@/lib/commercial/offer-agreement"
import {
  COMMERCIAL_PAYMENT_NOT_INITIATED_MESSAGE,
  COMMERCIAL_VERIFICATION_MESSAGE,
} from "../../../../../../../lib/payments/commercial-settlement"
import { ContinueToSecurePayment } from "./payment-form"
import { BusinessProfileCard, IncludedServicesCard } from "./offer-profile-cards"
import { OfferReadyAcceptSection } from "./offer-ready-accept-section"
import { telloyaJourneyHref } from "@/lib/portal/product-context"
import { OrderSummary } from "./order-summary"

function pounds(minor: number) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(minor / 100)
}

function when(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return `${new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)} UK`
}

function cadenceLabel(cadence: PricedOffer["cadence"]) {
  if (cadence === "MONTH") return "Monthly"
  if (cadence === "YEAR") return "Yearly"
  return "One-time"
}

function JourneyProgress({ stage }: { stage: "review" | "payment" | "setup" }) {
  const steps = [
    { id: "review", label: "Review & accept" },
    { id: "payment", label: "Secure payment" },
    { id: "setup", label: "Setup" },
  ] as const
  const order = { review: 0, payment: 1, setup: 2 } as const
  const current = order[stage]
  return (
    <ol className="offer-journey" aria-label="Customer journey">
      {steps.map((step, index) => {
        const complete = index < current
        const currentStep = index === current
        const state = complete ? "is-complete" : currentStep ? "is-current" : ""
        return (
          <li
            key={step.id}
            className={`offer-journey-step ${state}`.trim()}
            aria-current={currentStep ? "step" : undefined}
          >
            <span className="offer-journey-mark" aria-hidden="true">{complete ? "✓" : index + 1}</span>
            <span className="offer-journey-label">
              {step.label}
              <span className="sr-only">{complete ? "Completed" : currentStep ? "Current" : "Upcoming"}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function OfferNextBanner({
  stage,
  acceptEnabled,
  paymentAction,
  paymentState,
  selector,
}: {
  stage: "review" | "payment" | "setup"
  acceptEnabled: boolean
  paymentAction: boolean
  paymentState?: "started" | "preparing" | "unsupported" | null
  selector: string
}) {
  if (stage === "review") {
    return (
      <p className="offer-next-banner" role="status">
        {acceptEnabled
          ? "Next: review the agreement and accept this offer. Acceptance does not take payment or start the service."
          : "Next: review this offer. Accepting it is not available from this page yet."}
      </p>
    )
  }
  if (stage === "setup") {
    return (
      <div className="offer-next-banner" role="status">
        <p>Payment is verified. Next: continue in Setup Centre.</p>
        <a className="portal-button" href={telloyaJourneyHref("/portal/onboarding/setup")}>Continue setup</a>
      </div>
    )
  }
  if (paymentState === "started") {
    return (
      <p className="offer-next-banner" role="status">
        Next: wait while this payment is checked. Do not start another payment.
      </p>
    )
  }
  if (paymentState === "unsupported") {
    return (
      <p className="offer-next-banner" role="status">
        This billing arrangement is not ready for secure payment. Nothing has been paid and the service has not started.
      </p>
    )
  }
  if (paymentAction && paymentState === "preparing") {
    return (
      <div className="offer-next-banner" role="status">
        <p>Next: continue to secure payment. No payment is taken until you confirm Checkout.</p>
        <ContinueToSecurePayment selector={selector} />
      </div>
    )
  }
  return (
    <p className="offer-next-banner" role="status">
      Next: wait while we prepare the secure payment link. No payment has been taken.
    </p>
  )
}

function offerStatusLabel(
  offer: Exclude<CommercialOfferRead, { status: "unauthenticated" | "unavailable" }>,
  accepted: boolean,
): string {
  if (accepted) {
    if ("paymentConfirmed" in offer && offer.paymentConfirmed) return "Payment verified"
    if ("payment" in offer && offer.payment?.state === "started") return "Payment checking"
    return "Accepted — payment and setup follow separately"
  }
  if (offer.status === "ready") return "Ready to review"
  if (offer.status === "withdrawn") return "Withdrawn — cannot be accepted"
  if (offer.status === "expired") return "Expired — cannot be accepted"
  if (offer.status === "changed" || offer.status === "superseded") return "No longer current"
  if (offer.status === "terms_pending") return "Agreement pending"
  if (offer.status === "conditions_pending") return "Terms pending"
  return "Unavailable"
}

function OfferHero({
  offer,
  accepted,
}: {
  offer: Exclude<CommercialOfferRead, { status: "unauthenticated" | "unavailable" }>
  accepted: boolean
}) {
  const tier = "conditions" in offer ? offer.conditions.tier : null
  return (
    <header className="offer-hero">
      <div className="offer-hero-brand">
        <Image
          className="offer-hero-lockup"
          src="/brand/telloya-connected-t-lockup.webp"
          alt="Telloya"
          width={360}
          height={120}
          sizes="(max-width: 640px) 70vw, 220px"
          priority
        />
      </div>
      <div className="offer-hero-copy">
        <p className="offer-hero-kicker">
          {tier ? `${offer.product} · ${tier}` : offer.product}
          {"offerRef" in offer ? ` · ${offer.offerRef}` : ""}
        </p>
        <h1>{accepted ? "Offer accepted" : `Your ${offer.product} proposal`}</h1>
        <p className="lead">
          {accepted
            ? "paymentConfirmed" in offer && offer.paymentConfirmed
              ? "This is your accepted offer. Payment is verified. Setup continues in Setup Centre, and this page does not start live answering."
              : "payment" in offer && offer.payment?.state === "started"
                ? "We're checking this payment. Don't start another payment while verification is in progress."
                : "Acceptance is recorded. Secure payment is the next step. Service setup starts only after payment is confirmed."
            : offer.nextStep}
        </p>
        <p className="offer-hero-status" role="status">
          {offerStatusLabel(offer, accepted)}
        </p>
      </div>
    </header>
  )
}

export function OfferUnavailable({ message }: { message?: string }) {
  return (
    <div className="onboarding-page offer-page">
      <h1>Commercial offer</h1>
      <p className="onboarding-banner">{message ?? "We couldn't show this offer just now. This does not say that there is no offer."}</p>
      <p><a className="portal-button" href="/portal/products">Back to My Products</a></p>
    </div>
  )
}

export function OfferView({
  offer,
  acceptEnabled = commercialOfferAcceptEnabled(),
  paymentAction = false,
  amendmentEnabled = false,
}: {
  offer: Exclude<CommercialOfferRead, { status: "unauthenticated" }>
  acceptEnabled?: boolean
  paymentAction?: boolean
  amendmentEnabled?: boolean
}) {
  if (offer.status === "unavailable") {
    return <OfferUnavailable message={offer.reason === "authority" ? offer.nextStep : undefined} />
  }
  const accepted = offer.status === "accepted"
  const ready = offer.status === "ready"
  const pendingTerms = offer.status === "terms_pending"
  const journeyStage = accepted && offer.paymentConfirmed ? "setup" : accepted ? "payment" : ready ? "review" : null

  return (
    <div className="onboarding-page offer-page">
      <OfferHero offer={offer} accepted={accepted} />
      {journeyStage ? <JourneyProgress stage={journeyStage} /> : null}
      {journeyStage ? (
        <OfferNextBanner
          stage={journeyStage}
          acceptEnabled={acceptEnabled}
          paymentAction={paymentAction}
          paymentState={accepted && "payment" in offer ? offer.payment?.state ?? null : null}
          selector={"offerRef" in offer ? offer.offerRef : ""}
        />
      ) : null}

      {ready ? (
        <OfferReadyAcceptSection
          offer={offer}
          acceptEnabled={acceptEnabled}
          amendmentEnabled={amendmentEnabled}
          business={<BusinessProfileCard offer={offer} />}
          services={<IncludedServicesCard offer={offer} />}
          agreement={<OfferAgreementDocument agreement={offer.agreement} mode="review" />}
        />
      ) : accepted ? (
        <div className="offer-layout">
          <div className="offer-main">
            <BusinessProfileCard offer={offer} />
            <IncludedServicesCard offer={offer} />
            <div className="offer-summary-mobile">
              <OrderSummary offer={offer} headingId="offer-summary-heading-mobile" />
            </div>
            <OfferAgreementDocument agreement={offer.agreement} mode="accepted" />
            <section className="offer-panel offer-next" aria-labelledby="offer-recorded">
              <h2 id="offer-recorded">What happens next</h2>
              <p>
                Your offer is accepted{offer.acceptedAt && when(offer.acceptedAt) ? ` as of ${when(offer.acceptedAt)}` : ""}.
                {offer.paymentConfirmed
                  ? " Payment is confirmed. This page keeps the accepted agreement, the payment record, and the receipt. It does not take another payment or turn the receptionist on."
                  : " Secure payment is the next milestone. Service setup starts only after payment is confirmed."}
              </p>
              <dl className="offer-facts">
                <div>
                  <dt>{offer.paymentConfirmed ? "Amount paid" : "Amount due"}</dt>
                  <dd>{pounds(offer.totalMinor)}</dd>
                </div>
                <div>
                  <dt>Billing</dt>
                  <dd>{cadenceLabel(offer.cadence)}</dd>
                </div>
                {offer.conditions.guardIncluded && offer.conditions.guardUnitMinor != null ? (
                  <div>
                    <dt>Included Relaunch Guard</dt>
                    <dd>
                      {pounds(offer.conditions.guardUnitMinor * offer.conditions.guardQuantity)} for{" "}
                      {offer.conditions.guardQuantity === 1 ? "1 location" : `${offer.conditions.guardQuantity} locations`}
                      {offer.guardLocations.length > 0 ? `: ${offer.guardLocations.map(location => location.locationName).join(", ")}` : ""}
                    </dd>
                  </div>
                ) : null}
                {offer.conditions.managedBusinessNumberIncluded && offer.conditions.managedBusinessNumberMinor != null ? (
                  <div>
                    <dt>Managed Business Number</dt>
                    <dd>
                      {pounds(offer.conditions.managedBusinessNumberMinor)} / month
                      {offer.conditions.managedRoutingMinutes
                        ? ` · ${offer.conditions.managedRoutingMinutes.toLocaleString("en-GB")} mobile routing minutes`
                        : ""}
                    </dd>
                  </div>
                ) : null}
              </dl>
              {offer.paymentConfirmed ? (
                <p className="onboarding-banner" role="status">
                  Payment verified. Setup continues from the button at the top of this page.
                </p>
              ) : offer.payment?.state === "started" ? (
                <p className="onboarding-banner" role="status">{COMMERCIAL_VERIFICATION_MESSAGE}</p>
              ) : null}
              {offer.paymentConfirmed ? null : offer.payment?.state === "unsupported" ? (
                <p className="onboarding-banner">This billing arrangement is not ready for secure payment. Nothing has been paid and the service has not started.</p>
              ) : offer.payment?.state === "started" ? null : paymentAction && offer.payment?.state === "preparing" ? (
                <p className="offer-billing-note">
                  Use Continue to secure payment at the top of this page when you are ready. No payment is taken until you confirm Checkout. Payment does not start the service by itself.
                </p>
              ) : (
                <p className="onboarding-banner">
                  Your offer has been accepted. We&apos;re preparing your secure payment link. No payment has been taken.
                </p>
              )}
              {offer.paymentConfirmed || offer.payment?.state === "started" ? null : (
                <p className="offer-billing-note">{COMMERCIAL_PAYMENT_NOT_INITIATED_MESSAGE}</p>
              )}
              <p className="offer-billing-note">
                After payment, invoices and payment history appear in{" "}
                <a href={offer.product === "Telloya" ? "/portal/payments?product=telloya" : "/portal/payments"}>Billing</a>.
              </p>
            </section>
          </div>
          <div className="offer-aside">
            <OrderSummary offer={offer} headingId="offer-summary-heading" />
          </div>
        </div>
      ) : (
        <div className="offer-layout offer-layout-limited">
          <div className="offer-main">
            <BusinessProfileCard offer={offer} />
            {pendingTerms ? (
              <p className="onboarding-banner">The agreement for this offer is not available yet. It cannot be accepted until that agreement is approved.</p>
            ) : null}
            {offer.status === "conditions_pending" ? (
              <p className="onboarding-banner">The commercial terms for this offer are not available yet. It cannot be accepted until those terms are approved.</p>
            ) : null}
            {offer.status === "withdrawn" ? (
              <p className="onboarding-banner" role="status">This offer has been withdrawn and cannot be accepted.</p>
            ) : null}
            {offer.status === "expired" ? (
              <p className="onboarding-banner" role="status">This offer has expired and cannot be accepted.</p>
            ) : null}
            {offer.status === "changed" || offer.status === "superseded" ? (
              <p className="onboarding-banner" role="status">This offer is no longer current. Open the current offer instead.</p>
            ) : null}
          </div>
        </div>
      )}

      <p className="onboarding-links">
        {offer.product === "Telloya" ? (
          <a className="portal-button secondary" href={telloyaJourneyHref("/portal/onboarding")}>Your Telloya journey</a>
        ) : (
          <a className="portal-button secondary" href="/portal/onboarding">Your setup progress</a>
        )}
        <a className="portal-button secondary" href="/portal/products">Back to My Products</a>
      </p>
    </div>
  )
}

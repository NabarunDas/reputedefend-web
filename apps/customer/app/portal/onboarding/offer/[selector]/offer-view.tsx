import Image from "next/image"
import { commercialOfferAcceptEnabled } from "@/lib/portal/onboarding/flag"
import type { AcceptedOffer, CommercialOfferRead, PricedOffer, ReadyOffer } from "@/lib/portal/onboarding/offer-types"
import { OfferAgreementDocument } from "@/lib/commercial/offer-agreement"
import {
  COMMERCIAL_PAYMENT_NOT_INITIATED_MESSAGE,
  COMMERCIAL_VERIFICATION_MESSAGE,
} from "../../../../../../../lib/payments/commercial-settlement"
import { ContinueToSecurePayment } from "./payment-form"
import { OfferReadyAcceptSection } from "./offer-ready-accept-section"
import { OrderSummary } from "./order-summary"

type ShownOffer = ReadyOffer | AcceptedOffer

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
        const state = index < current ? "is-complete" : index === current ? "is-current" : ""
        return (
          <li key={step.id} className={`offer-journey-step ${state}`.trim()}>
            <span className="offer-journey-mark" aria-hidden="true">{index < current ? "✓" : index + 1}</span>
            <span className="offer-journey-label">{step.label}</span>
          </li>
        )
      })}
    </ol>
  )
}

function BusinessSection({ offer }: { offer: ShownOffer | Extract<CommercialOfferRead, { status: "terms_pending" | "conditions_pending" | "withdrawn" | "expired" | "changed" | "superseded" }> }) {
  return (
    <section className="offer-panel" aria-labelledby="offer-business">
      <h2 id="offer-business">Business</h2>
      <p className="offer-business-name">{offer.businessName}</p>
      {"locations" in offer && offer.locations && offer.locations.length > 0 ? (
        <>
          <h3>{offer.product === "Telloya" ? "Telloya locations" : "Service locations"}</h3>
          <ul>
            {offer.locations.map(location => <li key={location}>{location}</li>)}
          </ul>
        </>
      ) : null}
      {"guardLocations" in offer && offer.guardLocations.length > 0 ? (
        <>
          <h3>Paid Relaunch Guard locations</h3>
          <ul>
            {offer.guardLocations.map(location => <li key={location.locationId}>{location.locationName}</li>)}
          </ul>
        </>
      ) : "guardLocations" in offer && offer.product === "Telloya" ? (
        <p>No location is included in paid Relaunch Guard.</p>
      ) : null}
    </section>
  )
}

function offerStatusLabel(
  offer: Exclude<CommercialOfferRead, { status: "unauthenticated" | "unavailable" }>,
  accepted: boolean,
): string {
  if (accepted) return "Accepted — payment and setup follow separately"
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
            ? "Acceptance is recorded. Secure payment is the next step. Service setup starts only after payment is confirmed."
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
  const journeyStage = accepted ? "payment" : ready ? "review" : null

  return (
    <div className="onboarding-page offer-page">
      <OfferHero offer={offer} accepted={accepted} />
      {journeyStage ? <JourneyProgress stage={journeyStage} /> : null}

      {ready ? (
        <OfferReadyAcceptSection
          offer={offer}
          acceptEnabled={acceptEnabled}
          amendmentEnabled={amendmentEnabled}
          business={<BusinessSection offer={offer} />}
          services={(
            <section className="offer-panel" aria-labelledby="offer-services">
              <h2 id="offer-services">Included services</h2>
              <ul className="offer-service-list">
                {offer.services.map(service => <li key={service}>{service}</li>)}
              </ul>
            </section>
          )}
          agreement={<OfferAgreementDocument agreement={offer.agreement} mode="review" />}
        />
      ) : accepted ? (
        <div className="offer-layout">
          <div className="offer-main">
            <BusinessSection offer={offer} />
            <section className="offer-panel" aria-labelledby="offer-services">
              <h2 id="offer-services">Included services</h2>
              <ul className="offer-service-list">
                {offer.services.map(service => <li key={service}>{service}</li>)}
              </ul>
            </section>
            <div className="offer-summary-mobile">
              <OrderSummary offer={offer} headingId="offer-summary-heading-mobile" />
            </div>
            <OfferAgreementDocument agreement={offer.agreement} mode="accepted" />
            <section className="offer-panel offer-next" aria-labelledby="offer-recorded">
              <h2 id="offer-recorded">What happens next</h2>
              <p>
                This offer is accepted{offer.acceptedAt && when(offer.acceptedAt) ? ` as of ${when(offer.acceptedAt)}` : ""}.{" "}
                {
                  offer.payment?.state === "started"
                    ? "Your payment is not yet confirmed in your account, and your service hasn't started."
                    : COMMERCIAL_PAYMENT_NOT_INITIATED_MESSAGE
                }
              </p>
              <dl className="offer-facts">
                <div>
                  <dt>Contractual charge</dt>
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
              </dl>
              {offer.payment?.state === "started" ? (
                <p className="onboarding-banner" role="status">{COMMERCIAL_VERIFICATION_MESSAGE}</p>
              ) : null}
              {offer.payment?.state === "unsupported" ? (
                <p className="onboarding-banner">This billing arrangement is not ready for secure payment. Nothing has been paid and the service has not started.</p>
              ) : offer.payment?.state === "started" ? null : paymentAction && offer.payment?.state === "preparing" ? (
                <div className="offer-payment-cta">
                  <p>Next step: secure payment. Acceptance is already recorded. Payment does not start the service by itself.</p>
                  <ContinueToSecurePayment selector={offer.offerRef} />
                </div>
              ) : (
                <p className="onboarding-banner">Payment setup is being prepared. Nothing has been paid and the service has not started.</p>
              )}
              <p className="offer-billing-note">
                After payment, invoices and payment history appear in{" "}
                <a href="/portal/payments">Billing</a>.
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
            <BusinessSection offer={offer} />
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
        <a className="portal-button secondary" href="/portal/onboarding">Setup progress</a>
        <a className="portal-button secondary" href="/portal/products">Back to My Products</a>
      </p>
    </div>
  )
}

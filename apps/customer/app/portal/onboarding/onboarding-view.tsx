import Image from "next/image"
import { commercialOfferReadEnabled } from "@/lib/portal/onboarding/flag"
import type { OnboardingRequestView, OnboardingStage } from "@/lib/portal/onboarding/types"
import { PageHeading, StateBanner, SupportLinks } from "@/components/portal-ui"
import { telloyaJourneyHref } from "@/lib/portal/product-context"
import { legalIdentity } from "../../../../../lib/legal"
import { brandSiteUrl } from "../../../../../lib/brand"

type PresentStepId =
  | "received"
  | "under_review"
  | "verification"
  | "offer_preparation"
  | "response"
  | "offer_accepted"
  | "payment"
  | "service_setup"
  | "ready"

type PresentStep = {
  id: PresentStepId
  label: string
}

const EARLY_STEPS: readonly PresentStep[] = [
  { id: "received", label: "Request received" },
  { id: "under_review", label: "Under review" },
  { id: "verification", label: "Verification" },
  { id: "offer_preparation", label: "Offer preparation" },
]

const LATE_STEPS: readonly PresentStep[] = [
  { id: "service_setup", label: "Service setup" },
  { id: "ready", label: "Ready for use" },
]

const STAGE_ORDER: readonly OnboardingStage[] = [
  "received",
  "under_review",
  "verification",
  "offer_preparation",
  "awaiting_customer",
  "service_setup",
  "ready",
]

const STEP_EVIDENCE: Record<Exclude<OnboardingStage, "declined" | "closed" | "awaiting_customer">, readonly string[]> = {
  received: ["Request received"],
  under_review: ["Under review"],
  verification: ["Email checked", "Business authority checked"],
  offer_preparation: ["Offer recorded"],
  service_setup: ["Service setup recorded"],
  ready: ["Ready for use"],
}

function when(value: string): string | null {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return `${new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)} UK`
}

function stageIndex(stage: OnboardingStage): number {
  return STAGE_ORDER.indexOf(stage)
}

function evidenceComplete(request: OnboardingRequestView, stage: keyof typeof STEP_EVIDENCE): boolean {
  const evidence = STEP_EVIDENCE[stage]
  if (stage === "verification") return evidence.every(item => request.completed.includes(item))
  return evidence.some(item => request.completed.includes(item))
}

function offerAccepted(request: OnboardingRequestView): boolean {
  return request.offerState === "accepted"
    || request.completed.includes("Offer accepted")
    || request.completed.includes("Acceptance recorded")
}

function paymentRecorded(request: OnboardingRequestView): boolean {
  return request.completed.includes("Payment recorded")
}

function paymentChecking(request: OnboardingRequestView): boolean {
  return request.statusLabel === "Checking your payment"
    || request.nextStep.includes("checking your payment")
}

function presentSteps(request: OnboardingRequestView): readonly PresentStep[] {
  if (offerAccepted(request) || paymentRecorded(request) || paymentChecking(request) || request.stage === "service_setup" || request.stage === "ready") {
    return [
      ...EARLY_STEPS,
      { id: "offer_accepted", label: "Offer accepted" },
      { id: "payment", label: paymentChecking(request) && !paymentRecorded(request) ? "Checking payment" : "Payment" },
      ...LATE_STEPS.map(step => (
        step.id === "service_setup"
          && request.stage === "service_setup"
          && request.nextStep === "Payment is recorded. Service setup has not started."
          && !request.completed.includes("Service setup recorded")
          ? { ...step, label: "Setup pending" }
          : step
      )),
    ]
  }
  return [
    ...EARLY_STEPS,
    { id: "response", label: "Your response" },
    ...LATE_STEPS,
  ]
}

function presentStepState(
  request: OnboardingRequestView,
  step: PresentStep,
): "complete" | "current" | "upcoming" {
  if (request.stage === "declined" || request.stage === "closed") return "upcoming"

  if (step.id === "offer_accepted") {
    if (offerAccepted(request) || paymentRecorded(request)) return "complete"
    return "upcoming"
  }

  if (step.id === "payment") {
    if (paymentRecorded(request)) return "complete"
    if (offerAccepted(request) && request.stage === "awaiting_customer") return "current"
    if (offerAccepted(request) && stageIndex(request.stage) > stageIndex("awaiting_customer")) return "complete"
    return "upcoming"
  }

  if (step.id === "response") {
    if (request.stage === "awaiting_customer") return "current"
    if (offerAccepted(request) || paymentRecorded(request) || stageIndex(request.stage) > stageIndex("awaiting_customer")) {
      return "complete"
    }
    return "upcoming"
  }

  if (step.id === "received" || step.id === "under_review" || step.id === "verification" || step.id === "offer_preparation") {
    if (request.stage === step.id) return "current"
    if (evidenceComplete(request, step.id)) return "complete"
    return "upcoming"
  }

  if (step.id === "service_setup") {
    if (request.stage === "service_setup") return "current"
    if (evidenceComplete(request, "service_setup")) return "complete"
    return "upcoming"
  }

  if (step.id === "ready") {
    if (request.stage === "ready") return "current"
    if (evidenceComplete(request, "ready")) return "complete"
    return "upcoming"
  }

  return "upcoming"
}

function bannerCopy(request: OnboardingRequestView): { tone: "action" | "pending" | "neutral"; text: string } {
  if (request.stage === "declined" || request.stage === "closed") {
    return { tone: "neutral", text: request.nextStep }
  }
  if (paymentChecking(request) && request.stage === "awaiting_customer") {
    return {
      tone: "pending",
      text: "We're checking your payment. Don't start another payment while verification is in progress. Your service has not started yet.",
    }
  }
  if (offerAccepted(request) && !paymentRecorded(request) && request.stage === "awaiting_customer") {
    return {
      tone: "pending",
      text: "Your offer has been accepted. We're preparing your secure payment link. No payment has been taken.",
    }
  }
  if (paymentRecorded(request) && request.stage === "awaiting_customer") {
    return {
      tone: "pending",
      text: "We're checking your payment. Your service has not started yet.",
    }
  }
  if (request.customerActionRequired && request.offerState === "eligible") {
    return {
      tone: "action",
      text: "Your offer is ready to review. Accept it when you are ready — no payment is taken at acceptance.",
    }
  }
  if (request.customerActionRequired) {
    return { tone: "action", text: request.nextStep }
  }
  return { tone: "pending", text: request.nextStep }
}

function offerHref(request: OnboardingRequestView): string {
  const path = `/portal/onboarding/offer/${request.offerRef}`
  return request.product === "Telloya" ? telloyaJourneyHref(path) : path
}

function offerAction(request: OnboardingRequestView, offerRead = commercialOfferReadEnabled()): { href: string; label: string } | null {
  if (!offerRead || !request.offerRef || !request.offerState) return null
  if (request.offerState === "eligible") {
    return { href: offerHref(request), label: "Review your offer" }
  }
  return { href: offerHref(request), label: "View accepted offer" }
}

function RequestProgress({ request, offerRead }: { request: OnboardingRequestView; offerRead: boolean }) {
  const closed = request.stage === "declined" || request.stage === "closed"
  const setupPending = request.stage === "service_setup"
    && request.nextStep === "Payment is recorded. Service setup has not started."
    && !request.completed.includes("Service setup recorded")
  const steps = presentSteps(request)
  const banner = bannerCopy(request)
  const action = offerAction(request, offerRead)
  const received = when(request.receivedAt)
  const updated = when(request.updatedAt)
  const heading = setupPending
    ? "Setup pending"
    : paymentChecking(request)
      ? "Checking your payment"
      : offerAccepted(request) && !paymentRecorded(request) && request.stage === "awaiting_customer"
        ? "Offer accepted"
        : request.statusLabel

  return (
    <article className="onboarding-request">
      <header>
        <p className="onboarding-kicker">{request.product}</p>
        <h2>{heading}</h2>
        <StateBanner tone={banner.tone}>{banner.text}</StateBanner>
      </header>
      {request.businessName ? (
        <section className="onboarding-business" aria-labelledby={`business-${request.receivedAt}`}>
          <h3 id={`business-${request.receivedAt}`}>Business</h3>
          <p className="onboarding-business-name">{request.businessName}</p>
          {request.locations && request.locations.length > 0 ? (
            <ul className="onboarding-location-list">
              {request.locations.map(location => <li key={location}>{location}</li>)}
            </ul>
          ) : null}
        </section>
      ) : null}
      {closed ? <p>This request is closed. Later setup stages are not shown.</p> : (
        <ol className="portal-progress onboarding-steps" aria-label={`${request.product} journey`}>
          {steps.map((step, index) => {
            const state = presentStepState(request, step)
            return (
              <li
                key={step.id}
                className={`portal-progress-step onboarding-step is-${state}`}
                {...(state === "current" ? { "aria-current": "step" as const } : {})}
              >
                <span className="portal-progress-mark onboarding-step-mark" aria-hidden="true">
                  {state === "complete" ? "✓" : index + 1}
                </span>
                <span className="portal-progress-label">{step.label}</span>
              </li>
            )
          })}
        </ol>
      )}
      {action ? (
        <p className="onboarding-offer-action">
          <a className="portal-button" href={action.href}>{action.label}</a>
        </p>
      ) : null}
      <p className="onboarding-times">
        {received ? <span>Received {received}.</span> : null}{" "}
        {updated ? <span>Last updated {updated}.</span> : null}
      </p>
    </article>
  )
}

export function OnboardingUnavailable() {
  return (
    <div className="onboarding-page">
      <PageHeading title="Your Telloya journey" />
      <StateBanner tone="pending">
        We couldn&apos;t load your journey just now. This does not say whether a request is in progress.
      </StateBanner>
      <SupportLinks contactHref={`${brandSiteUrl}/contact`} />
    </div>
  )
}

export function OnboardingView({
  requests,
  offerRead = commercialOfferReadEnabled(),
}: {
  requests: readonly OnboardingRequestView[]
  offerRead?: boolean
}) {
  return (
    <div className="onboarding-page">
      <div className="onboarding-milestone">
        <div className="onboarding-milestone-media" aria-hidden="true">
          <Image
            src="/brand/telloya-cinematic-approved.webp"
            alt=""
            fill
            sizes="(max-width: 768px) 100vw, 832px"
            priority
          />
        </div>
        <Image
          className="onboarding-milestone-lockup"
          src="/brand/telloya-connected-t-lockup.webp"
          alt="Telloya"
          width={360}
          height={120}
          sizes="(max-width: 640px) 70vw, 192px"
          priority
        />
        <div className="onboarding-milestone-copy">
          <h1>Your Telloya journey</h1>
          <p className="lead">Follow your progress from your offer to service setup.</p>
        </div>
      </div>
      {requests.length === 0 ? (
        <StateBanner tone="neutral">There is no Telloya or Complete setup request on this account.</StateBanner>
      ) : requests.map(request => (
        <RequestProgress
          key={`${request.product}-${request.businessName ?? "account"}-${request.receivedAt}`}
          request={request}
          offerRead={offerRead}
        />
      ))}
      <section className="onboarding-help" aria-labelledby="onboarding-help">
        <h2 id="onboarding-help">Need help?</h2>
        <p>Contact ProfileRelaunch if something on this page looks wrong.</p>
        <SupportLinks email={legalIdentity.contactEmail} contactHref={`${brandSiteUrl}/contact`} />
      </section>
    </div>
  )
}

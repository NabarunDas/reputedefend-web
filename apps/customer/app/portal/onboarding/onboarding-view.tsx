import Image from "next/image"
import { commercialOfferReadEnabled } from "@/lib/portal/onboarding/flag"
import type { OnboardingRequestView, OnboardingStage } from "@/lib/portal/onboarding/types"
import { PageHeading, StateBanner, SupportLinks } from "@/components/portal-ui"
import { legalIdentity } from "../../../../../lib/legal"
import { brandSiteUrl } from "../../../../../lib/brand"

const STEPS: readonly { stage: OnboardingStage; label: string }[] = [
  { stage: "received", label: "Request received" },
  { stage: "under_review", label: "Under review" },
  { stage: "verification", label: "Account and business verification" },
  { stage: "offer_preparation", label: "Offer preparation" },
  { stage: "awaiting_customer", label: "Awaiting your response" },
  { stage: "service_setup", label: "Service setup" },
  { stage: "ready", label: "Ready for use" },
]

function when(value: string): string | null {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return `${new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)} UK`
}

const STEP_EVIDENCE: Record<OnboardingStage, readonly string[]> = {
  received: ["Request received"],
  under_review: ["Under review"],
  verification: ["Email checked", "Business authority checked"],
  offer_preparation: ["Offer recorded"],
  awaiting_customer: ["Acceptance recorded", "Offer accepted", "Payment recorded"],
  service_setup: ["Service setup recorded"],
  ready: ["Ready for use"],
  declined: [],
  closed: [],
}

function stepState(request: OnboardingRequestView, stage: OnboardingStage): "complete" | "current" | "upcoming" {
  if (request.stage === "declined" || request.stage === "closed") return "upcoming"
  if (request.stage === stage) return "current"
  const evidence = STEP_EVIDENCE[stage]
  const recorded = stage === "verification"
    ? evidence.every(item => request.completed.includes(item))
    : evidence.some(item => request.completed.includes(item))
  return recorded ? "complete" : "upcoming"
}

function RequestProgress({ request }: { request: OnboardingRequestView }) {
  const closed = request.stage === "declined" || request.stage === "closed"
  const setupPending = request.stage === "service_setup"
    && request.nextStep === "Payment is recorded. Service setup has not started."
    && !request.completed.includes("Service setup recorded")
  const steps = STEPS.map(step => step.stage === "service_setup" && setupPending
    ? { ...step, label: "Setup pending" }
    : step)
  const received = when(request.receivedAt)
  const updated = when(request.updatedAt)
  return (
    <article className="onboarding-request">
      <header>
        <p className="onboarding-kicker">{request.product}</p>
        <h2>{setupPending ? "Setup pending" : request.statusLabel}</h2>
        <StateBanner tone={request.customerActionRequired ? "action" : "pending"}>
          {request.customerActionRequired ? "Action needed from you." : "Waiting for us."} {request.nextStep}
        </StateBanner>
      </header>
      {request.businessName ? (
        <section aria-labelledby={`business-${request.receivedAt}`}>
          <h3 id={`business-${request.receivedAt}`}>Business</h3>
          <p>{request.businessName}</p>
          {request.locations && request.locations.length > 0 ? (
            <>
              <h3>Selected locations</h3>
              <ul>
                {request.locations.map(location => <li key={location}>{location}</li>)}
              </ul>
            </>
          ) : null}
        </section>
      ) : null}
      <section aria-labelledby={`done-${request.receivedAt}`}>
        <h3 id={`done-${request.receivedAt}`}>Completed</h3>
        <ul>
          {request.completed.map(item => <li key={item}>{item}</li>)}
        </ul>
      </section>
      {closed ? <p>This request is closed. Later setup stages are not shown.</p> : (
        <ol className="portal-progress onboarding-steps" aria-label={`${request.product} progress`}>
          {steps.map((step, index) => {
            const state = stepState(request, step.stage)
            return (
              <li
                key={step.stage}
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
      {commercialOfferReadEnabled() && request.offerRef && request.offerState ? (
        <p>
          <a className="portal-button" href={`/portal/onboarding/offer/${request.offerRef}`}>
            {request.offerState === "eligible" ? "Review offer" : "View accepted offer"}
          </a>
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
      <PageHeading title="Setup progress" />
      <StateBanner tone="pending">
        We couldn&apos;t load setup progress just now. This does not say whether a request is in progress.
      </StateBanner>
      <SupportLinks />
    </div>
  )
}

export function OnboardingView({ requests }: { requests: readonly OnboardingRequestView[] }) {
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
          <h1>Setup progress</h1>
          <p className="lead">
            This page shows Telloya and Complete requests already on your account.
            It does not accept an offer, take a payment, or open a service.
          </p>
        </div>
      </div>
      {requests.length === 0 ? (
        <StateBanner tone="neutral">There is no Telloya or Complete setup request on this account.</StateBanner>
      ) : requests.map(request => (
        <RequestProgress key={`${request.product}-${request.businessName ?? "account"}-${request.receivedAt}`} request={request} />
      ))}
      <section className="onboarding-help" aria-labelledby="onboarding-help">
        <h2 id="onboarding-help">Need help?</h2>
        <p>Contact ProfileRelaunch if you are waiting for a step or something on this page looks wrong.</p>
        <SupportLinks email={legalIdentity.contactEmail} contactHref={`${brandSiteUrl}/contact`} />
      </section>
    </div>
  )
}

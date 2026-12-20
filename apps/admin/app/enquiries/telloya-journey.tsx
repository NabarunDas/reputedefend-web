import { formatUkDateTime } from "@/lib/admin/activity"
import {
  telloyaJourneyProgress,
  telloyaPlanInterestLabel,
  telloyaStageLabels,
  type TelloyaJourneyProgress,
  type TelloyaJourneySnapshot,
  type TelloyaOfferProgress,
  type TelloyaSetupProgress,
} from "@/lib/commercial/telloya-admin-journey"
import { formatGbpPence, previewTelloyaOffer } from "@/lib/commercial/telloya-offer"
import { telloyaSetupChecklist, type TelloyaSetupStep } from "@/lib/commercial/telloya-setup"
import { formatGbpPrice, managedBusinessNumberAddon } from "../../../telloya/lib/pricing"
import { Notice } from "../ui"
import { TelloyaDemoForm, type TelloyaDemoHandoffPrefill } from "./telloya-demo-form"
import { TelloyaOfferActions, type TelloyaOfferPanel } from "./telloya-offer-actions"

const STAGE_STATUS_LABELS = {
  complete: "Completed",
  current: "Current",
  upcoming: "Upcoming",
} as const

function demoWhenLabel(iso: string | null, timezone: string): string | null {
  if (!iso) return null
  return formatUkDateTime(iso, timezone)
}

const ACCEPTED_STATES = new Set(["ACCEPTED", "PAYMENT_PENDING", "ACTIVE", "PAUSED", "PAST_DUE", "CANCEL_AT_PERIOD_END"])
const PAID_STATES = new Set(["ACTIVE", "PAUSED", "PAST_DUE", "CANCEL_AT_PERIOD_END"])
const SETUP_STEPS: Record<string, TelloyaSetupStep[]> = {
  NUMBER_REQUIRED: ["preferences", "ai"],
  FORWARDING_REQUIRED: ["preferences", "ai", "number"],
  TEST_REQUIRED: ["preferences", "ai", "number", "forwarding"],
  AWAITING_CONFIRMATION: ["preferences", "ai", "number", "forwarding", "test_call"],
  READY_FOR_PROVIDER_VERIFICATION: ["preferences", "ai", "number", "forwarding", "test_call", "customer_connection"],
}

function setupProgress(state: string | null | undefined): TelloyaSetupProgress {
  if (state === "LIVE") return "active"
  if (state === "READY_FOR_PROVIDER_VERIFICATION") return "ready"
  if (state === "TEST_REQUIRED" || state === "AWAITING_CONFIRMATION") return "testing"
  if (state && state !== "NOT_STARTED") return "preparing"
  return "none"
}

export function TelloyaStageBanner({ progress }: { progress: TelloyaJourneyProgress }) {
  const followUp = progress.followUp !== "No follow-up deadline recorded." ? progress.followUp : null
  return <section className="panel telloya-stage-banner" aria-labelledby="telloya-stage-banner-title">
    <p className="eyebrow">Current stage</p>
    <h2 id="telloya-stage-banner-title">{telloyaStageLabels[progress.current]}</h2>
    <Notice tone={progress.next.startsWith("Record and verify the purchasing establishment") ? "warning" : "info"}>
      <p><strong>Next required action.</strong> {progress.next}</p>
    </Notice>
    {followUp ? <p>Administrator follow-up: {followUp}</p> : null}
    <p className="muted">{progress.owner}</p>
  </section>
}

function persistedJourney(snapshot: TelloyaJourneySnapshot, demo: TelloyaDemoPanel, offer: TelloyaOfferPanel): TelloyaJourneySnapshot {
  const next: TelloyaJourneySnapshot = { ...snapshot }
  if (demo.availability === "ready") next.demoStatus = demo.status
  if (offer.availability !== "ready") return next
  const accepted = ACCEPTED_STATES.has(offer.state)
  const offerStatus: TelloyaOfferProgress = offer.amendments.some(item => item.status === "REQUESTED")
    ? "amendment"
    : offer.state === "DRAFT"
      ? "draft"
      : offer.state === "OFFERED"
        ? offer.emailQueued ? "sent" : "prepared"
        : accepted
          ? "accepted"
          : "none"
  next.offerStatus = offerStatus
  next.agreementAccepted = offer.agreementAccepted ?? accepted
  next.paymentStatus = offer.paymentStatus ?? (PAID_STATES.has(offer.state) ? "paid" : offer.state === "PAYMENT_PENDING" ? "verifying" : "none")
  next.setupStatus = setupProgress(offer.provisionState)
  return next
}

export type TelloyaDemoPanel =
  | { availability: "closed" }
  | { availability: "unavailable" }
  | {
      availability: "ready"
      enquiryId: string
      status: "NOT_BOOKED" | "BOOKED" | "COMPLETED"
      version: number
      scheduledAt: string | null
      completedAt: string | null
      timezone: string
    }

export function TelloyaJourney({ snapshot, demo = { availability: "closed" }, offer = { availability: "closed" }, offerFirst = false, demoHandoff }: { snapshot: TelloyaJourneySnapshot; demo?: TelloyaDemoPanel; offer?: TelloyaOfferPanel; offerFirst?: boolean; demoHandoff?: TelloyaDemoHandoffPrefill }) {
  const progress = telloyaJourneyProgress(persistedJourney(snapshot, demo, offer))
  if (!progress) return null
  const preview = previewTelloyaOffer(snapshot.planTier, snapshot.guardLocationCount)
  const paid = offer.availability === "ready" && (offer.paymentStatus === "paid" || PAID_STATES.has(offer.state))
  const setup = telloyaSetupChecklist({
    initialInvoicePaid: paid,
    completed: offer.availability === "ready" ? SETUP_STEPS[offer.provisionState ?? ""] ?? [] : [],
  })
  const bookedLabel = demo.availability === "ready" ? demoWhenLabel(demo.scheduledAt, demo.timezone) : null
  const completedLabel = demo.availability === "ready" ? demoWhenLabel(demo.completedAt, demo.timezone) : null
  const demoZone = demo.availability === "ready" && demo.timezone ? ` (${demo.timezone})` : ""
  const planInterest = telloyaPlanInterestLabel(snapshot.planTier)
  const managedPrice = formatGbpPrice(managedBusinessNumberAddon.monthlyPriceGbp)
  const demoCurrent = progress.current === "demo"
  const setupCurrent = progress.current === "setup"
  const demoCompleted = demo.availability === "ready" && demo.status === "COMPLETED"
  const demoBody = <>
    <p>Status starts at not booked. A completed demonstration is recorded only after it has actually finished. This does not book, place, or provision a Retell demonstration.</p>
    {demo.availability === "closed" && <p>Mark demo booked and Complete demo stay closed until <code>TELLOYA_ADMIN_JOURNEY_ENABLED</code> is exactly <code>true</code> on this Preview. The legacy Product → Customer wizard is not the normal Telloya path.</p>}
    {demo.availability === "unavailable" && <p>This deployment does not have the demonstration record. Nothing was saved.</p>}
    {demo.availability === "ready" && <>
      <p>Status {demo.status === "NOT_BOOKED" ? "not booked" : demo.status === "BOOKED" ? "booked" : "completed"}. Record version {demo.version}.</p>
      {bookedLabel && <p>Booked for {bookedLabel}{demoZone}.</p>}
      {completedLabel && <p>Completed at {completedLabel}{demoZone}.</p>}
      <TelloyaDemoForm enquiryId={demo.enquiryId} version={demo.version} status={demo.status} timezone={demo.timezone} handoff={demoHandoff} />
    </>}
    {demo.availability !== "ready" && <p><button type="button" disabled>Mark demo booked</button> <button type="button" disabled>Complete demo &amp; confirm offer details</button></p>}
  </>
  const setupBody = <p>{setup.next} Going live stays blocked until the voice safety gates are verified. Recording a number or forwarding instructions does not turn forwarding on and does not place a call.</p>
  return <section className="panel" aria-labelledby="telloya-journey-title">
    <h2 id="telloya-journey-title">Telloya progress</h2>
    <p>{progress.requestLabel} · {progress.planLabel}</p>
    <ol className="telloya-journey-stages" aria-label="Telloya progress">
      {progress.stages.map((stage, index) => <li
        key={stage.id}
        className={`setup-stage telloya-journey-stage is-${stage.state}`}
        aria-current={stage.state === "current" ? "step" : undefined}
      >
        <div className="telloya-journey-step">
          <span className="setup-stage-index" aria-hidden="true">{stage.state === "complete" ? "✓" : index + 1}</span>
          <span>
            <strong>{stage.label}</strong>
            <span className="setup-stage-state">{STAGE_STATUS_LABELS[stage.state]}</span>
          </span>
        </div>
      </li>)}
    </ol>
    <Notice tone={progress.next.startsWith("Record and verify the purchasing establishment") ? "warning" : "info"}>
      <p><strong>Next step.</strong> {progress.next}</p>
    </Notice>
    <p>{progress.owner}{progress.followUp !== "No follow-up deadline recorded." ? ` · ${progress.followUp}` : ""}</p>
    {demoCurrent || !demoCompleted ? <>
      <h3>Offline demonstration</h3>
      {demoBody}
    </> : <details>
      <summary>Completed demonstration</summary>
      {demoBody}
    </details>}
    {!offerFirst && <>
      <h3>Offer preview</h3>
      <p>Preview / test only, not available to customers</p>
      <p>Catalogue display only. This is not an approved offer, and Send stays closed until an approved plan, service agreement, and tax treatment exist.</p>
      {preview?.planAmountPence != null
        ? <p>{planInterest} base plan: {formatGbpPrice((preview.planAmountPence ?? 0) / 100)}/month.</p>
        : null}
      <p>Managed Business Number: optional {managedPrice}/month if selected in the commercial offer.</p>
      <p>Customer preference does not constitute acceptance or authorise a charge.</p>
      {preview?.monthlyTotalPence !== null && preview?.monthlyTotalPence !== undefined
        ? <p>Illustrative monthly total {formatGbpPence(preview.monthlyTotalPence)} for {preview.planCode}, including {formatGbpPence(preview.guardAmountPence)} for {preview.guardLocations} Guard locations. One voice location and one number. Overage is off. Managed Business Number is not included in this total.</p>
        : <p>No illustrative total is available until a plan is confirmed.</p>}
      <TelloyaOfferActions offer={offer} />
      {offer.availability !== "ready" && <p><button type="button" disabled>Send offer</button></p>}
    </>}
    {offerFirst && <p>The personalised offer workspace below is the next Admin step after a completed demonstration.</p>}
    {setupCurrent ? <>
      <h3>Setup</h3>
      {setupBody}
    </> : <details>
      <summary>Setup history</summary>
      {setupBody}
    </details>}
  </section>
}

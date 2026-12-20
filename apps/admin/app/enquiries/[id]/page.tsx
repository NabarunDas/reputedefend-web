import Link from "next/link"
import { SetEnquiryLine } from "../../admin-enquiry-line"
import { requireStaff } from "@/lib/require-staff"
import { getEnquiry, getInvitationMail, getOnboarding, getTelloyaDemo, getTelloyaDemoAuthorityStatus, getTelloyaOffer, getTelloyaOfferDraft } from "@/lib/enquiries/queries"
import { invitationDispatchEnabled } from "@/lib/commercial/invitation-dispatch"
import { loadBusinessPurchaserReadiness } from "@/lib/commercial/purchaser-readiness-command"
import { buildTelloyaSalesWorkspace } from "@/lib/commercial/telloya-sales-context"
import { unavailableQuoteReadiness } from "@/lib/case-journey/quote-readiness"
import { enquiryStates, emailStates } from "@/lib/enquiries/model"
import { humanCountryLabel, isNumericLocationCount, isTelloyaEnquiry, leftoverTelloyaDetails, telloyaEnquiryKindLabel } from "@/lib/enquiries/telloya-presentation"
import { ukDate } from "@/lib/admin/activity"
import { safeWebUrl } from "@/lib/records/model"
import { EnquiryWebsiteRow } from "../enquiry-website"
import { TriageForm, ConversionForm } from "../forms"
import { OnboardingPanel } from "../onboarding"
import { TelloyaEnquiryInterest } from "../telloya-interest"
import { TelloyaJourney, TelloyaStageBanner } from "../telloya-journey"
import { TelloyaOfferWorkspace } from "../telloya-offer-workspace"
import { telloyaJourneyProgress } from "@/lib/commercial/telloya-admin-journey"
import { telloyaManagedBusinessNumberEnabled } from "../../../../telloya/lib/managed-business-number"
import { Badge, PageHeader } from "../../ui"

export const metadata = { title: "Enquiry" }
export default async function Enquiry({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff(); const { id } = await params, e = await getEnquiry(id), onboarding = await getOnboarding(id), p = e.payload
  const dispatchEnabled = invitationDispatchEnabled()
  const managedBusinessNumberEnabled = telloyaManagedBusinessNumberEnabled()
  const demo = p.source === "telloya" ? await getTelloyaDemo(id) : { availability: "closed" as const }
  const offer = p.source === "telloya" ? await getTelloyaOffer(id) : { availability: "closed" as const }
  const draft = p.source === "telloya" ? await getTelloyaOfferDraft(id, p.planTier) : { availability: "closed" as const }
  const demoStatus = demo.availability === "ready" ? demo.status : null
  const telloyaSource = p.source === "telloya"
  const authorityStatus = telloyaSource && demoStatus === "COMPLETED"
    ? await getTelloyaDemoAuthorityStatus(id)
    : null
  const invitationMail = dispatchEnabled && onboarding.supported && onboarding.invitationReady && !onboarding.emailVerified
    ? await getInvitationMail(id)
    : null
  const draftPlanTier = draft.availability === "ready" ? draft.planTier : null
  const salesWorkspace = buildTelloyaSalesWorkspace({
    payload: p,
    demoStatus,
    onboarding,
    offer,
    draftPlanTier,
    authorityStatus,
  })
  const purchaserReadiness = telloyaSource && onboarding.supported && onboarding.request?.businessId
    ? await loadBusinessPurchaserReadiness(onboarding.request.businessId)
    : unavailableQuoteReadiness
  const telloyaOfferFirst = Boolean(salesWorkspace && demoStatus === "COMPLETED")
  /** Telloya sales journey is primary; the Product→… wizard stays available only as advanced recovery. */
  const demoteLegacyOnboarding = telloyaSource
  const telloyaLine = isTelloyaEnquiry(p)
  const kindLabel = telloyaEnquiryKindLabel(p)
  const leftoverDetails = telloyaLine ? leftoverTelloyaDetails(p.details, p) : p.details
  const needsAttestation = demoStatus === "COMPLETED"
    && (authorityStatus === "missing" || authorityStatus === null)
    && !(onboarding.supported && onboarding.membership === "verified")
  const offerStatus = offer.availability === "ready"
    ? (offer.amendments.some(item => item.status === "REQUESTED")
      ? "amendment" as const
      : offer.state === "DRAFT"
        ? "draft" as const
        : offer.state === "OFFERED"
          ? (offer.emailQueued ? "sent" as const : "prepared" as const)
          : ["ACCEPTED", "PAYMENT_PENDING", "ACTIVE", "PAUSED", "PAST_DUE", "CANCEL_AT_PERIOD_END"].includes(offer.state)
            ? "accepted" as const
            : "none" as const)
    : "none" as const
  const stageProgress = telloyaJourneyProgress({
    source: p.source,
    requestIntent: p.requestIntent,
    planTier: p.planTier,
    connectionPreference: p.connectionPreference,
    assigned: e.assigned,
    nextAction: e.nextAction,
    nextActionAt: e.nextActionAt,
    demoStatus: demoStatus ?? undefined,
    offerStatus,
    purchaserStatus: telloyaSource && onboarding.supported && onboarding.request?.businessId
      ? purchaserReadiness.status
      : undefined,
  })
  const locationNote = (p.locations || "").trim()
  const usableLocationNote = locationNote && !isNumericLocationCount(locationNote) ? locationNote : ""
  const adminFollowUp = stageProgress?.followUp && stageProgress.followUp !== "No follow-up deadline recorded."
    ? stageProgress.followUp
    : null
  return <section className="page">
    {telloyaLine ? <SetEnquiryLine line="telloya" /> : <SetEnquiryLine line="recovery" />}
    <Link className="back-link" href={telloyaLine ? "/telloya/pipeline" : "/enquiries"}>
      {telloyaLine ? "Back to sales pipeline" : "Back to enquiries"}
    </Link>
    <PageHeader 
      title={e.enquiryRef || p.subject || kindLabel} 
      description={<>{e.enquiryRef && `${kindLabel} · `}{enquiryStates[e.status]} · {e.assigned ? "Assigned to administrator" : "Unassigned"} · {ukDate(e.createdAt)}</>} 
    />
    {stageProgress && <TelloyaStageBanner progress={stageProgress} />}
    <section className="panel">
      <h2>Contact and business</h2>
      <dl className="enquiry-facts">
        <dt>Name</dt><dd>{p.fullName}</dd>
        <dt>Email</dt><dd>{p.email || "Not recorded"}</dd>
        <dt>Phone</dt><dd>{p.phone || "Not recorded"}</dd>
        <dt>Business</dt><dd>{p.businessName || "Not recorded"}</dd>
        {p.country && <><dt>Country</dt><dd>{humanCountryLabel(p.country)}</dd></>}
        {telloyaLine && p.trade && <><dt>Trade or service</dt><dd>{p.trade}</dd></>}
        {telloyaLine && usableLocationNote && <><dt>Location note</dt><dd>{usableLocationNote}</dd></>}
        <EnquiryWebsiteRow value={p.websiteUrl} />
      </dl>
      {leftoverDetails ? <p className="preserve-lines">{leftoverDetails}</p> : null}
      {([["Business Profile", p.businessProfileUrl], ["Review", p.reviewUrl]] as const).map(([label, value]) => { const url = safeWebUrl(value); return url ? <p key={label}><a href={url} target="_blank" rel="noopener noreferrer">Open {label} (new tab)</a></p> : null })}
    </section>
    <TelloyaEnquiryInterest payload={p} enquiryRef={e.enquiryRef} enquiryId={e.id} version={e.version} />
    <TelloyaJourney snapshot={{
      source: p.source,
      requestIntent: p.requestIntent,
      planTier: p.planTier,
      connectionPreference: p.connectionPreference,
      guardLocationCount: p.guardLocationCount,
      assigned: e.assigned,
      nextAction: e.nextAction,
      nextActionAt: e.nextActionAt,
      purchaserStatus: telloyaSource && onboarding.supported && onboarding.request?.businessId
        ? purchaserReadiness.status
        : undefined,
    }} demo={demo} offer={offer} offerFirst={telloyaOfferFirst} demoHandoff={{
      businessName: p.businessName || "",
      locationHint: usableLocationNote,
      country: p.country || "United Kingdom",
      representativeName: p.fullName || "",
      contactVerified: onboarding.supported ? onboarding.contactVerified : false,
      emailVerified: onboarding.supported ? onboarding.emailVerified : false,
      needsAttestation,
    }} />
    {salesWorkspace && demoStatus === "COMPLETED" && <TelloyaOfferWorkspace
      enquiryId={e.id}
      workspace={salesWorkspace}
      offer={offer}
      onboarding={onboarding}
      draft={draft}
      purchaserReadiness={purchaserReadiness}
      businessName={p.businessName}
      country={p.country}
      locationHint={usableLocationNote}
      connectionPreference={p.connectionPreference}
      managedBusinessNumberEnabled={managedBusinessNumberEnabled}
    />}
    <section className="panel">
      <h2>Email status</h2>
      <p>Internal notification: {emailStates[e.internalStatus]}<br />Customer acknowledgement: {emailStates[e.ackStatus]}</p>
      <p className="muted">The enquiry is saved regardless of email delivery. “Accepted” means the provider accepted the message, not that it reached the inbox. Check unconfirmed outcomes before sending another message.</p>
    </section>
    <section className="panel">
      <h2>Follow-up</h2>
      <p>{adminFollowUp || "No administrator follow-up recorded."}</p>
      {e.status !== "converted" && <TriageForm key={e.version} enquiry={e} />}
    </section>
    {onboarding.supported && demoteLegacyOnboarding && <details className="panel">
      <summary>Advanced / Internal onboarding details</summary>
      <p className="muted">The Product → Customer → Business → Locations wizard is not the normal Telloya journey. Use Mark demo booked and Complete demo above, then the personalised offer workspace. Open this only for exceptional manual recovery.</p>
      <OnboardingPanel view={onboarding} enquiryId={e.id} open={["new", "open", "waiting"].includes(e.status)} businessName={p.businessName} country={p.country} dispatchEnabled={dispatchEnabled} invitationMail={invitationMail} />
    </details>}
    {onboarding.supported && !demoteLegacyOnboarding && <OnboardingPanel view={onboarding} enquiryId={e.id} open={["new", "open", "waiting"].includes(e.status)} businessName={p.businessName} country={p.country} dispatchEnabled={dispatchEnabled} invitationMail={invitationMail} />}
    {e.status === "converted" ? <section className="panel"><h2>Linked work</h2><p>{e.caseRef ? <Link href={`/cases/${e.caseId}`}>Case {e.caseRef}</Link> : `Relaunch Guard request ${e.monitoringId}`}</p><p>Continue this work through the case or monitoring workflow. This enquiry stays linked for its history.</p></section> : !onboarding.supported && ["new", "open", "waiting"].includes(e.status) && <details className="panel"><summary>Create work from this enquiry</summary><ConversionForm key={e.version} enquiry={e} /></details>}
    <section className="panel">
      <h2>History</h2>
      <p className="muted">Latest 100 events, newest first.</p>
      <ol className="history-list">{e.events.map(event => <li key={event.id}><Badge tone="neutral">{event.event === "received" ? "Enquiry received" : event.event === "triaged" ? "Triage updated" : "Converted to work"}</Badge> · {ukDate(event.createdAt)}{event.note && <p className="preserve-lines">{event.note}</p>}</li>)}</ol>
    </section>
  </section>
}

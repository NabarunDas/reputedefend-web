"use client"

import Link from "next/link"
import { ukDate } from "@/lib/admin/activity"
import type { SetupCommandFlags } from "@/lib/commercial/setup-command-flags"
import type { CommercialProviderLane } from "@/lib/commercial/provider-lane"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"
import {
  activationLocationDetail,
  historicallyActivated,
  isSetupStage,
  resolveSetupAction,
  setupActionActorLabel,
  setupJourney,
  setupSelectedStepEyebrow,
  type SetupStageId,
} from "@/lib/commercial/setup-journey"
import { setupServiceLabel } from "@/lib/commercial/telloya-service-status"
import { preferenceReviewStatusLabel } from "@/lib/commercial/setup-queue-shared"
import { Badge, Notice } from "../../ui"
import {
  SetupAssistancePanel,
  SetupConsultationPanel,
  SetupPreferenceReviewPanel,
  SetupQuestionnairePanel,
} from "./setup-enrichment-panels"
import {
  AdoptSetupPreferences,
  BeginSetup,
  ConfirmAiConfiguration,
  ConfirmPreferences,
  InitiateAgentTestCall,
  RecordForwardingInstructions,
  RecordNumberAllocation,
  ReleaseTestNumber,
  VerifyAgentTestCall,
} from "./setup-queue-view"
import { ActivationReadinessList, ConnectionVerification, TelloyaActivationControls } from "./connection-verification"
import { ReceptionistDemonstration } from "./receptionist-demonstration"
import { ManagedNumberSetupPanel } from "./managed-number-setup"

function money(minor: number): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(minor / 100)
}

export function SetupJourneyView({
  item,
  requestedStage,
  flags,
}: {
  item: SetupQueueItem
  requestedStage: string | null
  flags: SetupCommandFlags
}) {
  const journey = setupJourney(item, flags.providerLane)
  const selected = isSetupStage(requestedStage) ? requestedStage : journey.current
  const stage = journey.stages.find(entry => entry.id === selected) ?? journey.stages.find(entry => entry.state === "current") ?? journey.stages[0]
  const showingCurrent = stage?.id === journey.current
  const action = resolveSetupAction(item, flags.providerLane)
  const command = action.command
  const locationNames = item.locations.map(location => location.locationName).filter(Boolean)
  const complete = journey.stages.filter(entry => entry.state === "complete").length
  const onboardingFinished = historicallyActivated(item)
  const outstandingLocations = onboardingFinished
    ? []
    : item.preferenceProgress?.locations.filter(location => !location.confirmed) ?? []
  const currentIndex = Math.max(0, journey.stages.findIndex(entry => entry.id === journey.current))
  const selectedIndex = Math.max(0, journey.stages.findIndex(entry => entry.id === stage?.id))

  return <div className="entity-workspace">
    <header className="entity-header">
      <div>
        <h1>{item.businessName}</h1>
        <p>{item.customerName} · {item.reference} · {item.product}</p>
      </div>
      <Badge tone={item.operationalStatus === "active" ? "success" : item.operationalStatus === "suspended" ? "warning" : item.operationalStatus === "not_started" ? "warning" : "info"}>
        {setupServiceLabel({
          operationalStatus: item.operationalStatus,
          checklist: item.checklist,
          providerLane: flags.providerLane,
        })}
      </Badge>
    </header>
    <p className="setup-progress" aria-label={`Setup progress, ${complete} of ${journey.stages.length} complete`}>
      <span>{onboardingFinished ? "Onboarding complete" : `Step ${currentIndex + 1} of ${journey.stages.length}`}</span>
      <span className="setup-progress-track" aria-hidden="true">
        {journey.stages.map(entry => <span key={entry.id} className={`setup-progress-mark is-${entry.state}${entry.id === stage?.id ? " is-selected" : ""}`} />)}
      </span>
      <span>{stage?.label}</span>
    </p>
    {item.operationalStatus === "active" ? <Notice tone="info">{flags.providerLane === "dev"
      ? "This service is active for authorised DEV testing. It is not production live answering. Manage activation and the allocated number here. Do not begin onboarding again."
      : "This service is active. Manage activation and the allocated number here. Do not begin onboarding again."}</Notice> : null}
    {item.operationalStatus === "suspended" && onboardingFinished ? <Notice tone="warning">{flags.providerLane === "dev"
      ? "This service is suspended after activation. Renew a DEV operational grant or use activation controls. Do not begin onboarding again."
      : "This service is suspended after activation. Use activation controls. Do not begin onboarding again."}</Notice> : null}
    {item.operationalStatus === "suspended" && !onboardingFinished ? <Notice tone="warning">This service is suspended. Onboarding is not complete. Outstanding setup stays on this journey.</Notice> : null}
    {outstandingLocations.length > 0 ? <p className="setup-outstanding">
      Customer review is separate from location adoption. Still to record: {outstandingLocations.map(location => location.locationName).join(", ")}.
    </p> : null}
    <div className="setup-journey">
      <section className="setup-current" aria-labelledby="setup-current-title">
        <p className="eyebrow">{setupSelectedStepEyebrow({ onboardingFinished, selectedIndex, currentIndex })}</p>
        <dl className="setup-current-meta">
          <div><dt>Who acts</dt><dd>{setupActionActorLabel(action, onboardingFinished)}</dd></div>
          <div><dt>Current action</dt><dd>{action.title}</dd></div>
        </dl>
        <h2 id="setup-current-title">{stage?.label}</h2>
        <p>{stage?.note}</p>
        {journey.current && !showingCurrent ? <p className="muted">The current action remains {action.title}.{stage?.id === "preferences" ? " You can still review and correct business preferences here. A saved correction keeps version history and asks the customer to reconfirm." : " This view does not repeat the other forms."}</p> : null}
        {action.id === "unsupported" ? <Notice tone="warning">{action.explanation} <Link href={action.recoveryHref}>Return to customer setup</Link></Notice> : null}
        <LocationProgress item={item} stage={stage?.id ?? "payment"} providerLane={flags.providerLane} />
        {showingCurrent ? <PrimaryCommand item={item} command={command} flags={flags} /> : <StageEvidence item={item} stage={stage?.id ?? "payment"} />}
        {stage?.id === "number" && flags.releaseTestNumberEnabled && flags.providerLane === "dev" && !showingCurrent
          ? <ReleaseTestNumber item={item} providerLane={flags.providerLane} explainUnavailable />
          : null}
        {stage?.id === "preferences" ? <PreferenceSources item={item} /> : null}
      </section>
      <details className="setup-stages-panel">
        <summary>Full setup journey, {complete} of {journey.stages.length} complete</summary>
        <ol className="setup-stages" aria-label={`Setup journey, ${complete} of ${journey.stages.length} complete`}>
          {journey.stages.map((entry, index) => <li key={entry.id} className={`setup-stage is-${entry.state}${entry.id === stage?.id ? " is-selected" : ""}`}>
            <Link href={`/telloya/setup/${encodeURIComponent(item.reference)}?stage=${entry.id}`} aria-current={entry.id === stage?.id ? "page" : undefined}>
              <span className="setup-stage-index">{index + 1}</span>
              <span>
                <strong>{entry.label}</strong>
                <span className="setup-stage-state">{stateLabel(entry.state, onboardingFinished)}</span>
              </span>
            </Link>
          </li>)}
        </ol>
      </details>
    </div>
    <p>
      <Link href={`/telloya/setup/${encodeURIComponent(item.reference)}?stage=preferences`}>
        Review and correct business preferences
      </Link>
    </p>
    <details className="setup-record">
      <summary>Subscription and recorded progress</summary>
      <dl className="entity-meta">
        <div><dt>Subscription</dt><dd>{money(item.monthlyPriceMinor)} a month</dd></div>
        <div><dt>Locations</dt><dd>{locationNames.length ? locationNames.join(", ") : "No location on this subscription"}</dd></div>
        <div><dt>Payment</dt><dd>Verified · {ukDate(item.paymentConfirmedAt)}</dd></div>
        <div><dt>Customer review</dt><dd>{preferenceSummary(item)}</dd></div>
      </dl>
    </details>
  </div>
}

function preferenceSummary(item: SetupQueueItem): string {
  const review = item.preferenceReviewStatus === "confirmed"
    ? "Customer confirmed"
    : preferenceReviewStatusLabel(item.preferenceReviewStatus)
  const progress = item.preferenceProgress
  if (!progress) return review
  const finished = item.operationalStatus === "active" || item.operationalStatus === "suspended"
  const outstanding = finished
    ? []
    : progress.locations.filter(location => !location.confirmed).map(location => location.locationName)
  if (outstanding.length) return `${review}. ${progress.confirmedCount} of ${progress.locationCount} locations recorded. Outstanding: ${outstanding.join(", ")}`
  return `${review}. ${progress.confirmedCount} of ${progress.locationCount} locations recorded`
}

function stateLabel(state: string, onboardingFinished: boolean): string {
  if (state === "complete") return "Complete"
  if (state === "current") return "Current"
  if (state === "pending") return onboardingFinished ? "Not recorded" : "Not started"
  if (state === "unavailable") return "Not recorded"
  return "Unknown"
}

function LocationProgress({
  item,
  stage,
  providerLane,
}: {
  item: SetupQueueItem
  stage: SetupStageId
  providerLane: CommercialProviderLane | null
}) {
  const rows = locationRows(item, stage, providerLane)
  if (!rows.length) return <p className="muted">No per-location record is available for this step. The subscription location list is not treated as one location’s progress.</p>
  return <div className="table-scroll" role="region" aria-label="Location progress" tabIndex={0}>
    <table>
      <caption>Each location on this subscription. One location does not stand for the others.</caption>
      <thead><tr><th scope="col">Location</th><th scope="col">This step</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id} className={row.detail === "Not confirmed" ? "is-outstanding" : undefined}><td>{row.name}</td><td>{row.detail}</td></tr>)}</tbody>
    </table>
  </div>
}

function configurationDetail(status: "needed" | "review" | "recorded") {
  if (status === "recorded") return "Configuration recorded"
  if (status === "review") return "Needs review"
  return "Not recorded"
}

function allocationDetail(status: "needed" | "review" | "recorded") {
  if (status === "recorded") return "Number recorded"
  if (status === "review") return "Needs review"
  return "Not recorded"
}

function forwardingDetail(status: "needed" | "draft" | "review" | "shared") {
  if (status === "shared") return "Instructions shared"
  if (status === "draft") return "Draft saved"
  if (status === "review") return "Needs review"
  return "Not recorded"
}

function demonstrationDetail(location: { demonstrationStatus: string; acceptanceStatus: string }): string {
  if (location.acceptanceStatus === "accepted") return "Customer accepted this configuration"
  if (location.acceptanceStatus === "changes_requested") return "Customer asked for changes"
  if (location.demonstrationStatus === "approval_requested") return "Waiting for customer approval"
  if (location.demonstrationStatus === "completed") return "Demonstration recorded"
  if (location.demonstrationStatus === "arranged") return "Demonstration arranged"
  return "Demonstration not arranged"
}

function connectionDetail(status: string, guideAcknowledged = false): string {
  if (status === "failed") return "Connection check failed"
  if (status === "forwarding_confirmed") return "Customer says forwarding is configured"
  if (status === "withdrawn") return "Customer withdrew the confirmation"
  if (guideAcknowledged) return "Customer acknowledged the provider guide. Forwarding is not confirmed."
  return "Connection check pending"
}

function testDetail(status: string) {
  if (status === "passed" || status === "VERIFIED_PASSED") return "Passed"
  if (status === "failed" || status === "VERIFIED_FAILED") return "Did not pass"
  if (status === "pending" || status === "PENDING_VERIFICATION") return "Waiting for verification"
  if (status === "review" || status === "REQUIRES_REVIEW") return "Needs review"
  if (status === "needed") return "Not recorded"
  return "Not recorded"
}

function locationRows(
  item: SetupQueueItem,
  stage: SetupStageId,
  providerLane: CommercialProviderLane | null,
): Array<{ id: string; name: string; detail: string }> {
  if (stage === "preferences" && item.preferenceProgress?.locations.length) {
    return item.preferenceProgress.locations.map(location => ({
      id: location.locationId,
      name: location.locationName,
      detail: location.confirmed ? "Preferences confirmed" : "Not confirmed",
    }))
  }
  if (stage === "configuration" && item.configurationProgress?.locations.length) {
    return item.configurationProgress.locations.map(location => ({
      id: location.locationId,
      name: location.locationName,
      detail: configurationDetail(location.status),
    }))
  }
  if (stage === "number" && item.allocationProgress?.locations.length) {
    return item.allocationProgress.locations.map(location => ({
      id: location.locationId,
      name: location.locationName,
      detail: location.e164 ? `${allocationDetail(location.status)} · ${location.e164}` : allocationDetail(location.status),
    }))
  }
  if (stage === "forwarding" && item.connectionMethod === "managed_business_number") {
    const progress = item.managedNumberProgress
    return item.locations.map(location => ({
      id: location.locationId,
      name: location.locationName,
      detail: progress
        ? [
            progress.assignedRecorded ? "Dedicated number recorded" : "Dedicated number not recorded",
            progress.destinationRecorded ? "Destination recorded" : "Destination not recorded",
            progress.testResult === "passed"
              ? "Routing tests passed"
              : progress.testResult === "failed"
                ? "Routing tests failed"
                : "Routing tests pending",
          ].join(" · ")
        : "Managed routing is not recorded for this location",
    }))
  }
  if (stage === "forwarding" && item.forwardingProgress?.locations.length) {
    return item.forwardingProgress.locations.map(location => ({
      id: location.locationId,
      name: location.locationName,
      detail: forwardingDetail(location.status),
    }))
  }
  if (stage === "testing" && item.testProgress?.locations.length) {
    return item.testProgress.locations.map(location => ({
      id: location.locationId,
      name: location.locationName,
      detail: location.latestOutcome ? testDetail(location.latestOutcome) : testDetail(location.status),
    }))
  }
  if (stage === "demonstration" && item.demonstrationProgress?.locations.length) {
    return item.demonstrationProgress.locations.map(location => ({
      id: location.locationId,
      name: location.locationName,
      detail: demonstrationDetail(location),
    }))
  }
  if (stage === "connection" && item.connectionProgress?.locations.length) {
    return item.connectionProgress.locations.map(location => ({
      id: location.locationId,
      name: location.locationName,
      detail: connectionDetail(location.verificationStatus, location.guideAcknowledged === true),
    }))
  }
  if (stage === "activation") {
    const outstanding = item.activationReadiness?.requirements.filter(requirement => requirement.status === "outstanding").length
    const finished = historicallyActivated(item)
    return item.locations.map(location => ({
      id: location.locationId,
      name: location.locationName,
      detail: activationLocationDetail({
        operationalStatus: item.operationalStatus,
        historicallyActivated: finished,
        outstanding,
        providerLane,
      }),
    }))
  }
  return item.locations.map(location => ({
    id: location.locationId,
    name: location.locationName,
    detail: "No step detail recorded for this location",
  }))
}

function PreferenceSources({ item }: { item: SetupQueueItem }) {
  return <>
    <p className="muted">The setup consultation is after payment. It is separate from the pre-sale demonstration and from a later customer demonstration.</p>
    <p className="muted">If the questionnaire changed after the consultation, the preference review lists that version difference with the other outstanding items. Compare the submitted answers and the consultation here before recording preferences. A confirmed snapshot is not changed from this page.</p>
    <SetupQuestionnairePanel item={item} />
    <SetupConsultationPanel item={item} />
    <SetupPreferenceReviewPanel item={item} />
  </>
}

function StageEvidence({ item, stage }: { item: SetupQueueItem; stage: SetupStageId }) {
  if (stage === "preferences") {
    return <dl className="evidence-dl">
      <div><dt>Questionnaire</dt><dd>{item.questionnaireStatus ?? "Not recorded"}</dd></div>
      <div><dt>Consultation</dt><dd>{item.consultationStatus ?? "Not recorded"}</dd></div>
      <div><dt>Assistance</dt><dd>{item.assistanceStatus ?? "Not recorded"}</dd></div>
      <div><dt>Confirmed locations</dt><dd>{item.preferenceProgress ? `${item.preferenceProgress.confirmedCount} of ${item.preferenceProgress.locationCount}` : "Not recorded"}</dd></div>
    </dl>
  }
  if (stage === "configuration") {
    const progress = item.configurationProgress
    return <p>{progress ? `${progress.recordedCount} recorded, ${progress.reviewCount} needing review, of ${progress.locationCount} locations.` : "No receptionist configuration is recorded."}</p>
  }
  if (stage === "number") {
    const progress = item.allocationProgress
    if (item.connectionMethod === "managed_business_number") {
      const assigned = item.managedNumberProgress?.assignedRecorded
      return <>
        <p>{assigned
          ? "The dedicated Managed Business Number is recorded. It is the customer-facing DID, not a separate Retell conversation-test number."
          : "Record the dedicated Managed Business Number customers will call. Do not allocate a separate Retell conversation-test number for this customer."}</p>
        <ManagedNumberSetupPanel item={item} />
      </>
    }
    return <p>{progress
      ? `${progress.recordedCount} numbers recorded of ${progress.locationCount} locations.`
      : "No telephone number is recorded."}</p>
  }
  if (stage === "forwarding") {
    if (item.connectionMethod === "managed_business_number") {
      return <>
        <p>Customer call-forwarding instructions are not used. Record the destination mobile and dedicated Managed Business Number. Saving that record does not mark telephone verification complete. Verification stays outstanding until the routing tests pass.</p>
        <ManagedNumberSetupPanel item={item} />
      </>
    }
    const progress = item.forwardingProgress
    return <p>{progress ? `${progress.sharedCount} shared, ${progress.reviewCount} needing review, ${progress.draftCount} saved as draft, of ${progress.locationCount} locations.` : "No forwarding instructions are recorded."}</p>
  }
  if (stage === "testing") {
    if (item.connectionMethod === "managed_business_number") {
      const result = item.managedNumberProgress?.testResult
      return <>
        <p>{result === "passed"
          ? "The 30-minute managed routing test is recorded. That is not customer acceptance or live answering."
          : "Verify VoIPline/Asterisk admission against the dedicated DID, then open a 30-minute routing test. Record observed AI fallback, caller identity, and two-way audio against the completed calls. Do not run a Retell conversation test for this customer."}</p>
        <ManagedNumberSetupPanel item={item} />
      </>
    }
    const progress = item.testProgress
    return <p>{progress ? `${progress.passedCount} passed, ${progress.failedCount} failed, ${progress.pendingCount} pending, of ${progress.locationCount} locations.` : "No controlled test is recorded."}</p>
  }
  if (stage === "payment") return <p>Verified initial settlement on {ukDate(item.paymentConfirmedAt)}. A later period is not shown as paid.</p>
  if (stage === "demonstration") {
    const progress = item.demonstrationProgress
    return <p>{progress ? `${progress.acceptedCount} accepted, ${progress.changesCount} asking for changes, ${progress.awaitingCount} awaiting a decision.` : "Customer demonstration progress is not recorded."}</p>
  }
  if (stage === "connection") {
    const progress = item.connectionProgress
    return <p>{progress ? progress.dependency : "Telephone connection progress is not recorded."}</p>
  }
  if (stage === "activation") return <>
    <ActivationReadinessList readiness={item.activationReadiness} reference={item.reference} />
    <TelloyaActivationControls item={item} />
  </>
  return <p>This step has no extra record on this page.</p>
}

function PrimaryCommand({ item, command, flags }: { item: SetupQueueItem; command: ReturnType<typeof resolveSetupAction>["command"]; flags: SetupCommandFlags }) {
  const lane = flags.providerLane
  if (command === "begin") {
    return flags.beginSetupEnabled
      ? <BeginSetup item={item} />
      : <Notice tone="blocked">Begin setup is not enabled. The payment record stays as it is.</Notice>
  }
  if (command === "assistance") return <SetupAssistancePanel item={item} explainUnavailable />
  if (command === "questionnaire" || command === "consultation" || command === "review") return null
  if (command === "preferences") {
    const adopted = item.preferenceReviewStatus === "confirmed"
    return <>
      {adopted && flags.confirmPreferencesEnabled
        ? <AdoptSetupPreferences item={item} explainUnavailable />
        : flags.confirmPreferencesEnabled
          ? <ConfirmPreferences item={item} explainUnavailable />
          : <Notice tone="blocked">Confirming business preferences is not enabled.</Notice>}
      {adopted ? <p className="muted">The customer’s confirmed preferences are already saved. Recording them does not ask the customer to submit them again.</p> : null}
    </>
  }
  if (command === "configuration") {
    return flags.confirmAiConfigurationEnabled
      ? <ConfirmAiConfiguration item={item} providerLane={lane} explainUnavailable />
      : <Notice tone="blocked">Recording receptionist configuration is not enabled.</Notice>
  }
  if (command === "number") {
    if (item.connectionMethod === "managed_business_number") {
      return <ManagedRoutingCommand item={item} flags={flags} />
    }
    return <>
      {flags.recordNumberAllocationEnabled
        ? <RecordNumberAllocation item={item} providerLane={lane} explainUnavailable />
        : <Notice tone="blocked">Recording a telephone number is not enabled.</Notice>}
      {flags.releaseTestNumberEnabled && lane === "dev"
        ? <ReleaseTestNumber item={item} providerLane={lane} explainUnavailable />
        : null}
    </>
  }
  if (command === "forwarding") {
    if (item.connectionMethod === "managed_business_number") {
      return <ManagedRoutingCommand item={item} flags={flags} />
    }
    return flags.recordForwardingInstructionsEnabled && lane
      ? <RecordForwardingInstructions item={item} lane={lane} explainUnavailable />
      : <Notice tone="blocked">Recording forwarding instructions is not enabled. Sharing notes would not turn forwarding on.</Notice>
  }
  if (command === "routing") return <ManagedRoutingCommand item={item} flags={flags} />
  if (command === "test") {
    if (item.connectionMethod === "managed_business_number") {
      return <ManagedRoutingCommand item={item} flags={flags} />
    }
    return flags.initiateAgentTestCallEnabled && lane
      ? <InitiateAgentTestCall item={item} lane={lane} explainUnavailable />
      : <Notice tone="blocked">The controlled receptionist test is not enabled.</Notice>
  }
  if (command === "verify") {
    return flags.verifyAgentTestCallEnabled && lane
      ? <VerifyAgentTestCall item={item} lane={lane} explainUnavailable />
      : <Notice tone="blocked">Verifying the controlled test is not enabled.</Notice>
  }
  if (command === "demonstrate" || command === "revise") return <ReceptionistDemonstration item={item} />
  if (command === "connection") return <ConnectionVerification item={item} />
  if (command === "activation") {
    return <>
      <ActivationReadinessList readiness={item.activationReadiness} reference={item.reference} />
      <TelloyaActivationControls item={item} />
    </>
  }
  if (command === null) return null
  return <Notice tone="warning">This step has no form on this page. Reload the customer. Nothing was recorded.</Notice>
}

function ManagedRoutingCommand({ item }: { item: SetupQueueItem; flags: SetupCommandFlags }) {
  return <>
    <p>Telloya assigns and routes this dedicated Managed Business Number. It is the customer-facing DID. Do not allocate a separate Retell conversation-test number, and do not record customer call-forwarding instructions. Saving destination and assigned-number details does not mark telephone verification complete. Verify VoIPline/Asterisk admission against this DID, then open a 30-minute routing test. That does not activate the receptionist.</p>
    <ManagedNumberSetupPanel item={item} />
  </>
}

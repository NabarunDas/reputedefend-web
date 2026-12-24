import Link from "next/link"
import { SetupJourneyView } from "../../../../commercial/setup/setup-journey-view"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"

export const metadata = { title: "Synthetic telephone connection" }

const flags = {
  beginSetupEnabled: false,
  confirmPreferencesEnabled: false,
  confirmAiConfigurationEnabled: false,
  recordNumberAllocationEnabled: false,
  releaseTestNumberEnabled: false,
  recordForwardingInstructionsEnabled: false,
  initiateAgentTestCallEnabled: false,
  verifyAgentTestCallEnabled: false,
  providerLane: null,
}

const locationId = "a033a000-0000-4000-8000-000000000021"

function item(view: "demonstration" | "connection"): SetupQueueItem {
  const accepted = view === "connection"
  return {
    reference: "VC-26-W6WUPJ",
    customerName: "James Carter",
    businessId: "a033a000-0000-4000-8000-000000000011",
    businessName: "ABC Plumbing",
    product: "Telloya",
    plan: "Growth",
    monthlyPriceMinor: 7900,
    currency: "GBP",
    locations: [{ locationId, locationName: "Gloucester" }],
    guardLocationCount: 0,
    guard: { included: false, status: "not_subscribed", quantity: 0, monitoringActive: false, assignment: "not_applicable", locations: [] },
    financialStatus: "verified",
    paymentScope: "initial_settlement",
    periodStart: "2026-11-01T00:00:00.000Z",
    periodEnd: "2026-12-01T00:00:00.000Z",
    operationalStatus: "awaiting_verification",
    customerDisplay: "Awaiting verification",
    message: null,
    paymentConfirmedAt: "2026-11-04T12:00:00.000Z",
    nextAction: accepted ? "Telephone connection verification" : "Waiting for customer approval",
    nextActionId: accepted ? "telephone_connection" : "await_receptionist_approval",
    checklist: [
      { key: "payment", label: "Payment", state: "complete" },
      { key: "preferences", label: "Preferences", state: "complete" },
      { key: "agent", label: "Agent", state: "complete" },
      { key: "number", label: "Number", state: "complete" },
      { key: "test", label: "Test", state: "complete" },
      { key: "activation", label: "Activation", state: "planned" },
    ],
    subscriptionId: "a033a000-0000-4000-8000-000000000031",
    subscriptionVersion: 4,
    customerId: "a033a000-0000-4000-8000-000000000041",
    onboardingRequestId: null,
    onboardingVersion: null,
    setupStartedAt: "2026-11-04T12:10:00.000Z",
    preferenceProgress: {
      confirmedCount: 1,
      locationCount: 1,
      locations: [{ locationId, locationName: "Gloucester", confirmed: true, version: 1 }],
    },
    configurationProgress: null,
    allocationProgress: null,
    forwardingProgress: {
      sharedCount: 1,
      reviewCount: 0,
      draftCount: 0,
      locationCount: 1,
      locations: [{
        locationId,
        locationName: "Gloucester",
        status: "shared",
        instructionVersion: 1,
        allocationId: null,
        allocationVersion: 1,
        configurationVersion: 1,
        preferenceVersion: 1,
        provisionVersion: 1,
        agentRef: "agent_preview",
        e164: "+441242000111",
        forwardingMode: "UNANSWERED",
        carrierKnown: true,
        carrierName: "Existing provider",
        customerTelephone: "+441242555010",
        instructionText: "Forward unanswered calls to the allocated answering number.",
        instructionRevision: "rev-0005",
        attestation: "Recorded by the setup team.",
        sharedAt: "2026-12-08T10:00:00.000Z",
      }],
    },
    testProgress: {
      passedCount: 1,
      reviewCount: 0,
      failedCount: 0,
      pendingCount: 0,
      locationCount: 1,
      locations: [],
    },
    demonstrationProgress: {
      acceptedCount: accepted ? 1 : 0,
      changesCount: 0,
      awaitingCount: accepted ? 0 : 1,
      locationCount: 1,
      readyForTelephoneVerification: accepted,
      locations: [{
        locationId,
        locationName: "Gloucester",
        configurationVersion: 1,
        agentRef: "agent_preview",
        internalQa: "passed",
        demonstrationStatus: accepted ? "approval_requested" : "approval_requested",
        arrangedFor: "2026-12-08T15:00:00.000Z",
        completedAt: "2026-12-08T15:20:00.000Z",
        staffNote: null,
        demonstrationVersion: accepted ? 3 : 3,
        acceptanceStatus: accepted ? "accepted" : "awaiting",
        acceptanceComment: null,
        provisionVersion: 1,
        receptionistName: "Alex",
        publishedSnapshot: {
          complete: false,
          missing: ["personality", "services", "faqs", "notifications"],
          greeting: "Thank you for calling ABC Plumbing. How can I help?",
          voice: "Female",
          recordedVoice: "Harbour",
          personality: null,
          language: "English",
          accent: null,
          hours: "Monday to Friday, 8am to 5pm",
          hoursNote: null,
          outOfHours: "Take a message",
          callerFields: ["Caller name", "Telephone number", "Reason for calling"],
          services: [],
          faqs: [],
          handling: "Take a message and pass it to the office",
          callback: "Offer a message",
          urgent: "Mark the call as urgent",
          notifications: null,
          preferencePersonality: "Calm and direct",
          preferenceFaqs: [{ question: "What areas do you cover?", answer: "The local area agreed during setup." }],
          notificationHint: "Email ending example.com",
        },
      }],
    },
    connectionProgress: {
      verifiedCount: 0,
      locationCount: 1,
      forwardingEvidence: "unavailable",
      dependency: "Provider records can show a completed call on the allocated number. They do not show that the call was placed to the customer's own business number and forwarded there. Verification stays pending.",
      locations: [{
        locationId,
        locationName: "Gloucester",
        configurationVersion: 1,
        receptionistName: "Alex",
        agentRef: "agent_preview",
        businessNumber: accepted ? "+441242555010" : null,
        allocatedNumber: "+441242000111",
        providerBinding: "binding_preview",
        acceptanceStatus: accepted ? "accepted" : "awaiting",
        forwardingStatus: "shared",
        forwardingMode: "UNANSWERED",
        instructionText: accepted
          ? "Forward unanswered calls from +441242555010 to +441242000111. If this controlled test fails, turn forwarding off with the telephone provider so calls return to the business number. This note does not enable live answering."
          : "Do not enable call forwarding yet. Your receptionist is still being prepared and tested. We will tell you when it is ready for the final connection. Keep the allocated answering number for the telephone provider.",
        verificationStatus: "pending",
        verificationVersion: 0,
        failureReason: null,
        routingVerified: accepted,
        callProcessing: accepted ? "completed" : "not_recorded",
        releaseId: null,
        releaseReady: false,
        releaseBlockers: accepted
          ? ["provider_admission"]
          : ["acceptance", "business_number", "unsafe_instruction", "revert_plan"],
        directTest: accepted
          ? {
              sessionId: "a033a000-0000-4000-8000-0000000000d1",
              status: "recorded",
              expiresAt: null,
              approvedCaller: "+447700900111",
              agentVersion: 0,
              intent: "DIRECT_REACHABILITY" as const,
            }
          : null,
        testSummary: accepted
          ? {
              summary: "Controlled test. The caller asked about a leak at the Gloucester premises. Carrier forwarding is still unverified.",
              label: "controlled_test" as const,
              customerRead: true,
            }
          : null,
      }],
    },
    activationReadiness: {
      activationPermitted: false,
      blocker: "live_activation_closed",
      requirements: [
        { id: "payment", label: "Valid payment", status: "met", explanation: "The current settlement is verified." },
        { id: "entitlement", label: "Telloya entitlement", status: "met", explanation: "An open Telloya entitlement is recorded." },
        { id: "preferences", label: "Customer business preferences", status: "met", explanation: "Preferences must be confirmed for every selected location." },
        { id: "configuration", label: "Published receptionist configuration", status: "met", explanation: "A published configuration is required for every location." },
        { id: "allocation", label: "Telephone allocation", status: "met", explanation: "The allocated answering number stays the number already recorded." },
        { id: "internal_qa", label: "Current internal test", status: "met", explanation: "The published configuration needs its own passed internal test." },
        { id: "acceptance", label: "Customer acceptance", status: accepted ? "met" : "outstanding", explanation: "Acceptance applies only to the current published configuration." },
        { id: "forwarding_verified", label: "Verified telephone forwarding", status: "outstanding", explanation: "A completed call on the allocated number is not proof the customer's own number forwarded it." },
        { id: "routing", label: "Customer and location routing", status: "outstanding", explanation: "A provider binding is recorded. That record is not verification that calls reach this customer and location." },
        { id: "call_processing", label: "Verified call processing", status: "outstanding", explanation: "Call processing stays outstanding until every selected location has a current completed call routed to that customer and location." },
        { id: "call_summary", label: "Customer-visible test summary", status: "outstanding", explanation: "A stored summary is not proof the customer can see it. The labelled test summary stays separate from ordinary call history." },
        { id: "usage", label: "Usage reconciliation", status: "outstanding", explanation: "No accepted controlled test has been reconciled, or a test call was recorded as customer usage." },
        { id: "notification", label: "Notification delivery", status: "outstanding", explanation: "No call notification is recorded as delivered. No email is sent from this setup step." },
        { id: "controls", label: "Privacy and operational controls", status: "outstanding", explanation: "The live-activation constraint stops the receptionist answering live calls. It is not evidence that privacy or operational controls are ready." },
        { id: "operational_admission", label: "Operational call admission", status: "outstanding", explanation: "Customer admission needs an environment release and a release for this subscription and location. An environment-wide release does not admit every customer. Suspension stops a new call. A forwarded test is not an operational admission. Live activation stays closed." },
      ],
    },
    reviewNotice: accepted ? { status: "delivered", portalPath: "/portal/onboarding/setup/VC-26-W6WUPJ/receptionist", duplicatePrevented: true } : { status: "template_approval_required", portalPath: "/portal/onboarding/setup/VC-26-W6WUPJ/receptionist", duplicatePrevented: false },
    questionnaireStatus: null,
    questionnaireUpdatedAt: null,
    questionnaireStep: null,
    questionnaireRecordVersion: null,
    assistanceStatus: null,
    assistanceUpdatedAt: null,
    assistanceRecordVersion: null,
    consultationStatus: null,
    consultationArrangedAt: null,
    consultationRecordVersion: null,
    preferenceReviewStatus: "confirmed",
    preferenceReviewVersion: 1,
    preferenceReviewRecordVersion: 1,
    configurationReadinessStatus: null,
    setupFilter: null,
  }
}

export default async function SyntheticConnection({
  searchParams,
}: {
  searchParams?: Promise<{ view?: string; stage?: string; scenario?: string }>
}) {
  const params = searchParams ? await searchParams : {}
  const view = params.view === "demonstration" ? "demonstration" : "connection"
  const fixture = item(view)
  const scenario = params.scenario
  if (scenario === "unsupported" && fixture.forwardingProgress) {
    fixture.forwardingProgress.locations[0].carrierName = "giffgaff"
    fixture.forwardingProgress.locations[0].carrierKnown = true
  }
  if (scenario === "multi" && fixture.connectionProgress && fixture.forwardingProgress) {
    const extraId = "a033a000-0000-4000-8000-000000000022"
    const connection = fixture.connectionProgress.locations[0]
    const forwarding = fixture.forwardingProgress.locations[0]
    fixture.locations = [...fixture.locations, { locationId: extraId, locationName: "Dock" }]
    fixture.connectionProgress.locations = [...fixture.connectionProgress.locations, { ...connection, locationId: extraId, locationName: "Dock", businessNumber: null, releaseId: null }]
    fixture.connectionProgress.locationCount = 2
    fixture.forwardingProgress.locations = [...fixture.forwardingProgress.locations, { ...forwarding, locationId: extraId, locationName: "Dock", carrierName: "EE", carrierKnown: true, status: "shared" }]
    fixture.forwardingProgress.locationCount = 2
    fixture.forwardingProgress.sharedCount = 2
  }
  if (scenario === "confirmed" && fixture.connectionProgress) {
    const connection = fixture.connectionProgress.locations[0]
    connection.verificationStatus = "forwarding_confirmed"
    connection.releaseId = "a033a000-0000-4000-8000-000000000044"
    connection.releaseBlockers = []
  }
  if (scenario === "activation" && fixture.connectionProgress) {
    fixture.connectionProgress.verifiedCount = fixture.connectionProgress.locationCount
    fixture.connectionProgress.dependency = "Telephone connection is recorded."
  }
  if (scenario === "active" || scenario === "suspended") {
    fixture.operationalStatus = scenario
    fixture.nextAction = scenario === "active" ? "Manage live service" : "Manage suspended service"
    fixture.customerDisplay = scenario === "active" ? "Service active" : "Service suspended"
    if (fixture.connectionProgress) {
      fixture.connectionProgress.verifiedCount = fixture.connectionProgress.locationCount
      fixture.connectionProgress.dependency = "Telephone connection is recorded."
    }
  }
  const lifecyclePreview = scenario === "activation" || scenario === "active" || scenario === "suspended"
  return <section className="page">
    <Link className="back-link" href="/workspace/preview/telloya">Back to Telloya overview</Link>
    <SetupJourneyView item={fixture} requestedStage={params.stage ?? (lifecyclePreview ? null : view === "connection" ? "connection" : null)} flags={flags} />
  </section>
}

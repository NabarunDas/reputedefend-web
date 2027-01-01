import { describe, expect, it } from "vitest"
import type { HandoverSubscription, ManagedNumberState } from "./handover"
import {
  planLabel,
  presentSetupCentre,
  SETUP_CONTACT_SUPPORT_HREF,
  setupAssistancePanelHref,
} from "./setup-centre"

function managedForwarding(state: ManagedNumberState, assigned: string | null = null): NonNullable<HandoverSubscription["serviceForwarding"]> {
  return {
    connectionMethod: "managed_business_number",
    state: "needed",
    sharedCount: 0,
    locationCount: 1,
    locations: [{
      locationId: "a033a000-0000-4000-8000-000000000024",
      locationName: "Main depot",
      status: "needed",
      managedNumberState: state,
      assignedNumberE164: assigned,
      connectionEvidence: "none",
      e164: null,
      forwardingMode: null,
      forwardingLabel: null,
      carrierKnown: null,
      carrierName: null,
      instruction: null,
      instructionVersion: null,
      notice: "Telloya assigns and configures this business number. You do not need to set up call forwarding.",
    }],
  }
}

const base: HandoverSubscription = {
  reference: "VC-26-W6WUPJ",
  businessName: "ABC Plumbing",
  product: "Telloya",
  plan: null,
  locations: [{ locationId: "a033a000-0000-4000-8000-000000000024", locationName: "Main depot" }],
  guard: {
    included: false,
    status: "not_subscribed",
    quantity: 0,
    monitoringActive: false,
    assignment: "not_applicable",
    locations: [],
  },
  financialStatus: "verified",
  paymentScope: "initial_settlement",
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2026-12-01T00:00:00.000Z",
  operationalStatus: "not_started",
  customerDisplay: "Payment received — setup pending",
  message: null,
  paymentConfirmedAt: "2026-11-04T12:00:00.000Z",
  servicePreferences: null,
  serviceConfiguration: null,
  serviceAllocation: null,
  checklist: [
    { key: "payment", label: "Payment confirmed", state: "complete" },
    { key: "preferences", label: "Business and service preferences", state: "planned" },
    { key: "agent", label: "AI receptionist configuration", state: "planned" },
    { key: "number", label: "Telephone number and forwarding", state: "planned" },
    { key: "test", label: "AI receptionist test call", state: "planned" },
    { key: "activation", label: "Service activation", state: "planned" },
  ],
}

const confirmation = {
  status: "verified" as const,
  offerRef: base.reference,
  product: "Telloya" as const,
  businessName: "ABC Plumbing",
  amountMinor: 4900,
  currency: "GBP" as const,
  cadence: "MONTH" as const,
  subscriptionState: "ACTIVE" as const,
  checkoutMatched: true,
  paidAt: "2026-11-04T12:00:00.000Z",
  periodStart: base.periodStart,
  periodEnd: base.periodEnd,
  transactionRef: "CM-26-ABCDEF",
  providerTransactionRef: null,
  receiptSelector: `cm-${"b".repeat(64)}`,
  setupEligible: true,
  paymentScope: "initial_settlement" as const,
  message: "ok",
}

describe("planLabel", () => {
  it("uses authoritative tiers and never infers from amount", () => {
    expect(planLabel("Telloya", { tier: "Basic" })).toBe("Telloya Basic")
    expect(planLabel("Telloya", { tier: "Growth" })).toBe("Telloya Growth")
    expect(planLabel("Telloya", { tier: "Pro" })).toBe("Telloya Pro")
    expect(planLabel("Telloya", { tier: "Custom" })).toBe("Telloya Custom")
    expect(planLabel("Complete", { tier: "Basic" })).toBe("Complete")
    expect(planLabel("Telloya", null)).toBe("Telloya")
    expect(planLabel("Telloya", { tier: null })).toBe("Telloya")
  })
})

describe("presentSetupCentre", () => {
  it("marks payment complete and business questions current after verified payment", () => {
    const model = presentSetupCentre(base, confirmation, { tier: "Growth" })
    expect(model.heroMode).toBe("welcome")
    expect(model.payment.amountLabel).toBe("£49.00")
    expect(model.payment.planLabel).toBe("Telloya Growth")
    expect(model.showQuestionnaireIntro).toBe(true)
    expect(model.introKind).toBe("draft")
    expect(model.receptionistGroupLabel).toBe("Receptionist prepared")
    expect(model.milestones.find(step => step.key === "payment")?.state).toBe("complete")
    expect(model.milestones.find(step => step.key === "business")?.state).toBe("current")
    expect(model.milestones.find(step => step.key === "consultation")?.state).toBe("upcoming")
    expect(model.milestones.filter(step => step.state === "current")).toHaveLength(1)
    expect(model.primaryAction?.kind).toBe("questionnaire")
    expect(model.primaryAction?.href).toBe("/portal/onboarding/setup/VC-26-W6WUPJ/questionnaire")
    expect(model.helpAction?.href).toBe(setupAssistancePanelHref(base.reference))
    expect(model.helpAction?.label).toBe("Help me set up")
    expect(model.helpAction?.contactFallbackHref).toBe(SETUP_CONTACT_SUPPORT_HREF)
    expect(model.helpAction?.note).toMatch(/does not book an appointment/i)
    expect(model.primaryAction?.label).toBe("Start personalising")
    expect(model.payment.locationLabel).toBe("Main depot")
    expect(model.showGuard).toBe(false)
    expect(model.consultationAppointment).toBeNull()
  })

  it("omits a single-location label that only duplicates the business name", () => {
    const model = presentSetupCentre({
      ...base,
      locations: [{ locationId: base.locations[0].locationId, locationName: "ABC Plumbing" }],
    }, confirmation, { tier: "Basic" })
    expect(model.payment.locationLabel).toBeNull()
    expect(model.multiLocation).toBe(false)
  })

  it("shows continue CTA while a questionnaire draft is in progress", () => {
    const model = presentSetupCentre(base, confirmation, { tier: "Basic" }, { state: "draft", currentStep: "hours" })
    expect(model.primaryAction?.label).toBe("Continue your setup")
    expect(model.primaryAction?.kind).toBe("questionnaire")
    expect(model.nextActionLabel).toBe("Continue setup")
    expect(model.milestones.find(step => step.key === "business")?.state).toBe("waiting_customer")
    expect(model.milestones.find(step => step.key === "consultation")?.state).toBe("upcoming")
  })

  it("does not treat an unavailable questionnaire read as a draft start", () => {
    const model = presentSetupCentre(base, confirmation, { tier: "Basic" }, { state: "unavailable" })
    expect(model.introKind).toBe("unavailable")
    expect(model.primaryAction?.label).toBe("Try again")
    expect(model.primaryAction?.href).toBe("/portal/onboarding/setup")
    expect(model.primaryAction?.note).toMatch(/does not say whether answers were saved/i)
    expect(model.helpAction?.label).toBe("Contact Telloya support")
    expect(model.helpAction?.href).toMatch(/^mailto:/)
    expect(model.nextActionLabel).toBe("Setup details unavailable")
    expect(model.milestones.find(step => step.key === "business")?.state).toBe("waiting_telloya")
    expect(model.milestones.find(step => step.key === "business")?.detail).toMatch(/Recorded progress is unchanged/)
    expect(model.milestones.find(step => step.key === "business")?.detail).not.toMatch(/We'll ask a few simple questions/)
  })

  it("keeps confirmed preferences ahead of an unavailable questionnaire read", () => {
    const model = presentSetupCentre(
      base,
      confirmation,
      { tier: "Basic" },
      { state: "unavailable" },
      null,
      { customerState: "preparing_receptionist", reviewVersion: 1 },
    )
    expect(model.introKind).toBe("confirmed")
    expect(model.primaryAction?.label).toBe("View confirmed preferences")
    expect(model.helpAction?.label).toBe("Contact Telloya support")
  })

  it("surfaces open assistance without inventing a booked consultation", () => {
    const model = presentSetupCentre(
      base,
      confirmation,
      { tier: "Basic" },
      { state: "draft", currentStep: "hours" },
      {
        assistance: {
          status: "open",
          contactMethod: "telephone",
          preferredDays: ["mon"],
          preferredTimeWindow: "mornings",
          timezone: "Europe/London",
          notes: null,
          updatedAt: "2026-12-03T12:00:00.000Z",
          recordVersion: 1,
        },
        consultation: {
          status: "requested",
          arrangedAt: null,
          arrangedTimezone: null,
          contactMethod: null,
          meetingDetails: null,
          customerNotes: null,
          completedAt: null,
        },
      },
    )
    expect(model.assistanceOpen).toBe(true)
    expect(model.nextActionLabel).toBe("Consultation being arranged")
    expect(model.helpAction?.label).toBe("Update help request")
    expect(model.milestones.find(step => step.key === "consultation")?.state).toBe("waiting_telloya")
    expect(model.milestones.find(step => step.key === "consultation")?.detail).toMatch(/being arranged/i)
    expect(model.consultationAppointment).toBeNull()
  })

  it("shows arranged consultation details only when arranged evidence exists", () => {
    const model = presentSetupCentre(
      base,
      confirmation,
      { tier: "Basic" },
      { state: "submitted" },
      {
        assistance: null,
        consultation: {
          status: "arranged",
          arrangedAt: "2026-12-10T10:00:00.000Z",
          arrangedTimezone: "Europe/London",
          contactMethod: "video",
          meetingDetails: "Join with the link your setup team sends",
          customerNotes: null,
          completedAt: null,
        },
      },
    )
    expect(model.nextActionLabel).toBe("Consultation scheduled")
    expect(model.consultationAppointment?.meetingDetails).toMatch(/Join with the link/i)
    expect(model.consultationAppointment?.contactMethod).toBe("Video call")
    expect(model.milestones.find(step => step.key === "consultation")?.state).toBe("current")
    expect(model.milestones.find(step => step.key === "consultation")?.detail).toMatch(/Scheduled for/i)
  })

  it("surfaces preference review states from authoritative evidence only", () => {
    const ready = presentSetupCentre(
      base,
      confirmation,
      { tier: "Basic" },
      { state: "submitted" },
      {
        assistance: null,
        consultation: {
          status: "completed",
          arrangedAt: "2026-12-10T10:00:00.000Z",
          arrangedTimezone: "Europe/London",
          contactMethod: "telephone",
          meetingDetails: null,
          customerNotes: null,
          completedAt: "2026-12-10T11:00:00.000Z",
        },
      },
      { customerState: "ready_for_review", reviewVersion: 1 },
    )
    expect(ready.primaryAction?.label).toBe("Review your receptionist preferences")
    expect(ready.primaryAction?.href).toBe("/portal/onboarding/setup/VC-26-W6WUPJ/preferences")
    expect(ready.nextActionLabel).toBe("Ready for your review")
    expect(ready.milestones.find(step => step.key === "preferences")?.state).toBe("waiting_customer")
    expect(ready.milestones.find(step => step.key === "preferences")?.detail).toMatch(/A preference review is ready/i)
    expect(ready.milestones.find(step => step.key === "preferences")?.detail).not.toMatch(/revised/i)
    expect(ready.primaryAction?.note).toMatch(/does not turn the receptionist on/i)

    const requested = presentSetupCentre(
      base,
      confirmation,
      { tier: "Basic" },
      { state: "submitted" },
      null,
      { customerState: "change_requested", reviewVersion: 1 },
    )
    expect(requested.nextActionLabel).toBe("Changes requested")
    expect(requested.milestones.find(step => step.key === "preferences")?.state).toBe("waiting_telloya")
    expect(requested.milestones.find(step => step.key === "preferences")?.detail).toMatch(/You can wait for a notification/)

    const confirmed = presentSetupCentre(
      base,
      confirmation,
      { tier: "Basic" },
      { state: "submitted" },
      null,
      { customerState: "preparing_receptionist", reviewVersion: 2 },
    )
    expect(confirmed.nextActionLabel).toBe("Preparing your receptionist")
    expect(confirmed.primaryAction?.note).toMatch(/not operational yet/i)
    expect(confirmed.milestones.find(step => step.key === "personalise")?.detail).toMatch(/not live yet/i)
    expect(ready.introKind).toBe("review")
    expect(ready.helpAction?.href).toMatch(/^mailto:/)
    expect(ready.helpAction?.label).toBe("Contact Telloya support")
    expect(requested.introKind).toBe("preparing")
    expect(confirmed.introKind).toBe("confirmed")
    expect(confirmed.helpAction?.href).toMatch(/^mailto:/)
    expect(confirmed.helpAction?.label).toBe("Contact Telloya support")
    expect(confirmed.helpAction?.note).toMatch(/does not restart setup/i)
  })

  it("labels recorded receptionist configuration without treating it as prepared or approved", () => {
    const model = presentSetupCentre(
      {
        ...base,
        operationalStatus: "setup_started",
        serviceConfiguration: {
          state: "recorded",
          recordedCount: 1,
          locationCount: 1,
          locations: [{
            locationId: base.locations[0].locationId,
            locationName: "Main depot",
            status: "recorded",
            note: "Receptionist recorded.",
          }],
        },
      },
      confirmation,
      { tier: "Growth" },
      { state: "submitted" },
      null,
      { customerState: "preparing_receptionist", reviewVersion: 1 },
    )
    expect(model.introKind).toBe("confirmed")
    expect(model.primaryAction?.label).toBe("View confirmed preferences")
    expect(model.receptionistGroupLabel).toBe("Receptionist configuration recorded")
    expect(model.milestones.find(step => step.key === "personalise")?.label).toBe("Receptionist configuration recorded")
    expect(model.milestones.find(step => step.key === "personalise")?.state).toBe("complete")
    expect(model.milestones.find(step => step.key === "preview")?.state).toBe("upcoming")
    expect(model.milestones.find(step => step.key === "preview")?.detail).toMatch(/Configuration alone does not complete/i)
    expect(model.helpAction?.href).toMatch(/^mailto:/)
    expect(model.helpAction?.label).toBe("Contact Telloya support")
  })

  it("treats a published preference revision as unconfirmed even when an earlier snapshot is complete", () => {
    const model = presentSetupCentre(
      {
        ...base,
        servicePreferences: {
          state: "complete",
          confirmedCount: 1,
          locationCount: 1,
          locations: [{
            locationId: base.locations[0].locationId,
            locationName: "Main depot",
            status: "recorded",
            timezone: "Europe/London",
            hoursSummary: "Monday 09:00–17:30",
            greeting: "Thank you for calling.",
            callbackInstructions: "Offer a callback.",
            spokenLanguage: "en-GB",
            additionalLanguages: [],
            voicePresentation: "No preference",
            accent: "British",
            customerConfirmedAt: "2026-11-04T15:00:00.000Z",
            recordedBy: "Your setup team",
            note: "Earlier confirmation stays on record.",
          }],
        },
      },
      confirmation,
      { tier: "Basic" },
      { state: "submitted" },
      null,
      { customerState: "ready_for_review", reviewVersion: 3 },
    )
    expect(model.primaryAction?.label).toBe("Review your receptionist preferences")
    expect(model.nextActionLabel).toBe("Ready for your review")
    expect(model.milestones.find(step => step.key === "preferences")?.state).toBe("waiting_customer")
    expect(model.milestones.find(step => step.key === "preferences")?.detail).toMatch(/revised preference review/i)
    expect(model.milestones.find(step => step.key === "personalise")?.state).toBe("upcoming")
  })

  it("shows review CTA after questionnaire submission without inventing consultation completion", () => {
    const model = presentSetupCentre(base, confirmation, { tier: "Basic" }, { state: "submitted" })
    expect(model.introKind).toBe("submitted")
    expect(model.helpAction?.label).toBe("Help me set up")
    expect(model.primaryAction?.label).toBe("Review your answers")
    expect(model.nextActionLabel).toBe("Review submitted")
    expect(model.milestones.find(step => step.key === "business")?.state).toBe("complete")
    expect(model.milestones.find(step => step.key === "consultation")?.state).toBe("waiting_telloya")
    expect(model.milestones.find(step => step.key === "consultation")?.detail).toMatch(/Awaiting your setup consultation/i)
    expect(model.consultationAppointment).toBeNull()
  })

  it("does not infer Basic from a £49 confirmation when plan evidence is missing", () => {
    const model = presentSetupCentre(base, confirmation, null)
    expect(model.payment.planLabel).toBe("Telloya")
    expect(model.payment.amountLabel).toBe("£49.00")
  })

  it("keeps unpaid journeys from unlocking personalisation", () => {
    const model = presentSetupCentre({
      ...base,
      financialStatus: "awaiting_payment",
      paymentConfirmedAt: null,
      paymentScope: null,
      periodStart: null,
      periodEnd: null,
      checklist: base.checklist.map(step => step.key === "payment" ? { ...step, state: "planned" } : step),
    }, null)
    expect(model.heroMode).toBe("pending_payment")
    expect(model.showQuestionnaireIntro).toBe(false)
    expect(model.primaryAction).toBeNull()
    expect(model.milestones.find(step => step.key === "payment")?.state).toBe("current")
    expect(model.milestones.find(step => step.key === "business")?.state).toBe("upcoming")
  })

  it("does not invent consultation, preview, or telephone completion without evidence", () => {
    const model = presentSetupCentre({
      ...base,
      servicePreferences: {
        state: "complete",
        confirmedCount: 1,
        locationCount: 1,
        locations: [{
          locationId: base.locations[0].locationId,
          locationName: "Main depot",
          status: "recorded",
          timezone: "Europe/London",
          hoursSummary: "Monday 09:00–17:30",
          greeting: "Thank you for calling.",
          callbackInstructions: "Offer a callback.",
          spokenLanguage: "en-GB",
          additionalLanguages: [],
          voicePresentation: "No preference",
          accent: "British",
          customerConfirmedAt: "2026-11-04T15:00:00.000Z",
          recordedBy: "Your setup team",
          note: "Recorded.",
        }],
      },
      serviceConfiguration: {
        state: "recorded",
        recordedCount: 1,
        locationCount: 1,
        locations: [{
          locationId: base.locations[0].locationId,
          locationName: "Main depot",
          status: "recorded",
          note: "Configuration recorded.",
        }],
      },
      serviceForwarding: {
        state: "shared",
        sharedCount: 1,
        locationCount: 1,
        locations: [{
          locationId: base.locations[0].locationId,
          locationName: "Main depot",
          status: "shared",
          e164: "+441632960441",
          forwardingMode: "UNANSWERED",
          forwardingLabel: "Unanswered calls",
          carrierKnown: false,
          carrierName: null,
          instruction: "Keep the number for later.",
          instructionVersion: 1,
          notice: "Do not enable call forwarding yet.",
        }],
      },
      serviceTest: {
        state: "passed",
        passedCount: 1,
        locationCount: 1,
        locations: [{
          locationId: base.locations[0].locationId,
          locationName: "Main depot",
          status: "passed",
          note: "Your AI receptionist has passed its conversation test. We still need to confirm the final telephone connection before your service can go live.",
        }],
      },
    }, confirmation, { tier: "Pro" })
    expect(model.payment.planLabel).toBe("Telloya Pro")
    expect(model.milestones.find(step => step.key === "consultation")?.state).toBe("upcoming")
    expect(model.milestones.find(step => step.key === "preferences")?.state).toBe("complete")
    expect(model.milestones.find(step => step.key === "personalise")?.state).toBe("complete")
    expect(model.milestones.find(step => step.key === "preview")?.state).toBe("upcoming")
    expect(model.milestones.find(step => step.key === "telephone")?.state).toBe("waiting_telloya")
    expect(model.milestones.find(step => step.key === "telephone")?.detail).toMatch(/Nothing to do yet/)
    expect(model.milestones.find(step => step.key === "activation")?.detail).toMatch(/separate from telephone connection/i)
    expect(model.milestones.find(step => step.key === "preview")?.detail).toMatch(/Configuration alone does not complete/i)
  })

  it("routes active subscriptions to the workspace without questionnaire onboarding", () => {
    const model = presentSetupCentre({
      ...base,
      operationalStatus: "active",
      plan: "Custom",
      checklist: base.checklist.map(step => ({ ...step, state: "complete" as const })),
    }, confirmation, { tier: "Custom" })
    expect(model.heroMode).toBe("active")
    expect(model.showQuestionnaireIntro).toBe(false)
    expect(model.workspaceHref).toBe("/portal/telloya")
    expect(model.primaryAction?.kind).toBe("workspace")
    expect(model.primaryAction?.href).toBe("/portal/telloya")
    expect(model.helpAction).toBeNull()
    expect(model.payment.planLabel).toBe("Telloya Custom")
    expect(model.milestones.find(step => step.key === "business")?.state).toBe("complete")
    expect(model.milestones.find(step => step.key === "preferences")?.state).toBe("complete")
    expect(model.milestones.find(step => step.key === "personalise")?.state).toBe("complete")
    expect(model.milestones.find(step => step.key === "consultation")?.state).toBe("upcoming")
    expect(model.milestones.find(step => step.key === "preview")?.state).toBe("upcoming")
    expect(model.milestones.find(step => step.key === "consultation")?.detail).toMatch(/when that record is available/i)
    expect(model.milestones.find(step => step.key === "preview")?.detail).toMatch(/when that record is available/i)
    expect(model.milestones.find(step => step.key === "telephone")?.state).not.toBe("complete")
    expect(model.milestones.find(step => step.key === "telephone")?.detail).not.toMatch(/part of the active service/)
    expect(model.milestones.find(step => step.key === "activation")?.detail).toMatch(/Your service is active/)
    expect(model.nextActionLabel).toBe("Service active")
  })

  it("keeps dashboard access after activation while labelling the service as suspended", () => {
    const model = presentSetupCentre({
      ...base,
      operationalStatus: "suspended",
      customerDisplay: "Service suspended",
      checklist: base.checklist.map(step => ({ ...step, state: "complete" as const })),
    }, confirmation)
    expect(model.heroMode).toBe("suspended")
    expect(model.showQuestionnaireIntro).toBe(false)
    expect(model.workspaceHref).toBe("/portal/telloya")
    expect(model.primaryAction?.kind).toBe("workspace")
    expect(model.primaryAction?.href).toBe("/portal/telloya")
    expect(model.primaryAction?.note).toMatch(/This service is suspended/)
    expect(model.primaryAction?.note).not.toMatch(/Your service is active/)
    expect(model.nextActionLabel).toBe("Service suspended")
    expect(model.telephoneHelp).toBeNull()
    expect(model.milestones.find(step => step.key === "telephone")?.state).not.toBe("complete")
    expect(model.milestones.find(step => step.key === "telephone")?.detail).not.toMatch(/part of the active service/)
    expect(model.milestones.find(step => step.key === "activation")?.state).toBe("complete")
    expect(model.milestones.find(step => step.key === "activation")?.detail).toMatch(/This service is suspended/)
    expect(model.milestones.find(step => step.key === "activation")?.detail).not.toMatch(/Your service is active/)
  })

  it("does not present incomplete onboarding as complete when suspension happens before activation", () => {
    const model = presentSetupCentre({
      ...base,
      operationalStatus: "suspended",
      customerDisplay: "Service suspended",
    }, confirmation)
    expect(model.heroMode).toBe("progress")
    expect(model.showQuestionnaireIntro).toBe(false)
    expect(model.workspaceHref).toBeNull()
    expect(model.primaryAction).toBeNull()
    expect(model.nextActionLabel).toBe("Service suspended")
    expect(model.telephoneHelp).toBeNull()
    expect(model.milestones.find(step => step.key === "activation")?.state).not.toBe("complete")
    expect(model.milestones.find(step => step.key === "activation")?.detail).not.toMatch(/Your service is active/)
    expect(model.milestones.find(step => step.key === "telephone")?.detail).not.toMatch(/part of the active service/)
    expect(model.milestones.find(step => step.key === "preview")?.detail).not.toMatch(/approval is recorded/i)
  })

  it("uses historical submitted copy when a suspended service still has questionnaire answers", () => {
    const model = presentSetupCentre(
      {
        ...base,
        operationalStatus: "suspended",
        customerDisplay: "Service suspended",
      },
      confirmation,
      { tier: "Basic" },
      { state: "submitted" },
    )
    expect(model.showQuestionnaireIntro).toBe(true)
    expect(model.introKind).toBe("history")
    expect(model.primaryAction?.label).toBe("View your submitted answers")
    expect(model.primaryAction?.href).toBe("/portal/onboarding/setup/VC-26-W6WUPJ/questionnaire")
    expect(model.primaryAction?.note).toMatch(/Your service is suspended/)
    expect(model.helpAction?.label).toBe("Contact Telloya support")
    expect(model.helpAction?.href).toMatch(/^mailto:/)
    expect(model.telephoneHelp).toBeNull()
    expect(model.milestones.find(step => step.key === "business")?.state).toBe("complete")
    expect(model.milestones.find(step => step.key === "consultation")?.state).toBe("waiting_telloya")
  })

  it("does not expose draft, unavailable, or preactivation setup actions from a suspended service", () => {
    const suspended = {
      ...base,
      operationalStatus: "suspended" as const,
      customerDisplay: "Service suspended",
    }
    const draft = presentSetupCentre(suspended, confirmation, { tier: "Basic" }, { state: "draft" })
    expect(draft.showQuestionnaireIntro).toBe(false)
    expect(draft.showReceptionistNext).toBe(false)
    expect(draft.primaryAction).toBeNull()
    expect(draft.helpAction?.label).toBe("Contact Telloya support")
    expect(draft.telephoneHelp).toBeNull()

    const unavailable = presentSetupCentre(suspended, confirmation, { tier: "Basic" }, { state: "unavailable" })
    expect(unavailable.showQuestionnaireIntro).toBe(false)
    expect(unavailable.primaryAction).toBeNull()
    expect(unavailable.helpAction?.label).toBe("Contact Telloya support")

    const receptionist = presentSetupCentre(
      suspended,
      confirmation,
      { tier: "Basic" },
      { state: "none" },
      null,
      { customerState: "ready_for_review", reviewVersion: 1 },
      { state: "approval_requested" },
    )
    expect(receptionist.showReceptionistNext).toBe(false)
    expect(receptionist.primaryAction).toBeNull()
    expect(receptionist.helpAction?.label).toBe("Contact Telloya support")

    const submittedWins = presentSetupCentre(
      suspended,
      confirmation,
      { tier: "Basic" },
      { state: "submitted" },
      null,
      { customerState: "ready_for_review", reviewVersion: 1 },
      { state: "approval_requested" },
    )
    expect(submittedWins.showReceptionistNext).toBe(false)
    expect(submittedWins.primaryAction?.label).toBe("View your submitted answers")
    expect(submittedWins.showQuestionnaireIntro).toBe(true)
  })

  it("reflects Guard assignment evidence rather than a fixed monitoring pending phrase alone", () => {
    const pending = presentSetupCentre({
      ...base,
      product: "Complete",
      guard: {
        included: true,
        status: "pending_setup",
        quantity: 1,
        monitoringActive: false,
        assignment: "pending_confirmation",
        locations: [],
      },
    }, confirmation)
    expect(pending.guardNote).toMatch(/Location assignment is pending confirmation/i)

    const recorded = presentSetupCentre({
      ...base,
      product: "Complete",
      guard: {
        included: true,
        status: "pending_setup",
        quantity: 1,
        monitoringActive: false,
        assignment: "recorded",
        locations: [{ locationId: base.locations[0].locationId, locationName: "Main depot" }],
      },
    }, confirmation)
    expect(recorded.guardNote).toMatch(/included for Main depot/i)
    expect(recorded.guardNote).toMatch(/Monitoring has not started/i)
  })

  it("opens receptionist review after internal testing without treating that as a live service", () => {
    const model = presentSetupCentre({
      ...base,
      operationalStatus: "setup_started",
      reference: "VC-26-W6WUPJ",
    }, confirmation, null, null, null, null, { state: "approval_requested" })
    expect(model.primaryAction).toMatchObject({
      label: "Review your receptionist",
      href: "/portal/onboarding/setup/VC-26-W6WUPJ/receptionist",
    })
    expect(model.primaryAction?.note).toMatch(/does not turn it on/i)
    expect(model.primaryAction?.note).toMatch(/live calls/i)
    expect(model.showQuestionnaireIntro).toBe(false)
    expect(model.showReceptionistNext).toBe(true)
    expect(model.nextActionLabel).toBe("Review your receptionist")
    expect(model.milestones.find(step => step.key === "preview")?.state).toBe("waiting_customer")
    expect(model.milestones.find(step => step.key === "activation")?.detail).toMatch(/does not turn the receptionist on/i)
  })

  it("shows forwarding and a closed activation after the customer accepts", () => {
    const model = presentSetupCentre({
      ...base,
      operationalStatus: "awaiting_verification",
      reference: "VC-26-W6WUPJ",
    }, confirmation, null, null, null, null, { state: "accepted" })
    expect(model.showQuestionnaireIntro).toBe(false)
    expect(model.showReceptionistNext).toBe(true)
    expect(model.nextActionLabel).toBe("Waiting for Telloya")
    expect(model.primaryAction).toMatchObject({
      label: "Waiting for Telloya",
      kind: "deferred",
      href: "/portal/onboarding/setup/VC-26-W6WUPJ/connection",
    })
    expect(model.forwardingShared).toEqual([])
    expect(model.telephoneHelp).toEqual({ carrierName: null })
    expect(model.milestones.find(step => step.key === "telephone")?.detail).toMatch(/no number to copy/i)
    expect(model.milestones.find(step => step.key === "telephone")?.detail).not.toMatch(/\+44/)
    expect(model.primaryAction?.note).toMatch(/not answering live calls/i)
    expect(model.milestones.find(step => step.key === "preview")?.state).toBe("complete")
    expect(model.milestones.find(step => step.key === "telephone")?.state).toBe("waiting_telloya")
    const released = presentSetupCentre({
      ...base,
      operationalStatus: "awaiting_verification",
      reference: "VC-26-W6WUPJ",
    }, confirmation, null, null, null, null, { state: "accepted" }, true)
    expect(released.primaryAction).toMatchObject({
      label: "Telephone connection",
      kind: "connection",
      href: "/portal/onboarding/setup/VC-26-W6WUPJ/connection",
    })
    expect(released.milestones.find(step => step.key === "telephone")?.detail).not.toMatch(/\+44/)
    expect(model.milestones.find(step => step.key === "activation")?.state).not.toBe("complete")
    expect(model.milestones.find(step => step.key === "activation")?.detail).toMatch(/not ready for activation/i)
  })

  it("never asks a Managed Business Number customer to configure call forwarding", () => {
    const model = presentSetupCentre({
      ...base,
      operationalStatus: "setup_started",
      serviceForwarding: managedForwarding("awaiting_assignment"),
    }, confirmation)
    expect(model.telephoneHelp).toBeNull()
    expect(model.forwardingShared).toEqual([])
    expect(model.milestones.find(step => step.key === "telephone")?.label).toBe("Managed Business Number")
    expect(model.milestones.find(step => step.key === "telephone")?.detail).toMatch(/You do not need to set up call forwarding/)
    expect(model.milestones.find(step => step.key === "telephone")?.detail).not.toMatch(/configure your telephone|call forwarding yet/i)
    const accepted = presentSetupCentre({
      ...base,
      operationalStatus: "setup_started",
      serviceForwarding: managedForwarding("assigned", "+441632960888"),
    }, confirmation, null, null, null, null, { state: "accepted" })
    expect(accepted.primaryAction).toMatchObject({
      label: "Managed Business Number",
      kind: "connection",
    })
    expect(accepted.nextActionLabel).toBe("Managed Business Number")
    expect(accepted.primaryAction?.note).toMatch(/You do not need to set up call forwarding/)
    expect(accepted.primaryAction?.note).not.toMatch(/configured forwarding/i)
    expect(accepted.telephoneHelp).toBeNull()
    expect(JSON.stringify(accepted)).not.toMatch(/Do not enable call forwarding/)
  })

  it("marks a verified Managed Business Number connection complete without treating it as activation", () => {
    const ready = presentSetupCentre({
      ...base,
      operationalStatus: "awaiting_verification",
      serviceForwarding: managedForwarding("ready", "+441632960888"),
    }, confirmation, null, null, null, null, { state: "accepted" })
    expect(ready.milestones.find(step => step.key === "telephone")?.state).toBe("complete")
    expect(ready.milestones.find(step => step.key === "telephone")?.detail).toMatch(/connection is ready/)
    expect(ready.milestones.find(step => step.key === "activation")?.state).toBe("waiting_telloya")
    expect(ready.milestones.find(step => step.key === "activation")?.state).not.toBe("complete")
    expect(ready.milestones.find(step => step.key === "activation")?.detail).toMatch(/activation is a separate step/)
    expect(ready.milestones.find(step => step.key === "activation")?.detail).not.toMatch(/still pending/)
    expect(JSON.stringify(ready)).not.toMatch(/connection verification is still pending/i)
    expect(ready.nextActionLabel).toBe("Waiting for Telloya")
    expect(ready.primaryAction).toMatchObject({
      label: "Waiting for Telloya",
      kind: "deferred",
    })
    expect(ready.primaryAction?.note).toMatch(/activation is a separate step/)
    expect(ready.primaryAction?.note).toMatch(/You can wait for a notification/)
    expect(ready.milestones.find(step => step.key === "activation")?.detail).toMatch(/You can wait for a notification/)
    expect(ready.telephoneHelp).toBeNull()
    const verifying = presentSetupCentre({
      ...base,
      operationalStatus: "awaiting_verification",
      serviceForwarding: managedForwarding("verifying", "+441632960888"),
    }, confirmation, null, null, null, null, { state: "accepted" })
    expect(verifying.milestones.find(step => step.key === "telephone")?.state).toBe("waiting_telloya")
    expect(verifying.milestones.find(step => step.key === "activation")?.detail).toMatch(/still pending/)
  })

  it("exposes carrier help without the answering number, and hides it after activation", () => {
    const outstanding = presentSetupCentre({
      ...base,
      operationalStatus: "setup_started",
      serviceForwarding: {
        state: "shared",
        sharedCount: 1,
        locationCount: 1,
        locations: [{
          locationId: base.locations[0].locationId,
          locationName: "Main depot",
          status: "shared",
          e164: "+441632960441",
          forwardingMode: "UNANSWERED",
          forwardingLabel: "Unanswered calls",
          carrierKnown: true,
          carrierName: "EE",
          instruction: "Keep the number for later.",
          instructionVersion: 1,
          notice: "Do not enable call forwarding yet.",
        }],
      },
    }, confirmation)
    expect(outstanding.telephoneHelp).toEqual({ carrierName: "EE" })
    expect(outstanding.forwardingShared).toEqual([])
    expect(presentSetupCentre({ ...base, operationalStatus: "active" }, confirmation).telephoneHelp).toBeNull()
  })

  it("tells the customer whether they are waiting, configuring, or awaiting verification", () => {
    const accepted = {
      ...base,
      operationalStatus: "awaiting_verification" as const,
      reference: "VC-26-W6WUPJ",
    }
    const review = { state: "accepted" as const }
    const waiting = presentSetupCentre(accepted, confirmation, null, null, null, null, review, false, false, "waiting_telloya")
    expect(waiting.nextActionLabel).toBe("Waiting for Telloya")
    expect(waiting.milestones.find(step => step.key === "telephone")?.detail).toMatch(/Waiting for Telloya/)
    expect(waiting.milestones.find(step => step.key === "telephone")?.detail).toMatch(/No action is currently required/)
    expect(waiting.milestones.find(step => step.key === "telephone")?.detail).not.toMatch(/You can wait for a notification/)
    expect(waiting.primaryAction?.note).toMatch(/You do not need to change any settings yet/)
    expect(waiting.primaryAction?.note).toMatch(/No action is currently required/)
    expect(waiting.primaryAction?.note).not.toMatch(/You can wait for a notification/)
    const configure = presentSetupCentre(accepted, confirmation, null, null, null, null, review, true, false, "configure")
    expect(configure.nextActionLabel).toBe("Telephone connection")
    expect(configure.primaryAction?.note).toMatch(/not a technical check/i)
    expect(configure.milestones.find(step => step.key === "telephone")?.detail).toMatch(/configure your telephone/)
    expect(configure.milestones.find(step => step.key === "telephone")?.detail).not.toMatch(/You can wait for a notification|No action is currently required/)
    const verified = presentSetupCentre(accepted, confirmation, null, null, null, null, review, true, false, "awaiting_verification")
    expect(verified.nextActionLabel).toBe("Awaiting verification")
    expect(verified.milestones.find(step => step.key === "telephone")?.state).toBe("waiting_telloya")
    expect(verified.milestones.find(step => step.key === "telephone")?.detail).toMatch(/No action is currently required/)
    expect(verified.primaryAction?.note).toMatch(/No action is currently required/)
    const assistance = presentSetupCentre(accepted, confirmation, null, null, null, null, review, false, false, "assistance")
    expect(assistance.nextActionLabel).toBe("Connection assistance")
    expect(assistance.primaryAction?.note).toMatch(/Contact Telloya support/)
    expect(assistance.primaryAction?.note).not.toMatch(/currently available/i)
    expect(assistance.primaryAction?.note).not.toMatch(/You can wait for a notification|do not need to do anything now/i)
    expect(assistance.milestones.find(step => step.key === "telephone")?.detail).toMatch(/Contact Telloya support/)
    expect(assistance.milestones.find(step => step.key === "telephone")?.detail).not.toMatch(/You can wait for a notification|do not need to do anything now/i)
  })
})

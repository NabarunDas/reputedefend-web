import type { CommercialPaymentConfirmation } from "../payments/commercial-confirmation"
import { withProductContext } from "../product-context"
import type { HandoverSubscription, ManagedNumberState } from "./handover"
import type { OfferTier } from "./offer-types"
import {
  assistanceOpen,
  type SetupAssistanceView,
  type SetupConsultationView,
} from "./setup-assistance-model"
import {
  preferenceReviewHref,
  type SetupPreferenceReviewInput,
} from "./preference-review-types"
import { telloyaContactHref } from "../products/enquiry"

export type SetupMilestoneState =
  | "complete"
  | "current"
  | "upcoming"
  | "waiting_customer"
  | "waiting_telloya"

export type SetupMilestoneKey =
  | "payment"
  | "business"
  | "consultation"
  | "preferences"
  | "personalise"
  | "preview"
  | "telephone"
  | "activation"

export type SetupMilestone = {
  key: SetupMilestoneKey
  label: string
  state: SetupMilestoneState
  detail: string
}

export type SetupPaymentSummary = {
  statusLabel: string
  businessName: string
  /** Distinct single-location label when it differs from the business name. */
  locationLabel: string | null
  planLabel: string
  amountLabel: string | null
  cadenceLabel: string | null
  reference: string
  receiptHref: string | null
  periodLabel: string | null
  confirmedAtLabel: string | null
}

export type SetupPrimaryAction = {
  label: string
  kind: "deferred" | "questionnaire" | "workspace" | "help" | "connection"
  href: string | null
  note: string
}

export type SetupQuestionnaireInput = {
  state: "none" | "draft" | "submitted" | "unavailable"
  currentStep?: string | null
}

export type SetupAssistanceInput = {
  assistance: SetupAssistanceView | null
  consultation: SetupConsultationView | null
}

export type { SetupPreferenceReviewInput }

export type SetupReceptionistReviewInput = {
  state: "preparing" | "approval_requested" | "changes_requested" | "accepted" | "none"
}

export type SetupIntroKind =
  | "draft"
  | "submitted"
  | "history"
  | "confirmed"
  | "preparing"
  | "review"
  | "unavailable"

export type SetupCentreModel = {
  product: "Telloya" | "Complete"
  reference: string
  businessName: string
  locations: readonly { locationId: string; locationName: string }[]
  multiLocation: boolean
  financialVerified: boolean
  operationalStatus: HandoverSubscription["operationalStatus"]
  heroMode: "welcome" | "progress" | "active" | "suspended" | "pending_payment"
  introKind: SetupIntroKind | null
  receptionistGroupLabel: string
  showQuestionnaireIntro: boolean
  showReceptionistNext: boolean
  nextActionLabel: string
  payment: SetupPaymentSummary
  milestones: SetupMilestone[]
  primaryAction: SetupPrimaryAction | null
  testSummaryHref: string | null
  helpAction: {
    label: string
    /** In-portal panel target. External contact is secondary fallback only. */
    href: string
    note: string
    contactFallbackHref: string
  } | null
  consultationAppointment: {
    arrangedAtLabel: string
    timezone: string | null
    contactMethod: string | null
    meetingDetails: string | null
  } | null
  assistanceOpen: boolean
  workspaceHref: string | null
  showGuard: boolean
  guardNote: string | null
  locationCards: readonly {
    locationId: string
    locationName: string
    preferenceStatus: "needed" | "recorded" | "unknown"
    configurationStatus: string | null
    telephoneStatus: string | null
    detail: string | null
  }[]
  forwardingShared: readonly {
    locationId: string
    locationName: string
    e164: string
    forwardingLabel: string | null
    carrierName: string | null
    instruction: string
    notice: string
  }[]
  /** Shown while telephone setup is outstanding. Never includes the answering number. */
  telephoneHelp: { carrierName: string | null } | null
  message: string | null
}

/** Existing functional ProfileRelaunch contact page — secondary fallback only. */
export const SETUP_CONTACT_SUPPORT_HREF = "https://profilerelaunch.com/contact"

const WAIT_FOR_NOTIFICATION =
  "You can wait for a notification — you do not need to do anything now."
const CHECK_PROGRESS =
  "No action is currently required. You can return here to check progress."
const NOTIFY_MILESTONES = new Set(["consultation", "preferences", "personalise", "preview"])

function customerMustActNow(text: string): boolean {
  return /message telloya support/i.test(text)
}

function withWaitingGuidance(detail: string, notify: boolean): string {
  if (customerMustActNow(detail)) return detail
  if (/you can wait for a notification|no action is currently required/i.test(detail)) return detail
  const trimmed = detail.trim()
  const base = trimmed.endsWith(".") ? trimmed : `${trimmed}.`
  return `${base} ${notify ? WAIT_FOR_NOTIFICATION : CHECK_PROGRESS}`
}

export function setupAssistancePanelHref(reference: string): string {
  return `#setup-assistance-${encodeURIComponent(reference)}`
}

const PLAN_TIERS = new Set<string>(["Basic", "Growth", "Pro", "Custom"])

export type SetupCentrePlanInput = {
  /** Authoritative Telloya tier from accepted offer or handover when present. */
  tier?: OfferTier | string | null
}

function whenUk(value: string | null | undefined): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return `${new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)} UK`
}

function periodLabel(start: string | null, end: string | null): string | null {
  if (!start || !end) return null
  const from = new Date(start)
  const to = new Date(end)
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return null
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", dateStyle: "medium" })
  return `${fmt.format(from)} – ${fmt.format(to)}`
}

function moneyLabel(amountMinor: number, currency: "GBP"): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(amountMinor / 100)
}

function cadenceLabel(cadence: CommercialPaymentConfirmation["cadence"] | null | undefined): string | null {
  if (cadence === "MONTH") return "Monthly"
  if (cadence === "YEAR") return "Yearly"
  if (cadence === "ONCE") return "One-time"
  return null
}

function contactMethodLabel(method: string | null | undefined): string | null {
  if (method === "telephone") return "Telephone"
  if (method === "video") return "Video call"
  if (method === "either") return "Telephone or video"
  return null
}

/**
 * Plan label from authoritative commercial tier evidence only.
 * Never infer Basic/Growth/Pro/Custom from payment amount.
 */
export function planLabel(
  product: "Telloya" | "Complete",
  plan: SetupCentrePlanInput | null | undefined,
): string {
  if (product === "Complete") return "Complete"
  const tier = typeof plan?.tier === "string" ? plan.tier.trim() : ""
  if (PLAN_TIERS.has(tier)) return `Telloya ${tier}`
  return "Telloya"
}

function firstOpen(milestones: SetupMilestone[]): SetupMilestone | null {
  return milestones.find(step => step.state !== "complete" && step.state !== "upcoming")
    ?? milestones.find(step => step.state === "upcoming")
    ?? null
}

function guardNote(subscription: HandoverSubscription): string | null {
  if (!subscription.guard.included) return null
  if (subscription.guard.assignment === "pending_confirmation") {
    return "Relaunch Guard is included. Location assignment is pending confirmation. Monitoring has not started."
  }
  if (subscription.guard.assignment === "recorded" && subscription.guard.locations.length > 0) {
    const names = subscription.guard.locations.map(location => location.locationName).join(", ")
    return `Relaunch Guard is included for ${names}. Monitoring has not started.`
  }
  if (subscription.guard.status === "pending_setup") {
    return "Relaunch Guard is included. Monitoring setup is pending and has not started."
  }
  return "Relaunch Guard is included. Monitoring has not started."
}

function consultationMilestone(
  consultation: SetupConsultationView | null,
  questionnaireSubmitted: boolean,
  activationComplete: boolean,
): SetupMilestone {
  if (activationComplete && consultation?.status !== "completed" && consultation?.status !== "arranged") {
    return {
      key: "consultation",
      label: "Setup consultation",
      state: "upcoming",
      detail: "Consultation history will appear here when that record is available.",
    }
  }

  const status = consultation?.status ?? null
  if (status === "completed") {
    return {
      key: "consultation",
      label: "Setup consultation",
      state: "complete",
      detail: consultation?.completedAt
        ? `Consultation completed ${whenUk(consultation.completedAt) ?? "with your setup team"}.`
        : "Your setup consultation is complete.",
    }
  }
  if (status === "arranged") {
    const when = whenUk(consultation?.arrangedAt)
    const method = contactMethodLabel(consultation?.contactMethod)
    const parts = [
      when ? `Scheduled for ${when}` : "Your consultation is scheduled",
      consultation?.arrangedTimezone ? `(${consultation.arrangedTimezone})` : null,
      method ? `via ${method.toLowerCase()}` : null,
    ].filter(Boolean)
    return {
      key: "consultation",
      label: "Setup consultation",
      // Arranged evidence is confirmed — show as current until completion, not a vague wait.
      state: "current",
      detail: `${parts.join(" ")}. Full appointment details are shown below.`,
    }
  }
  if (status === "requested" || status === "reschedule_required") {
    return {
      key: "consultation",
      label: "Setup consultation",
      state: "waiting_telloya",
      detail: status === "reschedule_required"
        ? "Your consultation needs to be rescheduled. Your setup team will contact you — this page does not invent available times."
        : "Your consultation is being arranged. Your setup team will contact you to confirm a suitable time — this page does not book an appointment.",
    }
  }
  if (status === "to_arrange" || questionnaireSubmitted) {
    return {
      key: "consultation",
      label: "Setup consultation",
      state: "waiting_telloya",
      detail: "Your answers are ready for review. Awaiting your setup consultation — this page does not book an appointment.",
    }
  }
  if (status === "cancelled") {
    return {
      key: "consultation",
      label: "Setup consultation",
      state: "upcoming",
      detail: "A previous consultation was cancelled. Contact the setup team when you are ready to arrange another conversation.",
    }
  }
  return {
    key: "consultation",
    label: "Setup consultation",
    state: "upcoming",
    detail: "We'll review your preferences together before your receptionist goes live. You can request setup help from this page — it does not book an appointment.",
  }
}

export type ConnectionPosture = "waiting_telloya" | "configure" | "awaiting_verification" | "assistance"

function historicallyActivated(subscription: {
  operationalStatus: HandoverSubscription["operationalStatus"]
  checklist: HandoverSubscription["checklist"]
}): boolean {
  if (subscription.operationalStatus === "active") return true
  return subscription.checklist.some(step => step.key === "activation" && step.state === "complete")
}

function nextActionLabelFor(
  serviceLive: boolean,
  helpRequested: boolean,
  questionnaireSubmitted: boolean,
  questionnaireDraft: boolean,
  consultation: SetupConsultationView | null,
  preference: SetupPreferenceReviewInput | null,
  receptionist: SetupReceptionistReviewInput | null,
  next: SetupMilestone | null,
  connectionReleased = false,
  connectionPosture: ConnectionPosture | null = null,
  managedNumber = false,
  managedReady = false,
  questionnaireUnavailable = false,
): string {
  if (serviceLive) return "Service active"
  if (receptionist?.state === "approval_requested") return "Review your receptionist"
  if (receptionist?.state === "changes_requested") return "Changes in progress"
  if (receptionist?.state === "accepted") {
    if (managedNumber) return managedReady ? "Waiting for Telloya" : "Managed Business Number"
    if (connectionPosture === "assistance") return "Connection assistance"
    if (connectionPosture === "awaiting_verification") return "Awaiting verification"
    return connectionReleased || connectionPosture === "configure" ? "Telephone connection" : "Waiting for Telloya"
  }
  if (receptionist?.state === "preparing") return "Receptionist being prepared"
  if (preference?.customerState === "preparing_receptionist") return "Preparing your receptionist"
  if (preference?.customerState === "confirmed") return "Preferences confirmed"
  if (preference?.customerState === "change_requested") return "Changes requested"
  if (preference?.customerState === "ready_for_review") return "Ready for your review"
  if (preference?.customerState === "preparing") return "Preferences being prepared"
  if (consultation?.status === "completed") return "Consultation complete"
  if (consultation?.status === "arranged") return "Consultation scheduled"
  if (consultation?.status === "requested" || consultation?.status === "reschedule_required") {
    return "Consultation being arranged"
  }
  if (questionnaireSubmitted) return "Review submitted"
  if (helpRequested) return "Help requested"
  if (questionnaireDraft) return "Continue setup"
  if (questionnaireUnavailable) return "Setup details unavailable"
  return next?.label ?? "Setup progress"
}

/**
 * Customer-facing Setup Centre model. Milestone completion uses only existing
 * handover and confirmation evidence. Deferred questionnaire steps stay current
 * or upcoming — never invent completion.
 */
export function questionnaireHref(reference: string): string {
  return `/portal/onboarding/setup/${encodeURIComponent(reference)}/questionnaire`
}

export { preferenceReviewHref }

function setupIntroKind(input: {
  showQuestionnaireIntro: boolean
  historyOnly: boolean
  questionnaireState: SetupQuestionnaireInput["state"]
  preferenceState: SetupPreferenceReviewInput["customerState"] | null
}): SetupIntroKind | null {
  if (!input.showQuestionnaireIntro) return null
  if (input.historyOnly) return "history"
  switch (input.preferenceState) {
    case "confirmed":
    case "preparing_receptionist":
      return "confirmed"
    case "ready_for_review":
      return "review"
    case "change_requested":
    case "preparing":
      return "preparing"
    default:
      if (input.questionnaireState === "unavailable") return "unavailable"
      return input.questionnaireState === "submitted" ? "submitted" : "draft"
  }
}

export function presentSetupCentre(
  subscription: HandoverSubscription,
  confirmation: CommercialPaymentConfirmation | null,
  plan: SetupCentrePlanInput | null = null,
  questionnaire: SetupQuestionnaireInput | null = null,
  evidence: SetupAssistanceInput | null = null,
  preferenceReview: SetupPreferenceReviewInput | null = null,
  receptionistReview: SetupReceptionistReviewInput | null = null,
  connectionReleased = false,
  testSummaryAvailable = false,
  connectionPosture: ConnectionPosture | null = null,
): SetupCentreModel {
  const financialVerified = subscription.financialStatus === "verified"
  const prefs = subscription.servicePreferences
  const prefsComplete = prefs?.state === "complete"
  const prefsPartial = prefs?.state === "partial"
  const reviewState = preferenceReview?.customerState
  const prefsConfirmedNow = reviewState
    ? reviewState === "preparing_receptionist" || reviewState === "confirmed"
    : prefsComplete
  const questionnaireState = questionnaire?.state ?? "none"
  const questionnaireSubmitted = questionnaireState === "submitted"
  const questionnaireDraft = questionnaireState === "draft"
  const assistance = evidence?.assistance ?? null
  const consultation = evidence?.consultation ?? null
  const helpRequested = assistanceOpen(assistance)
  const config = subscription.serviceConfiguration
  const configRecorded = config?.state === "recorded"
  const allocation = subscription.serviceAllocation
  const forwarding = subscription.serviceForwarding
  const managedNumber = forwarding?.connectionMethod === "managed_business_number"
  const managedState = forwarding?.locations[0]?.managedNumberState ?? null
  const managedReady = managedNumber && managedState === "ready"
  const phoneInstructionsReady = !managedNumber && Boolean(forwarding && forwarding.sharedCount > 0)
  const phonePartial = Boolean(
    (allocation && allocation.state !== "needed")
    || (!managedNumber && forwarding && forwarding.sharedCount > 0 && forwarding.state !== "shared"),
  )
  const test = subscription.serviceTest
  const conversationTestPassed = test?.state === "passed"
    || subscription.checklist.some(step => step.key === "test" && step.state === "complete")
  const serviceLive = subscription.operationalStatus === "active"
  const activationComplete = historicallyActivated(subscription)
  const historyOnly = subscription.operationalStatus === "suspended" && !activationComplete

  const milestones: SetupMilestone[] = [
    {
      key: "payment",
      label: "Payment confirmed",
      state: financialVerified ? "complete" : subscription.financialStatus === "awaiting_payment" ? "current" : "upcoming",
      detail: financialVerified
        ? "Your payment is confirmed in your account."
        : "We are still confirming your payment.",
    },
    {
      key: "business",
      label: "Tell us about your business",
      // Active service already cleared setup gates — do not imply onboarding is still open.
      state: activationComplete
        ? "complete"
        : !financialVerified
          ? "upcoming"
          : prefsComplete || questionnaireSubmitted
            ? "complete"
            : historyOnly
              ? (prefsPartial || questionnaireDraft ? "waiting_customer" : "upcoming")
            : prefsPartial || questionnaireDraft
              ? "waiting_customer"
              : questionnaireState === "unavailable"
                ? "waiting_telloya"
                : "current",
      detail: !financialVerified
        ? "Opens after payment is confirmed."
        : activationComplete
          ? (prefsComplete
            ? "Business preferences are recorded for your selected locations."
            : "Setup for this service is complete. Detailed preference history is shown when available.")
          : prefsComplete
            ? "Business preferences are recorded for your selected locations."
            : questionnaireSubmitted
              ? "Your answers are submitted for review. Final preferences are confirmed during your setup consultation."
              : helpRequested
                ? "Help requested. Your questionnaire draft stays saved — continue whenever you like, or wait for the setup team."
                : questionnaireDraft
                  ? "Your questionnaire draft is saved. Continue when you are ready — incomplete answers are fine."
                  : prefsPartial
                    ? "Some locations still need preferences. Your setup team can help finish these."
                    : questionnaireState === "unavailable"
                      ? "We couldn't load your setup details. This does not say whether answers were saved. Recorded progress is unchanged."
                      : "We'll ask a few simple questions about your business. You can request setup help at any time.",
    },
    consultationMilestone(consultation, questionnaireSubmitted, activationComplete),
    {
      key: "preferences",
      label: "Preferences confirmed",
      state: activationComplete
        ? "complete"
        : prefsConfirmedNow
          ? "complete"
          : reviewState === "ready_for_review"
            ? "waiting_customer"
            : reviewState === "change_requested"
              || reviewState === "preparing"
              || consultation?.status === "completed"
              ? "waiting_telloya"
              : !reviewState && prefsPartial
                ? "waiting_customer"
                : "upcoming",
      detail: reviewState === "preparing_receptionist"
        ? "Your preferences are confirmed. Technical setup comes next — your receptionist is not operational yet."
        : reviewState === "confirmed"
          ? "Your receptionist preferences are confirmed."
          : reviewState === "change_requested"
            ? "You asked for adjustments. The current review is preserved until a revised version is ready."
            : reviewState === "ready_for_review"
              ? (preferenceReview?.reviewVersion ?? 1) > 1
                ? "A revised preference review is ready. Confirming this version does not turn the receptionist on. Earlier confirmations stay on record."
                : "A preference review is ready. Confirming this version does not turn the receptionist on."
              : reviewState === "preparing" || consultation?.status === "completed"
                ? "Preferences being prepared from your answers and consultation."
                : !reviewState && prefsComplete
                  ? "Final preferences are recorded for every selected location."
                  : activationComplete
                    ? "Preferences were confirmed during setup. Detailed location history is shown when available."
                    : "Final confirmation happens after your setup consultation.",
    },
    {
      key: "personalise",
      label: configRecorded && !serviceLive
        ? "Receptionist configuration recorded"
        : "Personalise your receptionist",
      state: activationComplete
        ? "complete"
        : prefsConfirmedNow
          ? (configRecorded ? "complete" : "waiting_telloya")
          : "upcoming",
      detail: activationComplete
        ? (configRecorded
          ? (serviceLive
            ? "Your AI receptionist configuration is part of the active service."
            : "Your AI receptionist configuration is recorded.")
          : "Your receptionist was personalised during setup. Configuration detail is shown when available.")
        : configRecorded
          ? "Your AI receptionist configuration has been recorded. This is not yet a customer preview or approval."
          : preferenceReview?.customerState === "preparing_receptionist"
            ? "Preparing your receptionist from confirmed preferences. This is not live yet."
            : prefsComplete
              ? "Your Telloya team prepares the receptionist from your confirmed preferences."
              : "Starts after preferences are confirmed.",
    },
    {
      key: "preview",
      label: "Preview and approve",
      state: activationComplete && !receptionistReview
        ? "upcoming"
        : receptionistReview?.state === "accepted"
          ? "complete"
          : receptionistReview?.state === "approval_requested"
            ? "waiting_customer"
            : receptionistReview?.state === "changes_requested" || receptionistReview?.state === "preparing"
              ? "waiting_telloya"
              : "upcoming",
      detail: receptionistReview?.state === "accepted"
        ? "You approved this receptionist. It is not answering live calls."
        : receptionistReview?.state === "approval_requested"
          ? "Your receptionist is awaiting your approval. Approving it does not turn it on or make it answer live calls."
          : receptionistReview?.state === "changes_requested"
            ? "You asked for changes. Those changes are being made, and the receptionist is not answering calls."
            : receptionistReview?.state === "preparing"
              ? "Your receptionist is being prepared for your review. It is not answering calls."
              : activationComplete
                ? "Customer preview and approval history will appear here when that record is available."
                : configRecorded
                  ? "Customer preview and approval are not recorded yet. Configuration alone does not complete this step."
                  : "Available after the receptionist is personalised and shared for your review.",
    },
    {
      key: "telephone",
      label: managedNumber ? "Managed Business Number" : "Connect your telephone",
      // Shared forwarding instructions are not proof the line is connected.
      // Number allocation is not approval to go live.
      state: managedReady
        ? "complete"
        : activationComplete
          ? "upcoming"
          : managedNumber
          ? "waiting_telloya"
          : receptionistReview?.state === "accepted"
            ? ((connectionPosture ?? (connectionReleased ? "configure" : "waiting_telloya")) === "configure" ? "waiting_customer" : "waiting_telloya")
            : phoneInstructionsReady || phonePartial
              ? "waiting_telloya"
              : configRecorded
                ? "waiting_telloya"
                : "upcoming",
      detail: activationComplete && !managedReady
        ? "Telephone connection history will appear here when that record is available."
        : managedReady && serviceLive
          ? "Your telephone connection is part of the active service."
          : managedReady && activationComplete
            ? "The Managed Business Number connection is recorded."
        : managedNumber
          ? managedNumberDetail(managedState)
          : receptionistReview?.state === "accepted" && (connectionPosture === "assistance")
            ? "This provider is not suitable for standard call forwarding. Contact Telloya support. Managed telephony is not offered, and the receptionist is not answering live calls."
            : receptionistReview?.state === "accepted" && connectionPosture === "awaiting_verification"
              ? "You have confirmed the configuration. Telloya still has to verify the forwarded call. The receptionist is not answering live calls."
              : receptionistReview?.state === "accepted" && (connectionReleased || connectionPosture === "configure")
                ? "You need to configure your telephone. Configuring forwarding is not the connection check, and the receptionist is not answering live calls."
                : receptionistReview?.state === "accepted"
                  ? "Waiting for Telloya. Your receptionist is ready. We are preparing your telephone connection. You do not need to change any settings yet. There is no number to copy yet, and the receptionist is not answering live calls."
                  : "Your telephone connection is next. Nothing to do yet.",
    },
    {
      key: "activation",
      label: "Testing and activation",
      state: activationComplete
        ? "complete"
        : managedReady || conversationTestPassed
          ? "waiting_telloya"
          : phoneInstructionsReady || configRecorded
            ? "waiting_telloya"
            : "upcoming",
      detail: serviceLive
        ? "Your service is active."
        : activationComplete && subscription.operationalStatus === "suspended"
          ? "This service is suspended. Historical records remain available."
        : managedReady
          ? "The Managed Business Number connection is ready. Service activation is a separate step, and the receptionist is not answering live calls."
          : receptionistReview?.state === "accepted"
            ? "Connection verification is still pending. Telloya is not ready for activation, and the receptionist is not answering live calls."
            : conversationTestPassed
              ? "Conversation testing passed. That is separate from telephone connection verification. Final activation still needs confirmation."
              : "Conversation testing and telephone connection checks happen before activation. Payment does not turn the receptionist on.",
    },
  ]

  let sawCurrent = false
  const normalised = milestones.map(step => {
    if (activationComplete && step.state === "current") return { ...step, state: "upcoming" as const }
    if (step.state !== "current") return step
    if (sawCurrent) return { ...step, state: "upcoming" as const }
    sawCurrent = true
    return step
  })
  if (!sawCurrent && financialVerified && !activationComplete && !historyOnly) {
    const waiting = normalised.findIndex(step => step.state === "waiting_customer" || step.state === "waiting_telloya")
    if (waiting < 0) {
      const upcoming = normalised.findIndex(step => step.state === "upcoming" && step.key !== "consultation" && step.key !== "preview")
      if (upcoming >= 0) {
        normalised[upcoming] = { ...normalised[upcoming], state: "current" }
      }
    }
  }
  const finalMilestones = normalised.map(step =>
    step.state === "waiting_telloya"
      ? {
          ...step,
          detail: withWaitingGuidance(
            step.detail,
            NOTIFY_MILESTONES.has(step.key) || (step.key === "activation" && /activation is a separate step/i.test(step.detail)),
          ),
        }
      : step,
  )
  const next = firstOpen(finalMilestones)
  const receiptHref = confirmation?.status === "verified" && confirmation.receiptSelector
    ? withProductContext(
      `/portal/payments/commercial-receipt?selector=${confirmation.receiptSelector}&return=setup`,
      "telloya",
    )
    : null

  const showReceptionistNext = !historyOnly && (
    receptionistReview?.state === "approval_requested"
    || receptionistReview?.state === "changes_requested"
    || receptionistReview?.state === "accepted"
  )
  const showQuestionnaireIntro = financialVerified
    && !activationComplete
    && !showReceptionistNext
    && (!historyOnly || questionnaireSubmitted)
  const workspaceHref = activationComplete ? "/portal/telloya" : null
  const href = questionnaireHref(subscription.reference)

  const primaryAction: SetupPrimaryAction | null = activationComplete
    ? {
        label: "Open your Telloya workspace",
        kind: "workspace",
        href: "/portal/telloya",
        note: serviceLive
          ? "Your service is active. Setup history stays available here for reference."
          : subscription.operationalStatus === "suspended"
            ? "This service is suspended. Historical calls, enquiries and usage remain available."
            : "Setup history stays available here for reference.",
      }
    : historyOnly
      ? questionnaireSubmitted
        ? {
            label: "View your submitted answers",
            kind: "questionnaire",
            href,
            note: "Your service is suspended. You can review your submitted setup details and contact us for help.",
          }
        : null
    : receptionistReview?.state === "approval_requested"
      ? {
          label: "Review your receptionist",
          kind: "questionnaire",
          href: `/portal/onboarding/setup/${encodeURIComponent(subscription.reference)}/receptionist`,
          note: "It has passed internal testing. Approving it does not turn it on or make it answer live calls.",
        }
    : receptionistReview?.state === "changes_requested"
      ? {
          label: "Changes in progress",
          kind: "deferred",
          href: `/portal/onboarding/setup/${encodeURIComponent(subscription.reference)}/receptionist`,
          note: "Your feedback is with the setup team. The receptionist is not answering calls.",
        }
    : receptionistReview?.state === "accepted" && managedNumber && managedReady
      ? {
          label: "Waiting for Telloya",
          kind: "deferred",
          href: `/portal/onboarding/setup/${encodeURIComponent(subscription.reference)}/connection`,
          note: "The Managed Business Number connection is ready. Service activation is a separate step, and the receptionist is not answering live calls.",
        }
    : receptionistReview?.state === "accepted" && managedNumber
      ? {
          label: "Managed Business Number",
          kind: "connection",
          href: `/portal/onboarding/setup/${encodeURIComponent(subscription.reference)}/connection`,
          note: "Telloya assigns and configures this business number. You do not need to set up call forwarding. The receptionist is not answering live calls.",
        }
    : receptionistReview?.state === "accepted" && connectionPosture === "assistance"
      ? {
          label: "Connection assistance",
          kind: "connection",
          href: `/portal/onboarding/setup/${encodeURIComponent(subscription.reference)}/connection`,
          note: "This provider is not suitable for standard call forwarding. Managed telephony is not offered. Contact Telloya support. A direct test does not verify forwarding, and the receptionist is not answering live calls.",
        }
    : receptionistReview?.state === "accepted" && connectionPosture === "awaiting_verification"
      ? {
          label: "Awaiting verification",
          kind: "deferred",
          href: `/portal/onboarding/setup/${encodeURIComponent(subscription.reference)}/connection`,
          note: "You confirmed the settings. Telloya has not verified a forwarded call. A direct test is a separate check, and the receptionist is not answering live calls.",
        }
    : receptionistReview?.state === "accepted" && (connectionReleased || connectionPosture === "configure")
      ? {
          label: "Telephone connection",
          kind: "connection",
          href: `/portal/onboarding/setup/${encodeURIComponent(subscription.reference)}/connection`,
          note: "Saying you have configured forwarding is not a technical check. A direct test does not verify forwarding, and the receptionist is not answering live calls.",
        }
    : receptionistReview?.state === "accepted"
      ? {
          label: "Waiting for Telloya",
          kind: "deferred",
          href: `/portal/onboarding/setup/${encodeURIComponent(subscription.reference)}/connection`,
          note: "Your receptionist is ready. We are preparing your telephone connection. You do not need to change any settings yet. The receptionist is not answering live calls.",
        }
    : preferenceReview?.customerState === "ready_for_review"
      ? {
          label: "Review your receptionist preferences",
          kind: "questionnaire",
          href: preferenceReviewHref(subscription.reference),
          note: "Confirming these preferences does not turn the receptionist on or take a further payment.",
        }
      : preferenceReview?.customerState === "preparing_receptionist" || preferenceReview?.customerState === "confirmed"
        ? {
            label: "View confirmed preferences",
            kind: "questionnaire",
            href: preferenceReviewHref(subscription.reference),
            note: "Technical setup comes next. Your receptionist is not operational yet.",
          }
      : preferenceReview?.customerState === "change_requested" || preferenceReview?.customerState === "preparing"
        ? {
            label: "View preference review",
            kind: "questionnaire",
            href: preferenceReviewHref(subscription.reference),
            note: preferenceReview.customerState === "change_requested"
              ? "Your change request is with the setup team. The current review is preserved."
              : "Your setup team is preparing the proposed preferences.",
          }
      : showQuestionnaireIntro && questionnaireState === "unavailable"
      ? {
          label: "Try again",
          kind: "help",
          href: "/portal/onboarding/setup",
          note: "This does not say whether answers were saved. Recorded progress is unchanged.",
        }
      : showQuestionnaireIntro
      ? {
          label: questionnaireSubmitted
            ? (subscription.operationalStatus === "suspended" ? "View your submitted answers" : "Review your answers")
            : questionnaireDraft || prefsPartial || helpRequested
              ? "Continue your setup"
              : "Start personalising",
          kind: "questionnaire",
          href,
          note: questionnaireSubmitted
            ? (subscription.operationalStatus === "suspended"
              ? "Your service is suspended. You can review your submitted setup details and contact us for help."
              : "Submission is for your setup consultation. It does not finalise configuration or turn the receptionist on.")
            : helpRequested
              ? "Your help request is open. You can keep answering setup questions whenever you like."
              : "You can save as you go and come back later.",
        }
      : null
  const deferredNotify = primaryAction?.kind === "deferred"
    && (
      receptionistReview?.state === "changes_requested"
      || (receptionistReview?.state === "accepted" && managedReady)
    )
  const resolvedPrimary = primaryAction?.kind === "deferred"
    ? { ...primaryAction, note: withWaitingGuidance(primaryAction.note, deferredNotify) }
    : primaryAction

  const introKind = setupIntroKind({
    showQuestionnaireIntro,
    historyOnly,
    questionnaireState,
    preferenceState: reviewState ?? null,
  })
  const receptionistPreparedForCustomer = serviceLive
    || receptionistReview?.state === "approval_requested"
    || receptionistReview?.state === "accepted"
    || receptionistReview?.state === "changes_requested"
  const receptionistGroupLabel = configRecorded && !receptionistPreparedForCustomer
    ? "Receptionist configuration recorded"
    : "Receptionist prepared"
  const preferenceStage = introKind === "confirmed"
    || introKind === "review"
    || introKind === "preparing"
  const supportHelp = telloyaContactHref
    ? {
        label: "Contact Telloya support",
        href: telloyaContactHref,
        note: historyOnly || subscription.operationalStatus === "suspended"
          ? "Email Telloya if you need help with this suspended service. This does not book an appointment or restart setup."
          : "Email Telloya support. This does not restart setup or change your confirmed preferences.",
        contactFallbackHref: telloyaContactHref,
      }
    : null
  const helpAction = historyOnly
    || (showQuestionnaireIntro && subscription.operationalStatus === "suspended")
    || introKind === "unavailable"
    ? supportHelp
    : showQuestionnaireIntro && preferenceStage
      ? supportHelp
      : showQuestionnaireIntro
        ? {
            label: helpRequested ? "Update help request" : "Help me set up",
            href: setupAssistancePanelHref(subscription.reference),
            note: helpRequested
              ? "Your help request is already open. You can update preferred times here. This does not book an appointment."
              : "Request setup help without leaving this page. Your answers are saved first. This does not book an appointment.",
            contactFallbackHref: SETUP_CONTACT_SUPPORT_HREF,
          }
        : null

  const consultationAppointment = consultation?.status === "arranged"
    ? {
        arrangedAtLabel: whenUk(consultation.arrangedAt) ?? "Time confirmed by your setup team",
        timezone: consultation.arrangedTimezone,
        contactMethod: contactMethodLabel(consultation.contactMethod),
        meetingDetails: consultation.meetingDetails,
      }
    : null

  const heroMode: SetupCentreModel["heroMode"] = serviceLive
    ? "active"
    : activationComplete && subscription.operationalStatus === "suspended"
      ? "suspended"
      : financialVerified
        ? (subscription.operationalStatus === "not_started" ? "welcome" : "progress")
        : "pending_payment"

  const locationCards = subscription.locations.map(location => {
    const preference = prefs?.locations.find(entry => entry.locationId === location.locationId)
    const configuration = config?.locations.find(entry => entry.locationId === location.locationId)
    const telephone = forwarding?.locations.find(entry => entry.locationId === location.locationId)
      ?? allocation?.locations.find(entry => entry.locationId === location.locationId)
    const preferenceStatus: "needed" | "recorded" | "unknown" =
      preference?.status === "recorded" || preference?.status === "needed"
        ? preference.status
        : "unknown"
    return {
      locationId: location.locationId,
      locationName: location.locationName,
      preferenceStatus,
      configurationStatus: configuration?.status ?? null,
      telephoneStatus: telephone && "status" in telephone ? String(telephone.status) : null,
      detail: preference?.status === "recorded"
        ? preference.note
        : configuration?.note ?? (telephone && "notice" in telephone ? telephone.notice : null),
    }
  })

  // The setup home never shows the answering number. A shared instruction is
  // not a release. The connection page shows the number only after Telloya
  // records a current controlled-test release.
  const forwardingShared = [] as SetupCentreModel["forwardingShared"]
  const telephoneHelp = !managedNumber
    && subscription.product === "Telloya"
    && !activationComplete
    && subscription.operationalStatus !== "suspended"
    ? { carrierName: knownForwardingCarrier(subscription) }
    : null

  return {
    product: subscription.product,
    reference: subscription.reference,
    businessName: subscription.businessName,
    locations: subscription.locations,
    multiLocation: subscription.locations.length > 1,
    financialVerified,
    operationalStatus: subscription.operationalStatus,
    heroMode,
    introKind,
    receptionistGroupLabel,
    showQuestionnaireIntro,
    showReceptionistNext,
    nextActionLabel: subscription.operationalStatus === "suspended"
      ? "Service suspended"
      : nextActionLabelFor(
        serviceLive,
        helpRequested,
        questionnaireSubmitted,
        questionnaireDraft,
        consultation,
        preferenceReview,
        receptionistReview,
        next,
        connectionReleased,
        connectionPosture,
        managedNumber,
        managedReady,
        questionnaireState === "unavailable",
      ),
    payment: {
      statusLabel: financialVerified ? "Payment confirmed" : subscription.customerDisplay,
      businessName: confirmation?.businessName || subscription.businessName,
      locationLabel: (() => {
        if (subscription.locations.length !== 1) return null
        const name = subscription.locations[0]?.locationName?.trim()
        if (!name) return null
        const business = (confirmation?.businessName || subscription.businessName).trim()
        if (name.toLowerCase() === business.toLowerCase()) return null
        return name
      })(),
      planLabel: planLabel(subscription.product, plan),
      amountLabel: confirmation?.status === "verified"
        ? moneyLabel(confirmation.amountMinor, confirmation.currency)
        : null,
      cadenceLabel: confirmation?.status === "verified" ? cadenceLabel(confirmation.cadence) : null,
      reference: confirmation?.transactionRef || subscription.reference,
      receiptHref,
      periodLabel: periodLabel(
        confirmation?.periodStart ?? subscription.periodStart,
        confirmation?.periodEnd ?? subscription.periodEnd,
      ),
      confirmedAtLabel: whenUk(confirmation?.paidAt ?? subscription.paymentConfirmedAt),
    },
    milestones: finalMilestones,
    primaryAction: resolvedPrimary,
    testSummaryHref: testSummaryAvailable
      ? `/portal/onboarding/setup/${encodeURIComponent(subscription.reference)}/connection`
      : null,
    helpAction,
    consultationAppointment,
    assistanceOpen: helpRequested,
    workspaceHref,
    showGuard: subscription.guard.included,
    guardNote: guardNote(subscription),
    locationCards,
    forwardingShared,
    telephoneHelp,
    message: subscription.message,
  }
}

function managedNumberDetail(state: ManagedNumberState | null): string {
  if (state === "assigned") {
    return "Telloya has assigned your business number and is configuring it. You do not need to set up call forwarding. The receptionist is not answering live calls."
  }
  if (state === "verifying") {
    return "Telloya is verifying the destination for your Managed Business Number. You do not need to set up call forwarding. The receptionist is not answering live calls."
  }
  if (state === "ready") {
    return "The Managed Business Number connection is ready. Service activation is a separate step, and the receptionist is not answering live calls."
  }
  return "Telloya will assign and configure your business number. You do not need to set up call forwarding. The receptionist is not answering live calls."
}

function knownForwardingCarrier(subscription: HandoverSubscription): string | null {
  for (const location of subscription.serviceForwarding?.locations ?? []) {
    if (location.carrierKnown === true && typeof location.carrierName === "string") {
      const name = location.carrierName.trim()
      if (name.length >= 2) return name
    }
  }
  return null
}

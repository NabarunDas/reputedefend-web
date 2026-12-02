import type { CommercialPaymentConfirmation } from "../payments/commercial-confirmation"
import type { HandoverSubscription } from "./handover"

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
  kind: "deferred" | "help"
  href: string | null
  note: string
}

export type SetupCentreModel = {
  product: "Telloya" | "Complete"
  reference: string
  businessName: string
  locations: readonly { locationId: string; locationName: string }[]
  multiLocation: boolean
  financialVerified: boolean
  operationalStatus: HandoverSubscription["operationalStatus"]
  heroMode: "welcome" | "progress" | "active" | "pending_payment"
  nextActionLabel: string
  payment: SetupPaymentSummary
  milestones: SetupMilestone[]
  primaryAction: SetupPrimaryAction
  helpAction: { label: string; href: string; note: string }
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
  message: string | null
}

const HELP_HREF = "/portal/messages"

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

function planLabel(product: "Telloya" | "Complete", confirmation: CommercialPaymentConfirmation | null): string {
  if (confirmation?.product === "Telloya" || product === "Telloya") {
    if (confirmation?.amountMinor === 4900) return "Telloya Basic"
    return "Telloya"
  }
  return "Complete"
}

function firstOpen(milestones: SetupMilestone[]): SetupMilestone | null {
  return milestones.find(step => step.state !== "complete" && step.state !== "upcoming")
    ?? milestones.find(step => step.state === "upcoming")
    ?? null
}

/**
 * Customer-facing Setup Centre model. Milestone completion uses only existing
 * handover and confirmation evidence. Deferred questionnaire steps stay current
 * or upcoming — never invent completion.
 */
export function presentSetupCentre(
  subscription: HandoverSubscription,
  confirmation: CommercialPaymentConfirmation | null,
): SetupCentreModel {
  const financialVerified = subscription.financialStatus === "verified"
  const prefs = subscription.servicePreferences
  const prefsComplete = prefs?.state === "complete"
  const prefsPartial = prefs?.state === "partial"
  const config = subscription.serviceConfiguration
  const configRecorded = config?.state === "recorded"
  const configNeeded = !config || config.state === "needed" || config.state === "partial" || config.state === "review"
  const allocation = subscription.serviceAllocation
  const forwarding = subscription.serviceForwarding
  const phoneShared = Boolean(forwarding && forwarding.sharedCount > 0 && forwarding.state === "shared")
  const phonePartial = Boolean(
    (allocation && allocation.state !== "needed")
    || (forwarding && forwarding.sharedCount > 0 && forwarding.state !== "shared"),
  )
  const test = subscription.serviceTest
  const testPassed = test?.state === "passed" || subscription.checklist.some(step => step.key === "test" && step.state === "complete")
  const activationComplete = subscription.operationalStatus === "active"
    || subscription.checklist.some(step => step.key === "activation" && step.state === "complete")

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
      state: !financialVerified
        ? "upcoming"
        : prefsComplete
          ? "complete"
          : prefsPartial
            ? "waiting_telloya"
            : "current",
      detail: !financialVerified
        ? "Opens after payment is confirmed."
        : prefsComplete
          ? "Business preferences are recorded."
          : prefsPartial
            ? "Some locations still need preferences. Your setup team can help finish these."
            : "Answer a few simple questions when they open, or ask our setup team for help.",
    },
    {
      key: "consultation",
      label: "Setup consultation",
      state: !financialVerified
        ? "upcoming"
        : prefsComplete
          ? "complete"
          : "upcoming",
      detail: "We'll review your preferences together before your receptionist goes live. Booking is not available in this view yet — use Help me set up.",
    },
    {
      key: "preferences",
      label: "Preferences confirmed",
      state: prefsComplete ? "complete" : prefsPartial ? "waiting_customer" : financialVerified ? "upcoming" : "upcoming",
      detail: prefsComplete
        ? "Final preferences are recorded for every selected location."
        : "Final confirmation happens after your setup consultation.",
    },
    {
      key: "personalise",
      label: "Personalise your receptionist",
      state: prefsComplete
        ? (configRecorded ? "complete" : "waiting_telloya")
        : "upcoming",
      detail: configRecorded
        ? "Your AI receptionist configuration has been recorded."
        : prefsComplete
          ? "Your Telloya team is preparing the receptionist from your confirmed preferences."
          : "Starts after preferences are confirmed.",
    },
    {
      key: "preview",
      label: "Preview and approve",
      state: configRecorded ? "waiting_telloya" : "upcoming",
      detail: configRecorded
        ? "Preview and approval open once your team shares the prepared receptionist."
        : "Available after the receptionist is personalised.",
    },
    {
      key: "telephone",
      label: "Connect your telephone",
      state: phoneShared
        ? "complete"
        : phonePartial
          ? "waiting_telloya"
          : configRecorded
            ? "waiting_telloya"
            : "upcoming",
      detail: phoneShared
        ? "Forwarding instructions are ready for the final connection."
        : "Telephone allocation and forwarding follow receptionist preparation.",
    },
    {
      key: "activation",
      label: "Testing and activation",
      state: activationComplete
        ? "complete"
        : testPassed
          ? "waiting_telloya"
          : phoneShared || configRecorded
            ? "waiting_telloya"
            : "upcoming",
      detail: activationComplete
        ? "Your service is active."
        : testPassed
          ? "Conversation testing passed. Final activation still needs confirmation."
          : "End-to-end testing happens before activation. Payment does not turn the receptionist on.",
    },
  ]

  // Keep a single current step when several could compete.
  let sawCurrent = false
  const normalised = milestones.map(step => {
    if (step.state !== "current") return step
    if (sawCurrent) return { ...step, state: "upcoming" as const }
    sawCurrent = true
    return step
  })
  if (!sawCurrent && financialVerified && !activationComplete) {
    const waiting = normalised.findIndex(step => step.state === "waiting_customer" || step.state === "waiting_telloya")
    if (waiting < 0) {
      const upcoming = normalised.findIndex(step => step.state === "upcoming")
      if (upcoming >= 0) {
        normalised[upcoming] = { ...normalised[upcoming], state: "current" }
      }
    }
  }
  const finalMilestones = normalised

  const next = firstOpen(finalMilestones)
  const receiptHref = confirmation?.status === "verified" && confirmation.receiptSelector
    ? `/portal/payments/commercial-receipt?selector=${confirmation.receiptSelector}`
    : null

  const primaryAction: SetupPrimaryAction = financialVerified && !activationComplete
    ? {
        label: prefsPartial || prefsComplete ? "Continue your setup" : "Start personalising your receptionist",
        kind: "deferred",
        href: null,
        note: "Personalisation questions open in the next release. Your answers will save securely here — nothing is stored in this browser. Until then, ask our setup team for help and we will use the same questionnaire with you.",
      }
    : {
        label: "View setup progress",
        kind: "deferred",
        href: null,
        note: financialVerified
          ? "Your service setup continues with the Telloya team."
          : "Personalisation opens after payment is confirmed.",
      }

  const heroMode: SetupCentreModel["heroMode"] = activationComplete
    ? "active"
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

  const forwardingShared = (forwarding?.locations ?? [])
    .filter(location => location.status === "shared" && location.e164 && location.instruction)
    .map(location => ({
      locationId: location.locationId,
      locationName: location.locationName,
      e164: location.e164!,
      forwardingLabel: location.forwardingLabel,
      carrierName: location.carrierKnown ? location.carrierName : null,
      instruction: location.instruction!,
      notice: location.notice,
    }))

  return {
    product: subscription.product,
    reference: subscription.reference,
    businessName: subscription.businessName,
    locations: subscription.locations,
    multiLocation: subscription.locations.length > 1,
    financialVerified,
    operationalStatus: subscription.operationalStatus,
    heroMode,
    nextActionLabel: next?.label ?? "Setup complete",
    payment: {
      statusLabel: financialVerified ? "Payment confirmed" : subscription.customerDisplay,
      businessName: confirmation?.businessName || subscription.businessName,
      planLabel: planLabel(subscription.product, confirmation),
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
    primaryAction,
    helpAction: {
      label: "Help me set up",
      href: HELP_HREF,
      note: "Need a little help? We'll save your answers and help you complete the remaining questions. Assistance is a normal part of setup — not a failure to finish alone.",
    },
    showGuard: subscription.guard.included,
    guardNote: subscription.guard.included
      ? "Relaunch Guard is included. Monitoring setup is pending and has not started."
      : null,
    locationCards,
    forwardingShared,
    message: subscription.message,
  }
}

import type { ActivationRequirement, ConnectionLocation, ForwardingLocationProgress, SetupQueueItem } from "./setup-queue"
import type { SetupStageId } from "./setup-journey"
import { providerConnectionAssistance } from "../../../customer/lib/portal/telloya/call-forwarding-help"

export type GuideOwner = "admin" | "customer" | "telloya"

export type GuideStepId = "line" | "instructions" | "share" | "customer" | "evidence" | "readiness" | "assistance"

export type GuideStep = {
  id: GuideStepId
  title: string
  owner: GuideOwner
  state: "complete" | "current" | "upcoming"
  detail: string
  href: string | null
  hrefLabel: string | null
}

export type ConnectionGuide = {
  locationId: string
  locationName: string
  completedCount: number
  outstandingCount: number
  next: GuideStep
  steps: GuideStep[]
  completed: GuideStep[]
  groups: { owner: GuideOwner; title: string; steps: GuideStep[] }[]
  assistance: boolean
  helpHref: string
  helpLabel: string
  serviceType: string | null
  providerLabel: string
  directTestRetained: boolean
  customerConfirmed: boolean
  otherLocations: { locationId: string; locationName: string; outstanding: boolean }[]
}

const OWNER_TITLE: Record<GuideOwner, string> = {
  admin: "Admin actions",
  customer: "Customer actions",
  telloya: "Telloya system checks",
}

const BLOCKER_STAGE: Record<string, { label: string; stage: SetupStageId }> = {
  payment: { label: "Payment", stage: "payment" },
  provision: { label: "Service provision", stage: "number" },
  allocation: { label: "Assigned number", stage: "number" },
  instruction: { label: "Forwarding instructions", stage: "forwarding" },
  mismatch: { label: "Receptionist acceptance", stage: "demonstration" },
  acceptance: { label: "Customer acceptance", stage: "demonstration" },
  internal_test: { label: "Conversation test", stage: "testing" },
  business_number: { label: "Business number", stage: "connection" },
  unsafe_instruction: { label: "Forwarding instructions", stage: "forwarding" },
  revert_plan: { label: "Restoration steps", stage: "forwarding" },
  provider_line: { label: "Service type", stage: "connection" },
  owner_binding: { label: "Number owner", stage: "number" },
  provider_admission: { label: "Provider read", stage: "connection" },
}

const ADMIN_REQUIREMENTS = new Set([
  "payment",
  "entitlement",
  "preferences",
  "configuration",
  "allocation",
  "business_number",
  "safe_instruction",
  "internal_qa",
])

const CUSTOMER_REQUIREMENTS = new Set(["acceptance"])

export function requirementOwner(id: string): GuideOwner {
  if (CUSTOMER_REQUIREMENTS.has(id)) return "customer"
  if (ADMIN_REQUIREMENTS.has(id)) return "admin"
  return "telloya"
}

export function requirementStage(id: string): SetupStageId | null {
  switch (id) {
    case "payment":
      return "payment"
    case "preferences":
      return "preferences"
    case "configuration":
      return "configuration"
    case "allocation":
      return "number"
    case "business_number":
    case "safe_instruction":
      return id === "safe_instruction" ? "forwarding" : "connection"
    case "internal_qa":
      return "testing"
    case "acceptance":
      return "demonstration"
    default:
      return null
  }
}

export function stageHref(reference: string, stage: SetupStageId): string {
  return `/telloya/setup/${encodeURIComponent(reference)}?stage=${stage}`
}

export function blockerLink(reference: string, blocker: string): { label: string; href: string } {
  const known = BLOCKER_STAGE[blocker]
  if (!known) return { label: blocker, href: stageHref(reference, "connection") }
  return { label: known.label, href: stageHref(reference, known.stage) }
}

function restorationRecorded(text: string | null | undefined): boolean {
  return !!text && /turn forwarding off|disable forwarding|revert forwarding/i.test(text)
}

function preliminaryInstruction(text: string | null | undefined, status: string | null | undefined): boolean {
  if (!text || status !== "shared") return true
  if (/do not enable/i.test(text)) return true
  return !restorationRecorded(text)
}

function directTestRetained(place: ConnectionLocation | undefined): boolean {
  const status = place?.directTest?.status
  return status === "recorded" || status === "consumed"
}

/** Physical forwarding stays unverified while the server reports no correlated evidence. */
function evidenceVerified(progress: SetupQueueItem["connectionProgress"]): boolean {
  const evidence: string | undefined = progress?.forwardingEvidence
  return evidence != null && evidence !== "unavailable"
}

function step(partial: Omit<GuideStep, "state"> & { complete: boolean }): Omit<GuideStep, "state"> & { complete: boolean } {
  return partial
}

export function buildConnectionGuide(item: SetupQueueItem, locationId: string | null): ConnectionGuide | null {
  const progress = item.connectionProgress
  const locations = progress?.locations ?? []
  const place = locations.find(location => location.locationId === locationId) ?? locations[0]
  if (!place) return null
  const forwarding = item.forwardingProgress?.locations.find(location => location.locationId === place.locationId)
  const assistance = providerConnectionAssistance(forwarding?.carrierName ?? null)
  const businessNumber = place.businessNumber ?? forwarding?.customerTelephone ?? null
  const carrierReady = forwarding?.carrierKnown === true && !!forwarding.carrierName?.trim()
  const lineReady = !!businessNumber && carrierReady
  const sharedFinal = !preliminaryInstruction(place.instructionText ?? forwarding?.instructionText, place.forwardingStatus === "shared" ? "shared" : forwarding?.status)
  const released = !!place.releaseId
  const confirmed = place.verificationStatus === "forwarding_confirmed"
  const verified = evidenceVerified(progress)
  const blockers = place.releaseBlockers ?? []
  const blockerText = blockers.length
    ? `Still needed: ${blockers.map(blocker => blockerLink(item.reference, blocker).label).join(", ")}.`
    : "The answering number can be released for the customer to see. Releasing it does not prove forwarding."

  const drafts: Array<Omit<GuideStep, "state"> & { complete: boolean }> = []
  drafts.push(step({
    id: "line",
    title: "Business number, provider and service type",
    owner: "admin",
    complete: lineReady,
    detail: lineReady
      ? `${businessNumber} · ${assistance.guide.providerLabel}${assistance.serviceType ? ` · ${assistance.serviceType}` : ""}.`
      : "Confirm the customer's own business number and telephone provider. The service type is the landline, mobile or business system used for forwarding.",
    href: lineReady ? null : stageHref(item.reference, carrierReady ? "connection" : "forwarding"),
    hrefLabel: lineReady ? null : carrierReady ? "Record the business number" : "Record the telephone provider",
  }))
  if (assistance.unsupported) {
    drafts.push(step({
      id: "assistance",
      title: "Connection assistance",
      owner: "telloya",
      complete: false,
      detail: assistance.message,
      href: assistance.guide.href,
      hrefLabel: assistance.guide.linkLabel,
    }))
  } else {
    drafts.push(step({
      id: "instructions",
      title: sharedFinal ? "Forwarding instructions shared" : "Prepare forwarding instructions",
      owner: "admin",
      complete: sharedFinal,
      detail: sharedFinal
        ? "These are the shared forwarding instructions, including how to turn forwarding off. They are not a verified connection."
        : "The current note is preliminary guidance. Prepare the provider instructions and the exact restoration step, then record them. Sharing guidance does not verify forwarding.",
      href: sharedFinal ? assistance.guide.href : stageHref(item.reference, "forwarding"),
      hrefLabel: sharedFinal ? assistance.guide.linkLabel : "Open the forwarding step",
    }))
    drafts.push(step({
      id: "share",
      title: "Share the answering number",
      owner: "admin",
      complete: released,
      detail: released
        ? "The customer can see the answering number in the portal. That release is not a verified forwarded call."
        : blockerText,
      href: released ? null : stageHref(item.reference, "connection"),
      hrefLabel: released ? null : "Connection step",
    }))
    drafts.push(step({
      id: "customer",
      title: "Customer configuration",
      owner: "customer",
      complete: confirmed,
      detail: confirmed
        ? "The customer has confirmed the configuration. That confirmation is not technical verification."
        : released
          ? "The customer needs to configure the telephone and confirm it. Telloya is not waiting to mark this complete."
          : "The customer is waiting for Telloya to share the answering number.",
      href: null,
      hrefLabel: null,
    }))
  }
  drafts.push(step({
    id: "evidence",
    title: "Forwarded-call verification",
    owner: "telloya",
    complete: verified,
    detail: "Controlled forwarded-call verification needs correlated provider evidence. Physical forwarding is not verified. This page does not place the call or invent a result.",
    href: null,
    hrefLabel: null,
  }))
  drafts.push(step({
    id: "readiness",
    title: "Activation readiness",
    owner: "admin",
    complete: false,
    detail: "Review the readiness checks and the draft activation note. Live activation stays closed until every required check and a separate release control permit it.",
    href: stageHref(item.reference, "activation"),
    hrefLabel: "Review activation readiness",
  }))

  const firstOpen = drafts.findIndex(entry => !entry.complete)
  const steps: GuideStep[] = drafts.map((entry, index) => ({
    id: entry.id,
    title: entry.title,
    owner: entry.owner,
    detail: entry.detail,
    href: entry.href,
    hrefLabel: entry.hrefLabel,
    state: entry.complete ? "complete" : index === firstOpen ? "current" : "upcoming",
  }))
  const next = steps.find(entry => entry.state === "current") ?? steps[steps.length - 1]
  const completed = steps.filter(entry => entry.state === "complete")
  const outstanding = steps.filter(entry => entry.state !== "complete")
  const groups = (["admin", "customer", "telloya"] as const).map(owner => ({
    owner,
    title: OWNER_TITLE[owner],
    steps: outstanding.filter(entry => entry.owner === owner),
  }))

  return {
    locationId: place.locationId,
    locationName: place.locationName,
    completedCount: completed.length,
    outstandingCount: outstanding.length,
    next,
    steps,
    completed,
    groups,
    assistance: assistance.unsupported,
    helpHref: assistance.guide.href,
    helpLabel: assistance.guide.linkLabel,
    serviceType: assistance.serviceType,
    providerLabel: assistance.guide.providerLabel,
    directTestRetained: directTestRetained(place),
    customerConfirmed: confirmed,
    otherLocations: locations.filter(location => location.locationId !== place.locationId).map(location => {
      const other = buildLocationOutstanding(item, location, item.forwardingProgress?.locations.find(entry => entry.locationId === location.locationId))
      return { locationId: location.locationId, locationName: location.locationName, outstanding: other }
    }),
  }
}

function buildLocationOutstanding(item: SetupQueueItem, place: ConnectionLocation, forwarding: ForwardingLocationProgress | undefined): boolean {
  const guide = providerConnectionAssistance(forwarding?.carrierName ?? null)
  if (guide.unsupported) return true
  if (item.connectionProgress?.forwardingEvidence === "unavailable") return true
  return place.verificationStatus !== "forwarding_confirmed"
}

export function activationGroups(requirements: readonly ActivationRequirement[]): {
  completed: ActivationRequirement[]
  outstanding: ActivationRequirement[]
  groups: { owner: GuideOwner; title: string; requirements: ActivationRequirement[] }[]
  next: ActivationRequirement | null
} {
  const completed = requirements.filter(requirement => requirement.status === "met")
  const outstanding = requirements.filter(requirement => requirement.status !== "met")
  return {
    completed,
    outstanding,
    next: outstanding[0] ?? null,
    groups: (["admin", "customer", "telloya"] as const).map(owner => ({
      owner,
      title: OWNER_TITLE[owner],
      requirements: outstanding.filter(requirement => requirementOwner(requirement.id) === owner),
    })),
  }
}

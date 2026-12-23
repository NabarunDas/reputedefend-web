import type { ActivationRequirement, ConnectionLocation, ForwardingLocationProgress, SetupQueueItem } from "./setup-queue"
import { setupJourney, type SetupStageId } from "./setup-journey"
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
  mismatch: { label: "Receptionist acceptance", stage: "demonstration" },
  acceptance: { label: "Customer acceptance", stage: "demonstration" },
  internal_test: { label: "Conversation test", stage: "testing" },
}

/** These blockers are cleared on the connection page. A completed earlier stage has no editable command. */
const CONNECTION_ACTION: Record<string, { label: string; hash: string }> = {
  business_number: { label: "Business number", hash: "#connection-record" },
  instruction: { label: "Connection instruction", hash: "#connection-record" },
  unsafe_instruction: { label: "Instruction says not to enable", hash: "#connection-record" },
  revert_plan: { label: "Preparation contract", hash: "#connection-record" },
  provider_line: { label: "Service type", hash: "#connection-record" },
  provider_admission: { label: "Provider read", hash: "#provider-read" },
  owner_binding: { label: "Number binding", hash: "#binding" },
}

const ADMIN_REQUIREMENTS = new Set([
  "payment",
  "entitlement",
  "subscription",
  "preferences",
  "configuration",
  "allocation",
  "business_number",
  "safe_instruction",
  "internal_qa",
  "dev_grant",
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
      return "connection"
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

export function blockerLink(item: SetupQueueItem, blocker: string): { label: string; href: string | null } {
  const onPage = CONNECTION_ACTION[blocker]
  if (onPage) return { label: onPage.label, href: `${stageHref(item.reference, "connection")}${onPage.hash}` }
  const known = BLOCKER_STAGE[blocker]
  if (!known) return { label: blocker, href: null }
  if (completedStage(item, known.stage)) return { label: known.label, href: null }
  return { label: known.label, href: stageHref(item.reference, known.stage) }
}

function completedStage(item: SetupQueueItem, stage: SetupStageId): boolean {
  if (!Array.isArray(item.checklist) || typeof item.nextAction !== "string") return false
  return setupJourney(item).stages.find(entry => entry.id === stage)?.state === "complete"
}

function preliminaryInstruction(text: string | null | undefined, status: string | null | undefined, blockers: readonly string[]): boolean {
  if (!text || status !== "shared") return true
  if (/do not enable/i.test(text)) return true
  return blockers.includes("revert_plan") || blockers.includes("unsafe_instruction")
}

function directTestRetained(place: ConnectionLocation | undefined): boolean {
  const status = place?.directTest?.status
  return status === "recorded" || status === "consumed"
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
  const lineReady = !!businessNumber && assistance.standing === "confirmed"
  const sharedFinal = !preliminaryInstruction(place.instructionText ?? forwarding?.instructionText, place.forwardingStatus === "shared" ? "shared" : forwarding?.status, place.releaseBlockers ?? [])
  const released = !!place.releaseId
  const confirmed = place.verificationStatus === "forwarding_confirmed" && released
  const guideAcknowledged = place.guideAcknowledged === true && !released
  const blockers = place.releaseBlockers ?? []
  const blockerText = blockers.length
    ? `Still needed: ${blockers.map(blocker => blockerLink(item, blocker).label).join(", ")}.`
    : "The answering number can be released for the customer to see. Releasing it does not prove forwarding."

  const drafts: Array<Omit<GuideStep, "state"> & { complete: boolean }> = []
  if (assistance.needsAssistance) {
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
      id: "line",
      title: "Business number, provider and service type",
      owner: "admin",
      complete: lineReady,
      detail: lineReady
        ? `${businessNumber} · ${assistance.guide.providerLabel}${assistance.serviceType ? ` · ${assistance.serviceType}` : ""}. The recorded provider is the customer's telephone provider.`
        : "Record the customer's own business number, confirm the recorded telephone provider, and choose the service type on this page.",
      href: null,
      hrefLabel: null,
    }))
    drafts.push(step({
      id: "instructions",
      title: sharedFinal ? "Forwarding instructions shared" : "Prepare forwarding instructions",
      owner: "admin",
      complete: sharedFinal,
      detail: sharedFinal
        ? "These shared instructions use the preparation contract for this service. They are not a verified connection."
        : "Send the connection instructions from this page when the provider service is verified. An uncertain service stays on assistance. Sending does not verify forwarding.",
      href: sharedFinal ? assistance.guide.href : null,
      hrefLabel: sharedFinal ? assistance.guide.linkLabel : null,
    }))
    drafts.push(step({
      id: "share",
      title: "Share the answering number",
      owner: "admin",
      complete: released,
      detail: released
        ? "The customer can see the answering number in the portal. That release is not a verified forwarded call."
        : blockerText,
      href: null,
      hrefLabel: null,
    }))
    drafts.push(step({
      id: "customer",
      title: "Customer configuration",
      owner: "customer",
      complete: confirmed,
      detail: confirmed
        ? "The customer has confirmed the configuration. That confirmation is not technical verification."
        : guideAcknowledged
          ? "The customer acknowledged the provider guide. The answering number stays hidden, and forwarding is not confirmed."
        : released
          ? "The customer needs to configure the telephone and confirm it. Telloya is not waiting to mark this complete."
          : "The customer is waiting for Telloya to share the answering number.",
      href: null,
      hrefLabel: null,
    }))
  }
  const forwardingProven = place.telephoneTest?.outcome === "passed"
  drafts.push(step({
    id: "evidence",
    title: "Forwarded-call verification",
    owner: "telloya",
    complete: forwardingProven,
    detail: forwardingProven
      ? "A correlated forwarded test was recorded. That record does not turn live answering on."
      : "A forwarded test is verified only when the provider call shows the business number as the forwarded-from number. A direct call to the answering number does not count, and nothing on this page marks forwarding as verified.",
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

function buildLocationOutstanding(_item: SetupQueueItem, place: ConnectionLocation, forwarding: ForwardingLocationProgress | undefined): boolean {
  const assistance = providerConnectionAssistance(forwarding?.carrierName ?? null)
  if (assistance.needsAssistance) return true
  if (!(place.businessNumber ?? forwarding?.customerTelephone)) return true
  if (!place.releaseId) return true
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

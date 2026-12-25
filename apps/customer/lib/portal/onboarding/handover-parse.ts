export type HandoverChecklistStep = {
  key: "payment" | "preferences" | "agent" | "number" | "test" | "activation"
  label: string
  state: "complete" | "planned"
}

export type HandoverLocation = {
  locationId: string
  locationName: string
}

export type ServicePreferenceLocation = {
  locationId: string
  locationName: string
  status: "needed" | "recorded"
  timezone: string | null
  hoursSummary: string | null
  greeting: string | null
  callbackInstructions: string | null
  spokenLanguage: string | null
  additionalLanguages: string[]
  voicePresentation: string | null
  accent: string | null
  customerConfirmedAt: string | null
  recordedBy: string | null
  note: string | null
}

export type ServicePreferences = {
  state: "needed" | "partial" | "complete"
  confirmedCount: number
  locationCount: number
  locations: ServicePreferenceLocation[]
}

export type ServiceConfigurationLocation = {
  locationId: string
  locationName: string
  status: "needed" | "review" | "recorded"
  note: string
}

export type ServiceConfiguration = {
  state: "needed" | "partial" | "review" | "recorded"
  recordedCount: number
  locationCount: number
  locations: ServiceConfigurationLocation[]
}

export type ConnectionEvidence = "none" | "guide" | "waiting" | "released" | "confirmed"

export type ManagedNumberState = "awaiting_assignment" | "assigned" | "verifying" | "ready"

export type ServiceForwardingLocation = {
  locationId: string
  locationName: string
  status: "needed" | "draft" | "review" | "shared"
  /** Structured release evidence. Absent only on fixtures built before this field. */
  connectionEvidence?: ConnectionEvidence
  /** Present only on the Managed Business Number contract. */
  managedNumberState?: ManagedNumberState
  /** Assigned Telloya number when allocated. Never a forwarding destination. */
  assignedNumberE164?: string | null
  e164: string | null
  forwardingMode: "UNANSWERED" | "BUSY" | "UNREACHABLE" | "UNANSWERED_BUSY_UNREACHABLE" | null
  forwardingLabel: string | null
  carrierKnown: boolean | null
  carrierName: string | null
  instruction: string | null
  instructionVersion: number | null
  notice: string
}

export type ServiceForwarding = {
  connectionMethod?: "existing_forwarding" | "managed_business_number"
  state: "needed" | "review" | "partial" | "shared"
  sharedCount: number
  locationCount: number
  locations: ServiceForwardingLocation[]
}

export type ServiceTestLocation = {
  locationId: string
  locationName: string
  status: "needed" | "pending" | "review" | "failed" | "passed"
  note: string
}

export type ServiceTest = {
  state: "needed" | "pending" | "review" | "failed" | "passed"
  passedCount: number
  locationCount: number
  locations: ServiceTestLocation[]
}

export type HandoverPlanTier = "Basic" | "Growth" | "Pro" | "Custom"

export type HandoverSubscription = {
  reference: string
  businessName: string
  product: "Telloya" | "Complete"
  /** Authoritative accepted plan tier when the customer handover projection includes it. */
  plan: HandoverPlanTier | null
  locations: HandoverLocation[]
  guard: {
    included: boolean
    status: "pending_setup" | "not_subscribed"
    quantity: number
    monitoringActive: false
    assignment: "pending_confirmation" | "recorded" | "not_applicable"
    locations: HandoverLocation[]
  }
  financialStatus: "awaiting_payment" | "verified" | "unverified"
  paymentScope: "initial_settlement" | null
  periodStart: string | null
  periodEnd: string | null
  operationalStatus: "not_started" | "setup_started" | "awaiting_verification" | "active" | "suspended"
  customerDisplay: string
  message: string | null
  paymentConfirmedAt: string | null
  checklist: HandoverChecklistStep[]
  servicePreferences: ServicePreferences | null
  serviceConfiguration: ServiceConfiguration | null
  serviceAllocation: ServiceConfiguration | null
  serviceForwarding?: ServiceForwarding | null
  serviceTest?: ServiceTest | null
}

const stepKeys = ["payment", "preferences", "agent", "number", "test", "activation"] as const
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const forbidden = /cus_|evt_|cs_|price_|prod_|si_/

function instant(value: unknown): string | null | undefined {
  if (value === null) return null
  if (typeof value !== "string" || Number.isNaN(new Date(value).getTime())) return undefined
  return value
}

function preferenceLocation(value: unknown): ServicePreferenceLocation | null {
  if (!value || typeof value !== "object") return null
  const row = value as Record<string, unknown>
  const hidden = ["communicationId", "messageId", "attestation", "requestId", "actorId", "voiceId", "providerVoiceId", "staffNote"]
  if (hidden.some(key => key in row)) return null
  if (typeof row.locationId !== "string" || !uuid.test(row.locationId)) return null
  if (typeof row.locationName !== "string" || row.locationName.trim().length === 0) return null
  if (row.status !== "needed" && row.status !== "recorded") return null
  if (row.status === "needed") {
    return {
      locationId: row.locationId,
      locationName: row.locationName,
      status: "needed",
      timezone: null,
      hoursSummary: null,
      greeting: null,
      callbackInstructions: null,
      spokenLanguage: null,
      additionalLanguages: [],
      voicePresentation: null,
      accent: null,
      customerConfirmedAt: null,
      recordedBy: null,
      note: null,
    }
  }
  if (typeof row.timezone !== "string" || typeof row.hoursSummary !== "string" || typeof row.greeting !== "string") return null
  if (typeof row.callbackInstructions !== "string" || typeof row.spokenLanguage !== "string") return null
  if (typeof row.voicePresentation !== "string" || typeof row.accent !== "string" || typeof row.note !== "string") return null
  if (row.recordedBy !== "Your setup team") return null
  if (typeof row.customerConfirmedAt !== "string" || Number.isNaN(new Date(row.customerConfirmedAt).getTime())) return null
  if (!Array.isArray(row.additionalLanguages) || row.additionalLanguages.some(language => typeof language !== "string")) return null
  return {
    locationId: row.locationId,
    locationName: row.locationName,
    status: "recorded",
    timezone: row.timezone,
    hoursSummary: row.hoursSummary,
    greeting: row.greeting,
    callbackInstructions: row.callbackInstructions,
    spokenLanguage: row.spokenLanguage,
    additionalLanguages: row.additionalLanguages,
    voicePresentation: row.voicePresentation,
    accent: row.accent,
    customerConfirmedAt: row.customerConfirmedAt,
    recordedBy: row.recordedBy,
    note: row.note,
  }
}

function servicePreferences(value: unknown): ServicePreferences | null | undefined {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== "object") return undefined
  const row = value as Record<string, unknown>
  if (row.state !== "needed" && row.state !== "partial" && row.state !== "complete") return undefined
  if (typeof row.confirmedCount !== "number" || typeof row.locationCount !== "number") return undefined
  if (!Array.isArray(row.locations)) return undefined
  const locations = row.locations.map(preferenceLocation)
  if (locations.some(location => location === null)) return undefined
  return {
    state: row.state,
    confirmedCount: row.confirmedCount,
    locationCount: row.locationCount,
    locations: locations as ServicePreferenceLocation[],
  }
}

function serviceConfiguration(value: unknown): ServiceConfiguration | null | undefined {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== "object") return undefined
  const row = value as Record<string, unknown>
  if (row.state !== "needed" && row.state !== "partial" && row.state !== "review" && row.state !== "recorded") return undefined
  if (typeof row.recordedCount !== "number" || typeof row.locationCount !== "number") return undefined
  if (!Array.isArray(row.locations)) return undefined
  const hidden = ["agentRef", "attestation", "fingerprint", "configurationFingerprint", "providerRevision", "voiceIdentifier", "chosenVoice", "chosenLanguage", "requestId", "actorId", "provider", "environment", "verificationBasis", "e164", "allocationRef", "bindingRef"]
  const locations: ServiceConfigurationLocation[] = []
  for (const entry of row.locations) {
    if (!entry || typeof entry !== "object") return undefined
    const location = entry as Record<string, unknown>
    if (hidden.some(key => key in location)) return undefined
    if (typeof location.locationId !== "string" || !uuid.test(location.locationId)) return undefined
    if (typeof location.locationName !== "string" || location.locationName.trim().length === 0) return undefined
    if (location.status !== "needed" && location.status !== "review" && location.status !== "recorded") return undefined
    if (typeof location.note !== "string" || location.note.trim().length === 0) return undefined
    locations.push({
      locationId: location.locationId,
      locationName: location.locationName,
      status: location.status,
      note: location.note,
    })
  }
  return {
    state: row.state,
    recordedCount: row.recordedCount,
    locationCount: row.locationCount,
    locations,
  }
}

const forwardingNotice = "Do not enable call forwarding yet. Your receptionist is still being prepared and tested. We will tell you when it is ready for the final connection."
const managedNumberNotice = "Telloya assigns and configures this business number. You do not need to set up call forwarding."
const forwardingModes = ["UNANSWERED", "BUSY", "UNREACHABLE", "UNANSWERED_BUSY_UNREACHABLE"]
const guideInstruction = /^Follow the published [A-Za-z0-9][A-Za-z0-9 .'-]{0,120} guide\. Keep the original settings and restore them yourself\. /
const embeddedNumber = /\+[1-9]\d{7,14}/
const liveClaim = /call forwarding verified|telephone line is connected|receptionist is answering calls|service activated/i
const telephone = /^\+[1-9][0-9]{7,14}$/

function connectionEvidence(value: unknown): ConnectionEvidence | null | undefined {
  if (value === undefined) return null
  if (value === "none" || value === "guide" || value === "waiting" || value === "released" || value === "confirmed") return value
  return undefined
}

function isGuideInstruction(value: string): boolean {
  return guideInstruction.test(value) && !embeddedNumber.test(value)
}

function managedNumberState(value: unknown): ManagedNumberState | null {
  if (value === "awaiting_assignment" || value === "assigned" || value === "verifying" || value === "ready") return value
  return null
}

function serviceManagedNumber(row: Record<string, unknown>): ServiceForwarding | undefined {
  const allowed = ["connectionMethod", "state", "sharedCount", "locationCount", "locations"]
  if (Object.keys(row).some(key => !allowed.includes(key))) return undefined
  if (row.connectionMethod !== "managed_business_number") return undefined
  if (row.state !== "needed") return undefined
  if (row.sharedCount !== 0) return undefined
  if (typeof row.locationCount !== "number" || !Number.isInteger(row.locationCount) || row.locationCount < 1) return undefined
  if (!Array.isArray(row.locations) || row.locations.length !== row.locationCount) return undefined
  const locations: ServiceForwardingLocation[] = []
  for (const entry of row.locations) {
    if (!entry || typeof entry !== "object") return undefined
    const location = entry as Record<string, unknown>
    const locationKeys = [
      "locationId", "locationName", "status", "managedNumberState", "assignedNumberE164",
      "connectionEvidence", "e164", "forwardingMode", "forwardingLabel", "carrierKnown",
      "carrierName", "instruction", "instructionVersion", "notice",
    ]
    if (Object.keys(location).some(key => !locationKeys.includes(key))) return undefined
    if (typeof location.locationId !== "string" || !uuid.test(location.locationId)) return undefined
    if (typeof location.locationName !== "string" || location.locationName.trim().length === 0) return undefined
    if (location.status !== "needed") return undefined
    const state = managedNumberState(location.managedNumberState)
    if (!state) return undefined
    if (location.notice !== managedNumberNotice) return undefined
    if (embeddedNumber.test(location.notice) || liveClaim.test(location.notice)) return undefined
    const evidence = connectionEvidence(location.connectionEvidence)
    if (evidence !== null && evidence !== "none") return undefined
    if (location.e164 !== null || location.forwardingMode !== null || location.forwardingLabel !== null) return undefined
    if (location.carrierKnown !== null || location.carrierName !== null || location.instruction !== null || location.instructionVersion !== null) {
      return undefined
    }
    const assigned = location.assignedNumberE164
    if (state === "awaiting_assignment") {
      if (assigned !== null) return undefined
    } else if (typeof assigned !== "string" || !telephone.test(assigned)) {
      return undefined
    }
    locations.push({
      locationId: location.locationId,
      locationName: location.locationName,
      status: "needed",
      managedNumberState: state,
      assignedNumberE164: state === "awaiting_assignment" ? null : assigned as string,
      connectionEvidence: "none",
      e164: null,
      forwardingMode: null,
      forwardingLabel: null,
      carrierKnown: null,
      carrierName: null,
      instruction: null,
      instructionVersion: null,
      notice: managedNumberNotice,
    })
  }
  return {
    connectionMethod: "managed_business_number",
    state: "needed",
    sharedCount: 0,
    locationCount: row.locationCount,
    locations,
  }
}

function serviceForwarding(value: unknown): ServiceForwarding | null | undefined {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== "object") return undefined
  const row = value as Record<string, unknown>
  if (row.connectionMethod === "managed_business_number") return serviceManagedNumber(row)
  const allowed = ["state", "sharedCount", "locationCount", "locations"]
  if (Object.keys(row).some(key => !allowed.includes(key))) return undefined
  if (row.state !== "needed" && row.state !== "review" && row.state !== "partial" && row.state !== "shared") return undefined
  if (typeof row.sharedCount !== "number" || !Number.isInteger(row.sharedCount) || row.sharedCount < 0) return undefined
  if (typeof row.locationCount !== "number" || !Number.isInteger(row.locationCount) || row.locationCount < 0) return undefined
  if (row.sharedCount > row.locationCount) return undefined
  if (!Array.isArray(row.locations) || row.locations.length !== row.locationCount) return undefined
  const locations: ServiceForwardingLocation[] = []
  for (const entry of row.locations) {
    if (!entry || typeof entry !== "object") return undefined
    const location = entry as Record<string, unknown>
    const locationKeys = ["locationId", "locationName", "status", "connectionEvidence", "e164", "forwardingMode", "forwardingLabel", "carrierKnown", "carrierName", "instruction", "instructionVersion", "notice"]
    if (Object.keys(location).some(key => !locationKeys.includes(key))) return undefined
    if (typeof location.locationId !== "string" || !uuid.test(location.locationId)) return undefined
    if (typeof location.locationName !== "string" || location.locationName.trim().length === 0) return undefined
    if (location.status !== "needed" && location.status !== "draft" && location.status !== "review" && location.status !== "shared") return undefined
    if (typeof location.notice !== "string" || location.notice.trim().length === 0 || embeddedNumber.test(location.notice) || liveClaim.test(location.notice)) return undefined
    const evidence = connectionEvidence(location.connectionEvidence)
    if (evidence === undefined) return undefined
    if (location.status !== "shared") {
      if (evidence === "guide" || evidence === "released" || evidence === "confirmed") return undefined
      if (location.e164 !== null || location.forwardingMode !== null || location.forwardingLabel !== null || location.carrierKnown !== null || location.carrierName !== null || location.instruction !== null || location.instructionVersion !== null) {
        return undefined
      }
      locations.push({
        locationId: location.locationId,
        locationName: location.locationName,
        status: location.status,
        connectionEvidence: evidence ?? "none",
        e164: null,
        forwardingMode: null,
        forwardingLabel: null,
        carrierKnown: null,
        carrierName: null,
        instruction: null,
        instructionVersion: null,
        notice: location.notice,
      })
      continue
    }
    if (!forwardingModes.includes(String(location.forwardingMode))) return undefined
    if (typeof location.forwardingLabel !== "string" || location.forwardingLabel.trim().length === 0 || embeddedNumber.test(location.forwardingLabel)) return undefined
    if (typeof location.carrierKnown !== "boolean") return undefined
    if (location.carrierKnown) {
      if (typeof location.carrierName !== "string" || location.carrierName.trim().length < 2 || embeddedNumber.test(location.carrierName)) return undefined
    } else if (location.carrierName !== null) return undefined
    if (typeof location.instructionVersion !== "number" || !Number.isInteger(location.instructionVersion) || location.instructionVersion < 1) return undefined
    if (!location.notice.includes(forwardingNotice)) return undefined
    const instruction = typeof location.instruction === "string" ? location.instruction : null
    if (instruction && liveClaim.test(instruction)) return undefined
    const guide = instruction !== null && isGuideInstruction(instruction)
    const released = evidence === "released" || evidence === "confirmed"
    if (released) {
      if (typeof location.e164 !== "string" || !telephone.test(location.e164)) return undefined
      const instructionAllowed = instruction === null
        || isGuideInstruction(instruction)
        || instruction.includes(forwardingNotice)
        || instruction.includes(location.e164)
      if (!instructionAllowed) return undefined
      if (instruction && embeddedNumber.test(instruction) && !instruction.includes(location.e164)) return undefined
      locations.push({
        locationId: location.locationId,
        locationName: location.locationName,
        status: "shared",
        connectionEvidence: evidence,
        e164: location.e164,
        forwardingMode: location.forwardingMode as ServiceForwardingLocation["forwardingMode"],
        forwardingLabel: location.forwardingLabel,
        carrierKnown: location.carrierKnown,
        carrierName: location.carrierName as string | null,
        instruction,
        instructionVersion: location.instructionVersion,
        notice: location.notice,
      })
      continue
    }
    if (evidence === "guide" && instruction !== null && !guide) return undefined
    if (evidence === null && !guide && !(instruction === null || instruction.includes(forwardingNotice))) return undefined
    if (evidence === "none") return undefined
    const kind: ConnectionEvidence = evidence === "guide" || guide ? "guide" : "waiting"
    const storedInstruction = guide ? instruction : null
    locations.push({
      locationId: location.locationId,
      locationName: location.locationName,
      status: "shared",
      connectionEvidence: kind,
      e164: null,
      forwardingMode: location.forwardingMode as ServiceForwardingLocation["forwardingMode"],
      forwardingLabel: location.forwardingLabel,
      carrierKnown: location.carrierKnown,
      carrierName: location.carrierName as string | null,
      instruction: storedInstruction,
      instructionVersion: location.instructionVersion,
      notice: location.notice,
    })
  }
  if (locations.filter(location => location.status === "shared").length !== row.sharedCount) return undefined
  return { state: row.state, sharedCount: row.sharedCount, locationCount: row.locationCount, locations }
}

const passedConversation = "Your AI receptionist has passed its conversation test. We still need to confirm the final telephone connection before your service can go live."

function serviceTest(value: unknown): ServiceTest | null | undefined {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== "object") return undefined
  const row = value as Record<string, unknown>
  const allowed = ["state", "passedCount", "locationCount", "locations"]
  if (Object.keys(row).some(key => !allowed.includes(key))) return undefined
  if (row.state !== "needed" && row.state !== "pending" && row.state !== "review" && row.state !== "failed" && row.state !== "passed") return undefined
  if (typeof row.passedCount !== "number" || !Number.isInteger(row.passedCount) || row.passedCount < 0) return undefined
  if (typeof row.locationCount !== "number" || !Number.isInteger(row.locationCount) || row.locationCount < 0) return undefined
  if (row.passedCount > row.locationCount) return undefined
  if (!Array.isArray(row.locations) || row.locations.length !== row.locationCount) return undefined
  const hidden = ["agentRef", "callId", "providerCallId", "attestation", "transcript", "recordingUrl", "recording", "qa", "environment", "e164"]
  const locations: ServiceTestLocation[] = []
  for (const entry of row.locations) {
    if (!entry || typeof entry !== "object") return undefined
    const location = entry as Record<string, unknown>
    if (Object.keys(location).some(key => !["locationId", "locationName", "status", "note"].includes(key))) return undefined
    if (hidden.some(key => key in location)) return undefined
    if (typeof location.locationId !== "string" || !uuid.test(location.locationId)) return undefined
    if (typeof location.locationName !== "string" || location.locationName.trim().length === 0) return undefined
    if (location.status !== "needed" && location.status !== "pending" && location.status !== "review" && location.status !== "failed" && location.status !== "passed") return undefined
    if (typeof location.note !== "string" || location.note.trim().length === 0) return undefined
    if (/call forwarding verified|telephone line is connected|receptionist is answering calls|service activated/i.test(location.note)) return undefined
    if (location.status === "passed" && location.note !== passedConversation) return undefined
    locations.push({
      locationId: location.locationId,
      locationName: location.locationName,
      status: location.status,
      note: location.note,
    })
  }
  if (locations.filter(location => location.status === "passed").length !== row.passedCount) return undefined
  if (row.state === "passed" && (row.locationCount < 1 || row.passedCount !== row.locationCount)) return undefined
  return { state: row.state, passedCount: row.passedCount, locationCount: row.locationCount, locations }
}

function location(value: unknown): HandoverLocation | null {
  if (!value || typeof value !== "object") return null
  const row = value as Record<string, unknown>
  if (typeof row.locationId !== "string" || !uuid.test(row.locationId)) return null
  if (typeof row.locationName !== "string" || row.locationName.trim().length === 0) return null
  return { locationId: row.locationId, locationName: row.locationName }
}

export function parseSetupHandover(value: unknown): HandoverSubscription[] | null {
  if (!value || typeof value !== "object") return null
  const text = JSON.stringify(value)
  if (text.includes("businessId") || forbidden.test(text)) return null
  const body = value as Record<string, unknown>
  if (!Array.isArray(body.subscriptions)) return null
  const subscriptions: HandoverSubscription[] = []
  for (const entry of body.subscriptions) {
    if (!entry || typeof entry !== "object") return null
    const row = entry as Record<string, unknown>
    if (typeof row.reference !== "string" || !/^VC-\d{2}-[A-HJ-NP-Z2-9]{6}$/.test(row.reference)) return null
    if (typeof row.businessName !== "string" || row.businessName.trim().length === 0) return null
    if (row.product !== "Telloya" && row.product !== "Complete") return null
    if (!Array.isArray(row.locations)) return null
    const locations = row.locations.map(location)
    if (locations.some(item => item === null)) return null
    if (!row.guard || typeof row.guard !== "object") return null
    const guard = row.guard as Record<string, unknown>
    if (typeof guard.included !== "boolean" || guard.monitoringActive !== false) return null
    if (guard.status !== "pending_setup" && guard.status !== "not_subscribed") return null
    if (typeof guard.quantity !== "number" || !Number.isInteger(guard.quantity) || guard.quantity < 0) return null
    if (guard.assignment !== "pending_confirmation" && guard.assignment !== "recorded" && guard.assignment !== "not_applicable") return null
    if (!Array.isArray(guard.locations)) return null
    const guardLocations = guard.locations.map(location)
    if (guardLocations.some(item => item === null)) return null
    if (guard.included) {
      if (guard.quantity < 1) return null
      if (guard.assignment === "pending_confirmation" && guardLocations.length !== 0) return null
      if (guard.assignment === "recorded" && guardLocations.length < 1) return null
      if (guard.assignment === "not_applicable") return null
    } else if (guard.assignment !== "not_applicable" || guard.quantity !== 0 || guardLocations.length !== 0) {
      return null
    }
    if (row.financialStatus !== "awaiting_payment" && row.financialStatus !== "verified" && row.financialStatus !== "unverified") return null
    const periodStart = instant(row.periodStart)
    const periodEnd = instant(row.periodEnd)
    if (periodStart === undefined || periodEnd === undefined) return null
    if (row.financialStatus === "verified") {
      if (row.paymentScope !== "initial_settlement" || periodStart === null || periodEnd === null) return null
      if (new Date(periodEnd).getTime() <= new Date(periodStart).getTime()) return null
    } else if (row.paymentScope !== null || periodStart !== null || periodEnd !== null) {
      return null
    }
    if (row.operationalStatus !== "not_started" && row.operationalStatus !== "setup_started" && row.operationalStatus !== "awaiting_verification" && row.operationalStatus !== "active" && row.operationalStatus !== "suspended") return null
    if (typeof row.customerDisplay !== "string") return null
    if (row.message !== null && typeof row.message !== "string") return null
    if (row.paymentConfirmedAt !== null && (typeof row.paymentConfirmedAt !== "string" || Number.isNaN(new Date(row.paymentConfirmedAt).getTime()))) return null
    if (!Array.isArray(row.checklist) || row.checklist.length !== stepKeys.length) return null
    const checklist: HandoverChecklistStep[] = []
    for (let index = 0; index < stepKeys.length; index += 1) {
      const step = row.checklist[index] as Record<string, unknown>
      if (!step || step.key !== stepKeys[index] || typeof step.label !== "string") return null
      if (step.state !== "complete" && step.state !== "planned") return null
      checklist.push({ key: stepKeys[index], label: step.label, state: step.state })
    }
    const preferences = servicePreferences(row.servicePreferences)
    if (preferences === undefined) return null
    const configuration = serviceConfiguration(row.serviceConfiguration)
    if (configuration === undefined) return null
    const allocation = serviceConfiguration(row.serviceAllocation)
    if (allocation === undefined) return null
    const forwarding = serviceForwarding(row.serviceForwarding)
    if (forwarding === undefined) return null
    const test = serviceTest(row.serviceTest)
    if (test === undefined) return null
    if ("configurationProgress" in row || "preferenceProgress" in row || "allocationProgress" in row || "forwardingProgress" in row || "testProgress" in row || "agentRef" in row) return null
    let plan: HandoverPlanTier | null = null
    if (row.plan != null) {
      if (row.plan !== "Basic" && row.plan !== "Growth" && row.plan !== "Pro" && row.plan !== "Custom") return null
      plan = row.plan
    }
    subscriptions.push({
      reference: row.reference,
      businessName: row.businessName,
      product: row.product,
      plan,
      locations: locations as HandoverLocation[],
      guard: {
        included: guard.included,
        status: guard.status,
        quantity: guard.quantity,
        monitoringActive: false,
        assignment: guard.assignment,
        locations: guardLocations as HandoverLocation[],
      },
      financialStatus: row.financialStatus,
      paymentScope: row.financialStatus === "verified" ? "initial_settlement" : null,
      periodStart: row.financialStatus === "verified" ? periodStart : null,
      periodEnd: row.financialStatus === "verified" ? periodEnd : null,
      operationalStatus: row.operationalStatus,
      customerDisplay: row.customerDisplay,
      message: row.message,
      paymentConfirmedAt: row.paymentConfirmedAt,
      checklist: forwarding?.connectionMethod === "managed_business_number"
        ? checklist.map(step => step.key === "number" ? { ...step, label: "Managed Business Number" } : step)
        : checklist,
      servicePreferences: preferences,
      serviceConfiguration: configuration,
      serviceAllocation: allocation,
      serviceForwarding: forwarding,
      serviceTest: test,
    })
  }
  return subscriptions
}

import "server-only"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { backend, tokenHash } from "../auth/backend"
import { sessionCookie } from "../auth/config"
import { requireStaff } from "../require-staff"
import { commercialSetupQueueEnabled } from "./setup-queue-flag"
import {
  SETUP_QUEUE_FILTERS,
  type AssistanceQueueStatus,
  type ConsultationQueueStatus,
  type QuestionnaireQueueStatus,
  type SetupQueueFilter,
} from "./setup-queue-shared"

export {
  SETUP_QUEUE_FILTERS,
  assistanceStatusLabel,
  consultationStatusLabel,
  filterSetupQueueItems,
  questionnaireStatusLabel,
  setupFilterLabel,
  type AssistanceQueueStatus,
  type ConsultationQueueStatus,
  type QuestionnaireQueueStatus,
  type SetupQueueFilter,
} from "./setup-queue-shared"

export type SetupChecklistStep = {
  key: "payment" | "preferences" | "agent" | "number" | "test" | "activation"
  label: string
  state: "complete" | "planned"
}

export type SetupLocation = {
  locationId: string
  locationName: string
}

export type PreferenceLocationProgress = {
  locationId: string
  locationName: string
  confirmed: boolean
  version: number
}

export type PreferenceProgress = {
  confirmedCount: number
  locationCount: number
  locations: PreferenceLocationProgress[]
}

export type ConfigurationLocationProgress = {
  locationId: string
  locationName: string
  status: "needed" | "review" | "recorded"
  configurationVersion: number
  preferenceVersion: number
  provisionVersion: number
  timezone: string | null
  hoursSummary: string | null
  greeting: string | null
  exceptionalHours: string | null
  outOfHours: string | null
  callbackInstructions: string | null
  urgentRules: string | null
  directContactRules: string | null
  specialInstructions: string | null
  spokenLanguage: string | null
  additionalLanguages: string[] | null
  voicePresentation: string | null
  accent: string | null
  pronunciationNotes: string | null
  environment: "dev" | "production" | null
  agentRef: string | null
  providerRevision: string | null
  chosenVoice: string | null
  chosenLanguage: string | null
  verificationBasis: "OPERATOR_ATTESTED" | null
  attestation: string | null
}

export type ConfigurationProgress = {
  recordedCount: number
  reviewCount: number
  locationCount: number
  locations: ConfigurationLocationProgress[]
}

export type AllocationLocationProgress = {
  locationId: string
  locationName: string
  status: "needed" | "review" | "recorded"
  allocationVersion: number
  configurationVersion: number
  preferenceVersion: number
  provisionVersion: number
  environment: "dev" | "production" | null
  agentRef: string | null
  e164: string | null
  allocationRef: string | null
  verificationBasis: "OPERATOR_ATTESTED" | null
  attestation: string | null
  recordedAt: string | null
}

export type AllocationProgress = {
  recordedCount: number
  reviewCount: number
  locationCount: number
  locations: AllocationLocationProgress[]
}

export type ForwardingLocationProgress = {
  locationId: string
  locationName: string
  status: "needed" | "draft" | "review" | "shared"
  instructionVersion: number
  allocationId: string | null
  allocationVersion: number
  configurationVersion: number
  preferenceVersion: number
  provisionVersion: number
  agentRef: string | null
  e164: string | null
  forwardingMode: "UNANSWERED" | "BUSY" | "UNREACHABLE" | "UNANSWERED_BUSY_UNREACHABLE" | null
  carrierKnown: boolean | null
  carrierName: string | null
  customerTelephone: string | null
  instructionText: string | null
  instructionRevision: string | null
  attestation: string | null
  sharedAt: string | null
}

export type ForwardingProgress = {
  sharedCount: number
  reviewCount: number
  draftCount: number
  locationCount: number
  locations: ForwardingLocationProgress[]
}

export type AgentTestLocationProgress = {
  locationId: string
  locationName: string
  status: "needed" | "pending" | "review" | "failed" | "passed" | "awaiting_qa"
  configurationVersion: number
  preferenceVersion: number
  provisionVersion: number
  allocationId: string | null
  allocationVersion: number
  e164: string | null
  agentRef: string | null
  environment: "dev" | "production" | null
  instructionId: string | null
  instructionVersion: number
  evidenceVersion: number
  latestOutcome: "PENDING_VERIFICATION" | "VERIFIED_PASSED" | "VERIFIED_FAILED" | "REQUIRES_REVIEW" | null
  providerCallId: string | null
  completedAt?: string | null
  attemptCount?: number
  allowanceExhausted?: boolean
  revisionRequired?: boolean
  verificationStatus?: "awaiting_qa" | "passed" | "recorded" | "revision" | "unconnected" | "none"
}

export type AgentTestProgress = {
  passedCount: number
  reviewCount: number
  failedCount: number
  pendingCount: number
  awaitingCount?: number
  locationCount: number
  locations: AgentTestLocationProgress[]
}

export type SnapshotFaq = { question: string; answer: string }

export type PublishedSnapshot = {
  complete: boolean
  missing: string[]
  greeting: string | null
  voice: string | null
  recordedVoice: string | null
  personality: string | null
  language: string | null
  accent: string | null
  hours: string | null
  hoursNote: string | null
  outOfHours: string | null
  callerFields: string[]
  services: string[]
  faqs: SnapshotFaq[]
  handling: string | null
  callback: string | null
  urgent: string | null
  notifications: string | null
  preferencePersonality: string | null
  preferenceFaqs: SnapshotFaq[]
  notificationHint: string | null
}

export type ReceptionistDemonstrationLocation = {
  locationId: string
  locationName: string
  configurationVersion: number
  agentRef: string | null
  internalQa: "passed" | "needed"
  demonstrationStatus: "not_arranged" | "arranged" | "completed" | "approval_requested"
  arrangedFor: string | null
  completedAt: string | null
  staffNote: string | null
  demonstrationVersion: number
  acceptanceStatus: "awaiting" | "accepted" | "changes_requested"
  acceptanceComment: string | null
  provisionVersion: number
  receptionistName?: string | null
  publishedSnapshot?: PublishedSnapshot | null
}

export type ReceptionistDemonstrationProgress = {
  acceptedCount: number
  changesCount: number
  awaitingCount: number
  locationCount: number
  readyForTelephoneVerification: boolean
  locations: ReceptionistDemonstrationLocation[]
}

export type ConnectionLocation = {
  locationId: string
  locationName: string
  configurationVersion: number
  receptionistName: string | null
  agentRef: string | null
  businessNumber: string | null
  allocatedNumber: string | null
  providerBinding: string | null
  acceptanceStatus: "accepted" | "changes_requested" | "awaiting"
  forwardingStatus: "shared" | "draft" | "not_recorded"
  forwardingMode: string | null
  instructionText: string | null
  verificationStatus: "pending" | "forwarding_confirmed" | "withdrawn" | "failed"
  guideAcknowledged?: boolean
  verificationVersion: number
  failureReason: "incorrect_routing" | "call_not_completed" | null
  routingVerified: boolean
  callProcessing: "completed" | "recorded" | "not_recorded"
  releaseId?: string | null
  releaseReady?: boolean | null
  releaseBlockers?: string[]
  telephoneTest?: {
    sessionId: string | null
    status: string
    expiresAt: string | null
    outcome: string | null
    approvedCaller: string | null
  } | null
  testSummary?: {
    summary: string
    label: "controlled_test"
    customerRead: boolean
  } | null
  directTest?: {
    sessionId: string | null
    status: string
    expiresAt: string | null
    approvedCaller: string | null
    agentVersion: number | null
    intent: "DIRECT_REACHABILITY"
  } | null
}

export type ConnectionProgress = {
  verifiedCount: number
  locationCount: number
  forwardingEvidence: "unavailable"
  dependency: string
  locations: ConnectionLocation[]
}

export type ActivationRequirement = {
  id: string
  label: string
  status: "met" | "outstanding"
  explanation: string
}

export type ActivationReadiness = {
  activationPermitted: false
  blocker: "live_activation_closed"
  requirements: ActivationRequirement[]
}

export type ReviewNoticeStatus =
  | "none"
  | "not_queued"
  | "template_approval_required"
  | "recipient_not_allowed"
  | "queued"
  | "attach_pending"
  | "sent"
  | "delivered"
  | "failed"

export type ReviewNotice = {
  status: ReviewNoticeStatus
  portalPath: string | null
  duplicatePrevented: boolean
}

export type SetupQueueItem = {
  reference: string
  customerName: string
  businessId: string
  businessName: string
  product: "Telloya" | "Complete"
  plan: string
  monthlyPriceMinor: number
  currency: "GBP"
  locations: SetupLocation[]
  guardLocationCount: number
  guard: {
    included: boolean
    status: "pending_setup" | "not_subscribed"
    quantity: number
    monitoringActive: false
    assignment: "pending_confirmation" | "recorded" | "not_applicable"
    locations: SetupLocation[]
  }
  financialStatus: "verified"
  paymentScope: "initial_settlement"
  periodStart: string
  periodEnd: string
  operationalStatus: "not_started" | "setup_started" | "awaiting_verification" | "active" | "suspended"
  customerDisplay: string
  message: string | null
  paymentConfirmedAt: string
  nextAction: string
  checklist: SetupChecklistStep[]
  subscriptionId: string | null
  subscriptionVersion: number | null
  customerId: string | null
  onboardingRequestId: string | null
  onboardingVersion: number | null
  setupStartedAt: string | null
  preferenceProgress: PreferenceProgress | null
  configurationProgress: ConfigurationProgress | null
  allocationProgress: AllocationProgress | null
  forwardingProgress: ForwardingProgress | null
  testProgress?: AgentTestProgress | null
  demonstrationProgress?: ReceptionistDemonstrationProgress | null
  nextActionId?: string | null
  connectionProgress?: ConnectionProgress | null
  activationReadiness?: ActivationReadiness | null
  reviewNotice?: ReviewNotice | null
  /** SETUP-03 enrichment. Missing on older queue shapes → null. */
  questionnaireStatus: QuestionnaireQueueStatus | null
  questionnaireUpdatedAt: string | null
  questionnaireStep: string | null
  questionnaireRecordVersion: number | null
  assistanceStatus: AssistanceQueueStatus | null
  assistanceUpdatedAt: string | null
  assistanceRecordVersion: number | null
  consultationStatus: ConsultationQueueStatus | null
  consultationArrangedAt: string | null
  consultationRecordVersion: number | null
  preferenceReviewStatus: string | null
  preferenceReviewVersion: number | null
  preferenceReviewRecordVersion: number | null
  configurationReadinessStatus: string | null
  setupFilter: SetupQueueFilter | null
  connectionMethod?: "existing_forwarding" | "managed_business_number" | "unknown"
  managedNumberProgress?: ManagedNumberProgress | null
}

export type ManagedNumberProgress = {
  destinationRecorded: boolean
  assignedRecorded: boolean
  configurationStatus: "pending" | "configured"
  testResult: "pending" | "passed" | "failed"
}

const stepKeys = ["payment", "preferences", "agent", "number", "test", "activation"] as const
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function location(value: unknown): SetupLocation | null {
  if (!value || typeof value !== "object") return null
  const row = value as Record<string, unknown>
  if (typeof row.locationId !== "string" || !uuid.test(row.locationId)) return null
  if (typeof row.locationName !== "string" || row.locationName.trim().length === 0) return null
  return { locationId: row.locationId, locationName: row.locationName }
}

function preferenceProgress(value: unknown): PreferenceProgress | null | undefined {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== "object") return undefined
  const row = value as Record<string, unknown>
  if (typeof row.confirmedCount !== "number" || !Number.isInteger(row.confirmedCount) || row.confirmedCount < 0) return undefined
  if (typeof row.locationCount !== "number" || !Number.isInteger(row.locationCount) || row.locationCount < row.confirmedCount) return undefined
  if (!Array.isArray(row.locations) || row.locations.length !== row.locationCount) return undefined
  const locations: PreferenceLocationProgress[] = []
  for (const entry of row.locations) {
    if (!entry || typeof entry !== "object") return undefined
    const location = entry as Record<string, unknown>
    if (typeof location.locationId !== "string" || !uuid.test(location.locationId)) return undefined
    if (typeof location.locationName !== "string" || location.locationName.trim().length === 0) return undefined
    if (typeof location.confirmed !== "boolean") return undefined
    if (typeof location.version !== "number" || !Number.isInteger(location.version) || location.version < 0) return undefined
    locations.push({
      locationId: location.locationId,
      locationName: location.locationName,
      confirmed: location.confirmed,
      version: location.version,
    })
  }
  if (locations.filter(location => location.confirmed).length !== row.confirmedCount) return undefined
  return { confirmedCount: row.confirmedCount, locationCount: row.locationCount, locations }
}

function optionalText(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null
  if (typeof value !== "string") return undefined
  return value
}

function optionalLanguages(value: unknown): string[] | null | undefined {
  if (value === null || value === undefined) return null
  if (!Array.isArray(value) || value.some(item => typeof item !== "string")) return undefined
  return value
}

function configurationProgress(value: unknown): ConfigurationProgress | null | undefined {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== "object") return undefined
  const row = value as Record<string, unknown>
  if (typeof row.recordedCount !== "number" || !Number.isInteger(row.recordedCount) || row.recordedCount < 0) return undefined
  if (typeof row.reviewCount !== "number" || !Number.isInteger(row.reviewCount) || row.reviewCount < 0) return undefined
  if (typeof row.locationCount !== "number" || !Number.isInteger(row.locationCount) || row.locationCount < 0) return undefined
  if (row.recordedCount + row.reviewCount > row.locationCount) return undefined
  if (!Array.isArray(row.locations) || row.locations.length !== row.locationCount) return undefined
  const locations: ConfigurationLocationProgress[] = []
  for (const entry of row.locations) {
    if (!entry || typeof entry !== "object") return undefined
    const location = entry as Record<string, unknown>
    if (typeof location.locationId !== "string" || !uuid.test(location.locationId)) return undefined
    if (typeof location.locationName !== "string" || location.locationName.trim().length === 0) return undefined
    if (location.status !== "needed" && location.status !== "review" && location.status !== "recorded") return undefined
    if (typeof location.configurationVersion !== "number" || !Number.isInteger(location.configurationVersion) || location.configurationVersion < 0) return undefined
    if (typeof location.preferenceVersion !== "number" || !Number.isInteger(location.preferenceVersion) || location.preferenceVersion < 0) return undefined
    if (typeof location.provisionVersion !== "number" || !Number.isInteger(location.provisionVersion) || location.provisionVersion < 0) return undefined
    const timezone = optionalText(location.timezone)
    const hoursSummary = optionalText(location.hoursSummary)
    const greeting = optionalText(location.greeting)
    const exceptionalHours = optionalText(location.exceptionalHours)
    const outOfHours = optionalText(location.outOfHours)
    const callbackInstructions = optionalText(location.callbackInstructions)
    const urgentRules = optionalText(location.urgentRules)
    const directContactRules = optionalText(location.directContactRules)
    const specialInstructions = optionalText(location.specialInstructions)
    const spokenLanguage = optionalText(location.spokenLanguage)
    const additionalLanguages = optionalLanguages(location.additionalLanguages)
    const accent = optionalText(location.accent)
    const pronunciationNotes = optionalText(location.pronunciationNotes)
    const agentRef = optionalText(location.agentRef)
    const providerRevision = optionalText(location.providerRevision)
    const chosenVoice = optionalText(location.chosenVoice)
    const chosenLanguage = optionalText(location.chosenLanguage)
    const attestation = optionalText(location.attestation)
    const voicePresentation = location.voicePresentation === null || location.voicePresentation === undefined
      ? null
      : location.voicePresentation === "female" || location.voicePresentation === "male" || location.voicePresentation === "no_preference"
        ? location.voicePresentation
        : undefined
    const environment = location.environment === null || location.environment === undefined
      ? null
      : location.environment === "dev" || location.environment === "production"
        ? location.environment
        : undefined
    const verificationBasis = location.verificationBasis === null || location.verificationBasis === undefined
      ? null
      : location.verificationBasis === "OPERATOR_ATTESTED"
        ? "OPERATOR_ATTESTED"
        : undefined
    if (
      timezone === undefined || hoursSummary === undefined || greeting === undefined || exceptionalHours === undefined
      || outOfHours === undefined || callbackInstructions === undefined || urgentRules === undefined
      || directContactRules === undefined || specialInstructions === undefined || spokenLanguage === undefined
      || additionalLanguages === undefined || accent === undefined || pronunciationNotes === undefined
      || agentRef === undefined || providerRevision === undefined || chosenVoice === undefined
      || chosenLanguage === undefined || attestation === undefined || voicePresentation === undefined
      || environment === undefined || verificationBasis === undefined
    ) return undefined
    if ((location.status === "recorded" || location.status === "review") && (agentRef === null || attestation === null || environment === null || verificationBasis === null)) return undefined
    locations.push({
      locationId: location.locationId,
      locationName: location.locationName,
      status: location.status,
      configurationVersion: location.configurationVersion,
      preferenceVersion: location.preferenceVersion,
      provisionVersion: location.provisionVersion,
      timezone,
      hoursSummary,
      greeting,
      exceptionalHours,
      outOfHours,
      callbackInstructions,
      urgentRules,
      directContactRules,
      specialInstructions,
      spokenLanguage,
      additionalLanguages,
      voicePresentation,
      accent,
      pronunciationNotes,
      environment,
      agentRef,
      providerRevision,
      chosenVoice,
      chosenLanguage,
      verificationBasis,
      attestation,
    })
  }
  if (locations.filter(location => location.status === "recorded").length !== row.recordedCount) return undefined
  if (locations.filter(location => location.status === "review").length !== row.reviewCount) return undefined
  return { recordedCount: row.recordedCount, reviewCount: row.reviewCount, locationCount: row.locationCount, locations }
}

function allocationProgress(value: unknown): AllocationProgress | null | undefined {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== "object") return undefined
  const row = value as Record<string, unknown>
  if (typeof row.recordedCount !== "number" || !Number.isInteger(row.recordedCount) || row.recordedCount < 0) return undefined
  if (typeof row.reviewCount !== "number" || !Number.isInteger(row.reviewCount) || row.reviewCount < 0) return undefined
  if (typeof row.locationCount !== "number" || !Number.isInteger(row.locationCount) || row.locationCount < 0) return undefined
  if (row.recordedCount + row.reviewCount > row.locationCount) return undefined
  if (!Array.isArray(row.locations) || row.locations.length !== row.locationCount) return undefined
  const locations: AllocationLocationProgress[] = []
  for (const entry of row.locations) {
    if (!entry || typeof entry !== "object") return undefined
    const location = entry as Record<string, unknown>
    if (typeof location.locationId !== "string" || !uuid.test(location.locationId)) return undefined
    if (typeof location.locationName !== "string" || location.locationName.trim().length === 0) return undefined
    if (location.status !== "needed" && location.status !== "review" && location.status !== "recorded") return undefined
    if (typeof location.allocationVersion !== "number" || !Number.isInteger(location.allocationVersion) || location.allocationVersion < 0) return undefined
    if (typeof location.configurationVersion !== "number" || !Number.isInteger(location.configurationVersion) || location.configurationVersion < 0) return undefined
    if (typeof location.preferenceVersion !== "number" || !Number.isInteger(location.preferenceVersion) || location.preferenceVersion < 0) return undefined
    if (typeof location.provisionVersion !== "number" || !Number.isInteger(location.provisionVersion) || location.provisionVersion < 0) return undefined
    const environment = location.environment === null || location.environment === undefined
      ? null
      : location.environment === "dev" || location.environment === "production"
        ? location.environment
        : undefined
    const agentRef = optionalText(location.agentRef)
    const e164 = optionalText(location.e164)
    const allocationRef = optionalText(location.allocationRef)
    const attestation = optionalText(location.attestation)
    const recordedAt = location.recordedAt === null || location.recordedAt === undefined
      ? null
      : typeof location.recordedAt === "string" && !Number.isNaN(new Date(location.recordedAt).getTime())
        ? location.recordedAt
        : undefined
    const verificationBasis = location.verificationBasis === null || location.verificationBasis === undefined
      ? null
      : location.verificationBasis === "OPERATOR_ATTESTED"
        ? "OPERATOR_ATTESTED"
        : undefined
    if (environment === undefined || agentRef === undefined || e164 === undefined || allocationRef === undefined || attestation === undefined || recordedAt === undefined || verificationBasis === undefined) return undefined
    if (e164 !== null && !/^\+[1-9][0-9]{7,14}$/.test(e164)) return undefined
    if (location.status === "recorded" && (e164 === null || allocationRef === null || agentRef === null || environment === null || verificationBasis === null || attestation === null || recordedAt === null || location.allocationVersion < 1)) return undefined
    if (location.status === "needed" && (e164 !== null || allocationRef !== null || location.allocationVersion !== 0)) return undefined
    locations.push({
      locationId: location.locationId,
      locationName: location.locationName,
      status: location.status,
      allocationVersion: location.allocationVersion,
      configurationVersion: location.configurationVersion,
      preferenceVersion: location.preferenceVersion,
      provisionVersion: location.provisionVersion,
      environment,
      agentRef,
      e164,
      allocationRef,
      verificationBasis,
      attestation,
      recordedAt,
    })
  }
  if (locations.filter(location => location.status === "recorded").length !== row.recordedCount) return undefined
  if (locations.filter(location => location.status === "review").length !== row.reviewCount) return undefined
  return { recordedCount: row.recordedCount, reviewCount: row.reviewCount, locationCount: row.locationCount, locations }
}

function forwardingProgress(value: unknown): ForwardingProgress | null | undefined {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== "object") return undefined
  const row = value as Record<string, unknown>
  if (typeof row.sharedCount !== "number" || !Number.isInteger(row.sharedCount) || row.sharedCount < 0) return undefined
  if (typeof row.reviewCount !== "number" || !Number.isInteger(row.reviewCount) || row.reviewCount < 0) return undefined
  if (typeof row.draftCount !== "number" || !Number.isInteger(row.draftCount) || row.draftCount < 0) return undefined
  if (typeof row.locationCount !== "number" || !Number.isInteger(row.locationCount) || row.locationCount < 0) return undefined
  if (row.sharedCount + row.reviewCount + row.draftCount > row.locationCount) return undefined
  if (!Array.isArray(row.locations) || row.locations.length !== row.locationCount) return undefined
  const modes = ["UNANSWERED", "BUSY", "UNREACHABLE", "UNANSWERED_BUSY_UNREACHABLE"]
  const locations: ForwardingLocationProgress[] = []
  for (const entry of row.locations) {
    if (!entry || typeof entry !== "object") return undefined
    const location = entry as Record<string, unknown>
    if (typeof location.locationId !== "string" || !uuid.test(location.locationId)) return undefined
    if (typeof location.locationName !== "string" || location.locationName.trim().length === 0) return undefined
    if (location.status !== "needed" && location.status !== "draft" && location.status !== "review" && location.status !== "shared") return undefined
    if (typeof location.instructionVersion !== "number" || !Number.isInteger(location.instructionVersion) || location.instructionVersion < 0) return undefined
    if (location.allocationId !== null && (typeof location.allocationId !== "string" || !uuid.test(location.allocationId))) return undefined
    for (const key of ["allocationVersion", "configurationVersion", "preferenceVersion", "provisionVersion"] as const) {
      if (typeof location[key] !== "number" || !Number.isInteger(location[key]) || (location[key] as number) < 0) return undefined
    }
    if (location.agentRef !== null && typeof location.agentRef !== "string") return undefined
    if (location.e164 !== null && typeof location.e164 !== "string") return undefined
    if (location.forwardingMode !== null && !modes.includes(String(location.forwardingMode))) return undefined
    if (location.carrierKnown !== null && typeof location.carrierKnown !== "boolean") return undefined
    for (const key of ["carrierName", "customerTelephone", "instructionText", "instructionRevision", "attestation"] as const) {
      if (location[key] !== null && typeof location[key] !== "string") return undefined
    }
    if (location.sharedAt !== null && (typeof location.sharedAt !== "string" || Number.isNaN(new Date(location.sharedAt).getTime()))) return undefined
    locations.push({
      locationId: location.locationId,
      locationName: location.locationName,
      status: location.status,
      instructionVersion: location.instructionVersion,
      allocationId: location.allocationId,
      allocationVersion: location.allocationVersion as number,
      configurationVersion: location.configurationVersion as number,
      preferenceVersion: location.preferenceVersion as number,
      provisionVersion: location.provisionVersion as number,
      agentRef: location.agentRef as string | null,
      e164: location.e164 as string | null,
      forwardingMode: location.forwardingMode as ForwardingLocationProgress["forwardingMode"],
      carrierKnown: location.carrierKnown as boolean | null,
      carrierName: location.carrierName as string | null,
      customerTelephone: location.customerTelephone as string | null,
      instructionText: location.instructionText as string | null,
      instructionRevision: location.instructionRevision as string | null,
      attestation: location.attestation as string | null,
      sharedAt: location.sharedAt as string | null,
    })
  }
  if (locations.filter(location => location.status === "shared").length !== row.sharedCount) return undefined
  if (locations.filter(location => location.status === "review").length !== row.reviewCount) return undefined
  if (locations.filter(location => location.status === "draft").length !== row.draftCount) return undefined
  return { sharedCount: row.sharedCount, reviewCount: row.reviewCount, draftCount: row.draftCount, locationCount: row.locationCount, locations }
}

function verificationStatus(location: Record<string, unknown>, status: AgentTestLocationProgress["status"]): AgentTestLocationProgress["verificationStatus"] {
  const recorded = location.verificationStatus
  if (recorded === "awaiting_qa" || recorded === "passed" || recorded === "recorded" || recorded === "revision" || recorded === "unconnected" || recorded === "none") return recorded
  if (status === "awaiting_qa") return "awaiting_qa"
  if (status === "passed") return "passed"
  if (status === "failed" || status === "review" || status === "pending") return "recorded"
  if (location.revisionRequired === true) return "revision"
  return "none"
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null
}

function textList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
}

function faqList(value: unknown): SnapshotFaq[] {
  if (!Array.isArray(value)) return []
  const faqs: SnapshotFaq[] = []
  for (const item of value) {
    if (!item || typeof item !== "object") continue
    const row = item as Record<string, unknown>
    if (typeof row.question !== "string" || typeof row.answer !== "string") continue
    if (!row.question.trim() || !row.answer.trim()) continue
    faqs.push({ question: row.question, answer: row.answer })
  }
  return faqs
}

function publishedSnapshot(value: unknown): PublishedSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (typeof row.complete !== "boolean") return null
  return {
    complete: row.complete,
    missing: textList(row.missing),
    greeting: textOrNull(row.greeting),
    voice: textOrNull(row.voice),
    recordedVoice: textOrNull(row.recordedVoice),
    personality: textOrNull(row.personality),
    language: textOrNull(row.language),
    accent: textOrNull(row.accent),
    hours: textOrNull(row.hours),
    hoursNote: textOrNull(row.hoursNote),
    outOfHours: textOrNull(row.outOfHours),
    callerFields: textList(row.callerFields),
    services: textList(row.services),
    faqs: faqList(row.faqs),
    handling: textOrNull(row.handling),
    callback: textOrNull(row.callback),
    urgent: textOrNull(row.urgent),
    notifications: textOrNull(row.notifications),
    preferencePersonality: textOrNull(row.preferencePersonality),
    preferenceFaqs: faqList(row.preferenceFaqs),
    notificationHint: textOrNull(row.notificationHint),
  }
}

const releaseBlockerCodes = ["payment", "provision", "allocation", "instruction", "mismatch", "acceptance", "internal_test", "business_number", "unsafe_instruction", "revert_plan", "provider_line", "owner_binding", "provider_admission"]

function releaseBlockers(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === "string" && releaseBlockerCodes.includes(item))
}

function demonstrationProgress(value: unknown): ReceptionistDemonstrationProgress | null | undefined {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== "object") return undefined
  const row = value as Record<string, unknown>
  const counts = { acceptedCount: 0, changesCount: 0, awaitingCount: 0, locationCount: 0 }
  for (const key of ["acceptedCount", "changesCount", "awaitingCount", "locationCount"] as const) {
    const count = row[key]
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return undefined
    counts[key] = count
  }
  if (typeof row.readyForTelephoneVerification !== "boolean") return undefined
  if (!Array.isArray(row.locations) || row.locations.length !== counts.locationCount) return undefined
  const locations: ReceptionistDemonstrationLocation[] = []
  for (const entry of row.locations) {
    if (!entry || typeof entry !== "object") return undefined
    const location = entry as Record<string, unknown>
    if (typeof location.locationId !== "string" || typeof location.locationName !== "string") return undefined
    if (typeof location.configurationVersion !== "number" || typeof location.demonstrationVersion !== "number" || typeof location.provisionVersion !== "number") return undefined
    if (location.internalQa !== "passed" && location.internalQa !== "needed") return undefined
    if (location.demonstrationStatus !== "not_arranged" && location.demonstrationStatus !== "arranged" && location.demonstrationStatus !== "completed" && location.demonstrationStatus !== "approval_requested") return undefined
    if (location.acceptanceStatus !== "awaiting" && location.acceptanceStatus !== "accepted" && location.acceptanceStatus !== "changes_requested") return undefined
    if (location.receptionistName !== undefined && location.receptionistName !== null && typeof location.receptionistName !== "string") return undefined
    locations.push({
      locationId: location.locationId,
      locationName: location.locationName,
      configurationVersion: location.configurationVersion,
      agentRef: typeof location.agentRef === "string" ? location.agentRef : null,
      internalQa: location.internalQa,
      demonstrationStatus: location.demonstrationStatus,
      arrangedFor: typeof location.arrangedFor === "string" ? location.arrangedFor : null,
      completedAt: typeof location.completedAt === "string" ? location.completedAt : null,
      staffNote: typeof location.staffNote === "string" ? location.staffNote : null,
      demonstrationVersion: location.demonstrationVersion,
      acceptanceStatus: location.acceptanceStatus,
      acceptanceComment: typeof location.acceptanceComment === "string" ? location.acceptanceComment : null,
      provisionVersion: location.provisionVersion,
      receptionistName: typeof location.receptionistName === "string" && location.receptionistName.trim() ? location.receptionistName.trim() : null,
      publishedSnapshot: publishedSnapshot(location.publishedSnapshot),
    })
  }
  return { ...counts, readyForTelephoneVerification: row.readyForTelephoneVerification, locations }
}

const reviewNoticeStatuses = ["none", "not_queued", "template_approval_required", "recipient_not_allowed", "queued", "attach_pending", "sent", "delivered", "failed"] as const

function reviewNotice(value: unknown): ReviewNotice | null | undefined {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== "object") return undefined
  const row = value as Record<string, unknown>
  if (!reviewNoticeStatuses.includes(row.status as ReviewNoticeStatus)) return undefined
  if (row.portalPath !== null && typeof row.portalPath !== "string") return undefined
  if (typeof row.duplicatePrevented !== "boolean") return undefined
  return {
    status: row.status as ReviewNoticeStatus,
    portalPath: typeof row.portalPath === "string" ? row.portalPath : null,
    duplicatePrevented: row.duplicatePrevented,
  }
}

function testSummary(value: unknown): ConnectionLocation["testSummary"] {
  if (value == null) return null
  if (typeof value !== "object") return null
  const row = value as Record<string, unknown>
  if (typeof row.summary !== "string" || row.summary.length === 0 || row.label !== "controlled_test" || typeof row.customerRead !== "boolean") return null
  return { summary: row.summary, label: "controlled_test", customerRead: row.customerRead }
}

function directTest(value: unknown): ConnectionLocation["directTest"] {
  if (value == null) return null
  if (typeof value !== "object") return null
  const row = value as Record<string, unknown>
  if (row.intent !== "DIRECT_REACHABILITY" || typeof row.status !== "string") return null
  return {
    sessionId: typeof row.id === "string" && uuid.test(row.id) ? row.id : null,
    status: row.status,
    expiresAt: typeof row.expiresAt === "string" ? row.expiresAt : null,
    approvedCaller: typeof row.approvedCaller === "string" ? row.approvedCaller : null,
    agentVersion: typeof row.agentVersion === "number" ? row.agentVersion : null,
    intent: "DIRECT_REACHABILITY",
  }
}

function telephoneTest(value: unknown): ConnectionLocation["telephoneTest"] {
  if (value == null) return null
  if (typeof value !== "object") return null
  const row = value as Record<string, unknown>
  if (typeof row.status !== "string") return null
  const sessionId = typeof row.id === "string" && uuid.test(row.id) ? row.id : null
  return {
    sessionId,
    status: row.status,
    expiresAt: typeof row.expiresAt === "string" ? row.expiresAt : null,
    outcome: typeof row.outcome === "string" ? row.outcome : null,
    approvedCaller: typeof row.approvedCaller === "string" ? row.approvedCaller : null,
  }
}

function connectionProgress(value: unknown): ConnectionProgress | null | undefined {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== "object") return undefined
  const row = value as Record<string, unknown>
  if (typeof row.verifiedCount !== "number" || typeof row.locationCount !== "number" || !Array.isArray(row.locations)) return undefined
  if (row.locations.length !== row.locationCount || row.forwardingEvidence !== "unavailable" || typeof row.dependency !== "string") return undefined
  const locations: ConnectionLocation[] = []
  for (const entry of row.locations) {
    if (!entry || typeof entry !== "object") return undefined
    const location = entry as Record<string, unknown>
    if (typeof location.locationId !== "string" || typeof location.locationName !== "string") return undefined
    if (typeof location.configurationVersion !== "number" || typeof location.verificationVersion !== "number") return undefined
    if (location.acceptanceStatus !== "accepted" && location.acceptanceStatus !== "changes_requested" && location.acceptanceStatus !== "awaiting") return undefined
    if (location.forwardingStatus !== "shared" && location.forwardingStatus !== "draft" && location.forwardingStatus !== "not_recorded") return undefined
    if (location.verificationStatus !== "pending" && location.verificationStatus !== "forwarding_confirmed" && location.verificationStatus !== "withdrawn" && location.verificationStatus !== "failed") return undefined
    if (typeof location.routingVerified !== "boolean") return undefined
    if (location.callProcessing !== "completed" && location.callProcessing !== "recorded" && location.callProcessing !== "not_recorded") return undefined
    if (location.failureReason !== null && location.failureReason !== "incorrect_routing" && location.failureReason !== "call_not_completed") return undefined
    locations.push({
      locationId: location.locationId,
      locationName: location.locationName,
      configurationVersion: location.configurationVersion,
      receptionistName: typeof location.receptionistName === "string" ? location.receptionistName : null,
      agentRef: typeof location.agentRef === "string" ? location.agentRef : null,
      businessNumber: typeof location.businessNumber === "string" ? location.businessNumber : null,
      allocatedNumber: typeof location.allocatedNumber === "string" ? location.allocatedNumber : null,
      providerBinding: typeof location.providerBinding === "string" ? location.providerBinding : null,
      acceptanceStatus: location.acceptanceStatus,
      forwardingStatus: location.forwardingStatus,
      forwardingMode: typeof location.forwardingMode === "string" ? location.forwardingMode : null,
      instructionText: typeof location.instructionText === "string" ? location.instructionText : null,
      verificationStatus: location.verificationStatus,
      guideAcknowledged: location.guideAcknowledged === true,
      verificationVersion: location.verificationVersion,
      failureReason: location.failureReason === "incorrect_routing" || location.failureReason === "call_not_completed" ? location.failureReason : null,
      routingVerified: location.routingVerified,
      callProcessing: location.callProcessing,
      releaseId: typeof location.releaseId === "string" && uuid.test(location.releaseId) ? location.releaseId : null,
      releaseReady: typeof location.releaseReady === "boolean" ? location.releaseReady : null,
      releaseBlockers: releaseBlockers(location.releaseBlockers),
      telephoneTest: telephoneTest(location.telephoneTest),
      testSummary: testSummary(location.testSummary),
      directTest: directTest(location.directTest),
    })
  }
  return {
    verifiedCount: row.verifiedCount,
    locationCount: row.locationCount,
    forwardingEvidence: "unavailable",
    dependency: row.dependency,
    locations,
  }
}

function activationReadiness(value: unknown): ActivationReadiness | null | undefined {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== "object") return undefined
  const row = value as Record<string, unknown>
  if (row.activationPermitted !== false || row.blocker !== "live_activation_closed" || !Array.isArray(row.requirements)) return undefined
  const requirements: ActivationRequirement[] = []
  for (const entry of row.requirements) {
    if (!entry || typeof entry !== "object") return undefined
    const requirement = entry as Record<string, unknown>
    if (typeof requirement.id !== "string" || typeof requirement.label !== "string" || typeof requirement.explanation !== "string") return undefined
    if (requirement.status !== "met" && requirement.status !== "outstanding") return undefined
    requirements.push({
      id: requirement.id,
      label: requirement.label,
      status: requirement.status,
      explanation: requirement.explanation,
    })
  }
  if (!requirements.some(requirement => requirement.id === "operational_admission")) {
    requirements.push({
      id: "operational_admission",
      label: "Operational call admission",
      status: "outstanding",
      explanation: "Customer admission needs an environment release and a release for this subscription and location. An environment-wide release does not admit every customer. Suspension stops a new call. A forwarded test is not an operational admission. Live activation stays closed.",
    })
  }
  return { activationPermitted: false, blocker: "live_activation_closed", requirements }
}

function testProgress(value: unknown): AgentTestProgress | null | undefined {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== "object") return undefined
  const row = value as Record<string, unknown>
  const counts = { passedCount: 0, reviewCount: 0, failedCount: 0, pendingCount: 0, locationCount: 0 }
  for (const key of ["passedCount", "reviewCount", "failedCount", "pendingCount", "locationCount"] as const) {
    const count = row[key]
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return undefined
    counts[key] = count
  }
  const awaitingCount = row.awaitingCount === undefined ? 0 : row.awaitingCount
  if (typeof awaitingCount !== "number" || !Number.isInteger(awaitingCount) || awaitingCount < 0) return undefined
  if (counts.passedCount + counts.reviewCount + counts.failedCount + counts.pendingCount + awaitingCount > counts.locationCount) return undefined
  if (!Array.isArray(row.locations) || row.locations.length !== counts.locationCount) return undefined
  const outcomes = ["PENDING_VERIFICATION", "VERIFIED_PASSED", "VERIFIED_FAILED", "REQUIRES_REVIEW"]
  const locations: AgentTestLocationProgress[] = []
  for (const entry of row.locations) {
    if (!entry || typeof entry !== "object") return undefined
    const location = entry as Record<string, unknown>
    if (typeof location.locationId !== "string" || !uuid.test(location.locationId)) return undefined
    if (typeof location.locationName !== "string" || location.locationName.trim().length === 0) return undefined
    if (location.status !== "needed" && location.status !== "pending" && location.status !== "review" && location.status !== "failed" && location.status !== "passed" && location.status !== "awaiting_qa") return undefined
    for (const key of ["configurationVersion", "preferenceVersion", "provisionVersion", "allocationVersion", "instructionVersion", "evidenceVersion"] as const) {
      if (typeof location[key] !== "number" || !Number.isInteger(location[key]) || (location[key] as number) < 0) return undefined
    }
    if (location.allocationId !== null && (typeof location.allocationId !== "string" || !uuid.test(location.allocationId))) return undefined
    if (location.instructionId !== null && (typeof location.instructionId !== "string" || !uuid.test(location.instructionId))) return undefined
    if (location.e164 !== null && typeof location.e164 !== "string") return undefined
    if (location.agentRef !== null && typeof location.agentRef !== "string") return undefined
    if (location.environment !== null && location.environment !== "dev" && location.environment !== "production") return undefined
    if (location.latestOutcome !== null && !outcomes.includes(String(location.latestOutcome))) return undefined
    if (location.providerCallId !== null && typeof location.providerCallId !== "string") return undefined
    if (location.completedAt !== undefined && location.completedAt !== null && typeof location.completedAt !== "string") return undefined
    if (location.attemptCount !== undefined && (typeof location.attemptCount !== "number" || !Number.isInteger(location.attemptCount) || location.attemptCount < 0)) return undefined
    if (location.allowanceExhausted !== undefined && typeof location.allowanceExhausted !== "boolean") return undefined
    if (location.revisionRequired !== undefined && typeof location.revisionRequired !== "boolean") return undefined
    locations.push({
      locationId: location.locationId,
      locationName: location.locationName,
      status: location.status,
      configurationVersion: location.configurationVersion as number,
      preferenceVersion: location.preferenceVersion as number,
      provisionVersion: location.provisionVersion as number,
      allocationId: location.allocationId as string | null,
      allocationVersion: location.allocationVersion as number,
      e164: location.e164 as string | null,
      agentRef: location.agentRef as string | null,
      environment: location.environment as AgentTestLocationProgress["environment"],
      instructionId: location.instructionId as string | null,
      instructionVersion: location.instructionVersion as number,
      evidenceVersion: location.evidenceVersion as number,
      latestOutcome: location.latestOutcome as AgentTestLocationProgress["latestOutcome"],
      providerCallId: location.providerCallId as string | null,
      completedAt: typeof location.completedAt === "string" ? location.completedAt : null,
      attemptCount: typeof location.attemptCount === "number" ? location.attemptCount : 0,
      allowanceExhausted: location.allowanceExhausted === true,
      revisionRequired: location.revisionRequired === true,
      verificationStatus: verificationStatus(location, location.status),
    })
  }
  if (locations.filter(location => location.status === "passed").length !== counts.passedCount) return undefined
  if (locations.filter(location => location.status === "review").length !== counts.reviewCount) return undefined
  if (locations.filter(location => location.status === "failed").length !== counts.failedCount) return undefined
  if (locations.filter(location => location.status === "pending").length !== counts.pendingCount) return undefined
  if (locations.filter(location => location.status === "awaiting_qa").length !== awaitingCount) return undefined
  return {
    passedCount: counts.passedCount,
    reviewCount: counts.reviewCount,
    failedCount: counts.failedCount,
    pendingCount: counts.pendingCount,
    awaitingCount,
    locationCount: counts.locationCount,
    locations,
  }
}

function checklist(value: unknown): SetupChecklistStep[] | null {
  if (!Array.isArray(value) || value.length !== stepKeys.length) return null
  const steps: SetupChecklistStep[] = []
  for (let index = 0; index < stepKeys.length; index += 1) {
    const row = value[index]
    if (!row || typeof row !== "object") return null
    const step = row as Record<string, unknown>
    if (step.key !== stepKeys[index]) return null
    if (typeof step.label !== "string" || step.label.trim().length === 0) return null
    if (step.state !== "complete" && step.state !== "planned") return null
    steps.push({ key: stepKeys[index], label: step.label, state: step.state })
  }
  return steps
}

function optionalIso(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value !== "string" || Number.isNaN(new Date(value).getTime())) return undefined
  return value
}

function optionalNonNegativeInt(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) return undefined
  return value
}

function managedNumberProgress(value: unknown): ManagedNumberProgress | null | undefined {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const row = value as Record<string, unknown>
  if (typeof row.destinationRecorded !== "boolean" || typeof row.assignedRecorded !== "boolean") return undefined
  if (row.configurationStatus !== "pending" && row.configurationStatus !== "configured") return undefined
  if (row.testResult !== "pending" && row.testResult !== "passed" && row.testResult !== "failed") return undefined
  return {
    destinationRecorded: row.destinationRecorded,
    assignedRecorded: row.assignedRecorded,
    configurationStatus: row.configurationStatus,
    testResult: row.testResult,
  }
}

function optionalQuestionnaireStatus(value: unknown): QuestionnaireQueueStatus | null | undefined {
  if (value === undefined || value === null) return null
  if (value === "none" || value === "draft" || value === "submitted") return value
  return undefined
}

function optionalAssistanceStatus(value: unknown): AssistanceQueueStatus | null | undefined {
  if (value === undefined || value === null) return null
  if (value === "none" || value === "open" || value === "resolved" || value === "cancelled") return value
  return undefined
}

function optionalConsultationStatus(value: unknown): ConsultationQueueStatus | null | undefined {
  if (value === undefined || value === null) return null
  if (
    value === "none"
    || value === "to_arrange"
    || value === "requested"
    || value === "arranged"
    || value === "completed"
    || value === "cancelled"
    || value === "reschedule_required"
  ) return value
  return undefined
}

function optionalSetupFilter(value: unknown): SetupQueueFilter | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value !== "string") return undefined
  if ((SETUP_QUEUE_FILTERS as readonly string[]).includes(value)) return value as SetupQueueFilter
  return undefined
}

function optionalStepText(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null
  if (typeof value !== "string") return undefined
  return value
}

export function parseSetupQueue(value: unknown): SetupQueueItem[] | null {
  if (!value || typeof value !== "object") return null
  const body = value as Record<string, unknown>
  if (!Array.isArray(body.items)) return null
  const items: SetupQueueItem[] = []
  for (const entry of body.items) {
    if (!entry || typeof entry !== "object") return null
    const row = entry as Record<string, unknown>
    if (typeof row.reference !== "string" || !/^VC-\d{2}-[A-HJ-NP-Z2-9]{6}$/.test(row.reference)) return null
    if (typeof row.customerName !== "string" || row.customerName.trim().length === 0) return null
    if (typeof row.businessId !== "string" || !uuid.test(row.businessId)) return null
    if (typeof row.businessName !== "string" || row.businessName.trim().length === 0) return null
    if (row.product !== "Telloya" && row.product !== "Complete") return null
    if (typeof row.plan !== "string" || row.plan.trim().length === 0) return null
    if (typeof row.monthlyPriceMinor !== "number" || !Number.isInteger(row.monthlyPriceMinor) || row.monthlyPriceMinor <= 0) return null
    if (row.currency !== "GBP") return null
    if (!Array.isArray(row.locations)) return null
    const locations = row.locations.map(location)
    if (locations.some(item => item === null)) return null
    if (typeof row.guardLocationCount !== "number" || !Number.isInteger(row.guardLocationCount) || row.guardLocationCount < 0) return null
    if (!row.guard || typeof row.guard !== "object") return null
    const guard = row.guard as Record<string, unknown>
    if (typeof guard.included !== "boolean" || guard.monitoringActive !== false) return null
    if (guard.status !== "pending_setup" && guard.status !== "not_subscribed") return null
    if (guard.included !== (guard.status === "pending_setup")) return null
    if (typeof guard.quantity !== "number" || guard.quantity !== row.guardLocationCount) return null
    if (guard.assignment !== "pending_confirmation" && guard.assignment !== "recorded" && guard.assignment !== "not_applicable") return null
    if (!Array.isArray(guard.locations)) return null
    const guardLocations = guard.locations.map(location)
    if (guardLocations.some(item => item === null)) return null
    if (guard.included) {
      if (guard.assignment === "pending_confirmation" && guardLocations.length !== 0) return null
      if (guard.assignment === "recorded" && guardLocations.length < 1) return null
      if (guard.assignment === "not_applicable") return null
    } else if (guard.assignment !== "not_applicable" || guardLocations.length !== 0) {
      return null
    }
    if (row.financialStatus !== "verified" || row.paymentScope !== "initial_settlement") return null
    const periodStart = row.periodStart
    const periodEnd = row.periodEnd
    if (typeof periodStart !== "string" || Number.isNaN(new Date(periodStart).getTime())) return null
    if (typeof periodEnd !== "string" || Number.isNaN(new Date(periodEnd).getTime())) return null
    if (new Date(periodEnd).getTime() <= new Date(periodStart).getTime()) return null
    if (
      row.operationalStatus !== "not_started"
      && row.operationalStatus !== "setup_started"
      && row.operationalStatus !== "awaiting_verification"
      && row.operationalStatus !== "active"
      && row.operationalStatus !== "suspended"
    ) return null
    if (typeof row.customerDisplay !== "string" || row.customerDisplay.trim().length === 0) return null
    if (row.message !== null && typeof row.message !== "string") return null
    if (typeof row.paymentConfirmedAt !== "string" || Number.isNaN(new Date(row.paymentConfirmedAt).getTime())) return null
    if (typeof row.nextAction !== "string" || row.nextAction.trim().length === 0) return null
    const steps = checklist(row.checklist)
    if (!steps) return null
    const subscriptionId = row.subscriptionId === undefined || row.subscriptionId === null
      ? null
      : typeof row.subscriptionId === "string" && uuid.test(row.subscriptionId) ? row.subscriptionId : undefined
    const customerId = row.customerId === undefined || row.customerId === null
      ? null
      : typeof row.customerId === "string" && uuid.test(row.customerId) ? row.customerId : undefined
    const onboardingRequestId = row.onboardingRequestId === undefined || row.onboardingRequestId === null
      ? null
      : typeof row.onboardingRequestId === "string" && uuid.test(row.onboardingRequestId) ? row.onboardingRequestId : undefined
    const subscriptionVersion = row.subscriptionVersion === undefined || row.subscriptionVersion === null
      ? null
      : typeof row.subscriptionVersion === "number" && Number.isInteger(row.subscriptionVersion) && row.subscriptionVersion >= 1
        ? row.subscriptionVersion
        : undefined
    const onboardingVersion = row.onboardingVersion === undefined || row.onboardingVersion === null
      ? null
      : typeof row.onboardingVersion === "number" && Number.isInteger(row.onboardingVersion) && row.onboardingVersion >= 1
        ? row.onboardingVersion
        : undefined
    const setupStartedAt = row.setupStartedAt === undefined || row.setupStartedAt === null
      ? null
      : typeof row.setupStartedAt === "string" && !Number.isNaN(new Date(row.setupStartedAt).getTime())
        ? row.setupStartedAt
        : undefined
    const preferences = preferenceProgress(row.preferenceProgress)
    if (preferences === undefined) return null
    const configuration = configurationProgress(row.configurationProgress)
    if (configuration === undefined) return null
    const allocation = allocationProgress(row.allocationProgress)
    if (allocation === undefined) return null
    const forwarding = forwardingProgress(row.forwardingProgress)
    if (forwarding === undefined) return null
    const tests = testProgress(row.testProgress)
    if (tests === undefined) return null
    const demonstration = demonstrationProgress(row.demonstrationProgress)
    if (demonstration === undefined) return null
    const connection = connectionProgress(row.connectionProgress)
    if (connection === undefined) return null
    const readiness = activationReadiness(row.activationReadiness)
    if (readiness === undefined) return null
    const notice = reviewNotice(row.reviewNotice)
    if (notice === undefined) return null
    const nextActionId = row.nextActionId === undefined || row.nextActionId === null
      ? null
      : typeof row.nextActionId === "string" && row.nextActionId.trim().length > 0
        ? row.nextActionId
        : undefined
    if (nextActionId === undefined) return null
    const connectionMethod = row.connectionMethod === "managed_business_number"
      || row.connectionMethod === "existing_forwarding"
      || row.connectionMethod === "unknown"
      ? row.connectionMethod
      : undefined
    const presentedChecklist = connectionMethod === "managed_business_number"
      ? steps.map(step => step.key === "number" ? { ...step, label: "Managed Business Number" } : step)
      : steps
    if (subscriptionId === undefined || customerId === undefined || onboardingRequestId === undefined || subscriptionVersion === undefined || onboardingVersion === undefined || setupStartedAt === undefined) return null
    const questionnaireStatus = optionalQuestionnaireStatus(row.questionnaireStatus)
    if (questionnaireStatus === undefined) return null
    const questionnaireUpdatedAt = optionalIso(row.questionnaireUpdatedAt)
    if (questionnaireUpdatedAt === undefined) return null
    const questionnaireStep = optionalStepText(row.questionnaireStep)
    if (questionnaireStep === undefined) return null
    const questionnaireRecordVersion = optionalNonNegativeInt(row.questionnaireRecordVersion)
    if (questionnaireRecordVersion === undefined) return null
    const assistanceStatus = optionalAssistanceStatus(row.assistanceStatus)
    if (assistanceStatus === undefined) return null
    const assistanceUpdatedAt = optionalIso(row.assistanceUpdatedAt)
    if (assistanceUpdatedAt === undefined) return null
    const assistanceRecordVersion = optionalNonNegativeInt(row.assistanceRecordVersion)
    if (assistanceRecordVersion === undefined) return null
    const consultationStatus = optionalConsultationStatus(row.consultationStatus)
    if (consultationStatus === undefined) return null
    const consultationArrangedAt = optionalIso(row.consultationArrangedAt)
    if (consultationArrangedAt === undefined) return null
    const consultationRecordVersion = optionalNonNegativeInt(row.consultationRecordVersion)
    if (consultationRecordVersion === undefined) return null
    const preferenceReviewStatus = optionalStepText(row.preferenceReviewStatus)
    if (preferenceReviewStatus === undefined) return null
    const preferenceReviewVersion = optionalNonNegativeInt(row.preferenceReviewVersion)
    if (preferenceReviewVersion === undefined) return null
    const preferenceReviewRecordVersion = optionalNonNegativeInt(row.preferenceReviewRecordVersion)
    if (preferenceReviewRecordVersion === undefined) return null
    const configurationReadinessStatus = optionalStepText(row.configurationReadinessStatus)
    if (configurationReadinessStatus === undefined) return null
    const managedNumber = managedNumberProgress(row.managedNumberProgress)
    if (managedNumber === undefined) return null
    const setupFilter = optionalSetupFilter(row.setupFilter)
    if (setupFilter === undefined) return null
    if (JSON.stringify(row).includes("cus_") || JSON.stringify(row).includes("evt_")) return null
    items.push({
      reference: row.reference,
      customerName: row.customerName,
      businessId: row.businessId,
      businessName: row.businessName,
      product: row.product,
      plan: row.plan,
      monthlyPriceMinor: row.monthlyPriceMinor,
      currency: "GBP",
      locations: locations as SetupLocation[],
      guardLocationCount: row.guardLocationCount,
      guard: {
        included: guard.included,
        status: guard.status,
        quantity: guard.quantity,
        monitoringActive: false,
        assignment: guard.assignment,
        locations: guardLocations as SetupLocation[],
      },
      financialStatus: "verified",
      paymentScope: "initial_settlement",
      periodStart,
      periodEnd,
      operationalStatus: row.operationalStatus,
      customerDisplay: row.customerDisplay,
      message: row.message,
      paymentConfirmedAt: row.paymentConfirmedAt,
      nextAction: row.nextAction,
      checklist: presentedChecklist,
      subscriptionId,
      subscriptionVersion,
      customerId,
      onboardingRequestId,
      onboardingVersion,
      setupStartedAt,
      preferenceProgress: preferences,
      configurationProgress: configuration,
      allocationProgress: allocation,
      forwardingProgress: forwarding,
      testProgress: tests,
      demonstrationProgress: demonstration,
      nextActionId,
      connectionProgress: connection,
      activationReadiness: readiness,
      reviewNotice: notice,
      questionnaireStatus,
      questionnaireUpdatedAt,
      questionnaireStep,
      questionnaireRecordVersion,
      assistanceStatus,
      assistanceUpdatedAt,
      assistanceRecordVersion,
      consultationStatus,
      consultationArrangedAt,
      consultationRecordVersion,
      preferenceReviewStatus,
      preferenceReviewVersion,
      preferenceReviewRecordVersion,
      configurationReadinessStatus,
      setupFilter,
      connectionMethod,
      managedNumberProgress: managedNumber,
    })
  }
  return items
}

export async function loadSetupQueue(): Promise<SetupQueueItem[] | null> {
  if (!commercialSetupQueueEnabled()) return null
  await requireStaff()
  const token = (await cookies()).get(sessionCookie)?.value
  if (!token) redirect("/login")
  const result = await backend().rpc<unknown>("admin_commercial_setup_queue_v1", { p_token: tokenHash(token) })
  if (result === null) redirect("/login")
  return parseSetupQueue(result)
}

export async function loadSetupItem(reference: string): Promise<SetupQueueItem | null | undefined> {
  if (!commercialSetupQueueEnabled()) return null
  await requireStaff()
  const token = (await cookies()).get(sessionCookie)?.value
  if (!token) redirect("/login")
  const result = await backend().rpc<unknown>("admin_commercial_setup_item_v1", {
    p_token: tokenHash(token),
    p_reference: reference,
  })
  if (result === null) redirect("/login")
  const items = parseSetupQueue(result)
  if (items === null) return undefined
  return items.find(item => item.reference.toLowerCase() === reference.toLowerCase()) ?? null
}

import { isUuid } from "../records/model"
import {
  emptyQuestionnaireAnswers,
  isQuestionnaireStep,
  parseQuestionnaireAnswers,
  parseQuestionnaireLocationOverrides,
  parseQuestionnaireUncertainty,
  type QuestionnaireAnswers,
  type QuestionnaireDraftView,
  type QuestionnaireLocationOverride,
  type QuestionnaireStep,
  type QuestionnaireUncertainty,
} from "./setup-questionnaire-types"

export { emptyQuestionnaireAnswers }

export type AdminSetupQuestionnaireEvent = {
  operation: string
  fromVersion: number | null
  toVersion: number | null
  beforeStatus: string | null
  afterStatus: string | null
  currentStep: string | null
  createdAt: string
  actorKind: "staff" | "customer"
}

export type AdminSetupQuestionnaireView = {
  subscriptionId: string
  reference: string
  customerId: string
  businessId: string
  onboardingRequestId: string | null
  selectedLocations: { locationId: string; locationName: string }[]
  draft: (QuestionnaireDraftView & { actorKind?: string | null }) | null
  events: AdminSetupQuestionnaireEvent[]
}

export type AdminSetupQuestionnaireSavePayload = {
  subscriptionId: string
  expectedVersion: number
  currentStep: QuestionnaireStep
  answers: QuestionnaireAnswers
  uncertainty: QuestionnaireUncertainty
  locationOverrides: QuestionnaireLocationOverride[]
}

function draftView(value: unknown): AdminSetupQuestionnaireView["draft"] | undefined {
  if (value === null) return null
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const row = value as Record<string, unknown>
  if (row.status !== "draft" && row.status !== "submitted") return undefined
  if (typeof row.schemaVersion !== "number" || row.schemaVersion !== 1) return undefined
  if (typeof row.recordVersion !== "number" || !Number.isInteger(row.recordVersion) || row.recordVersion < 1) return undefined
  if (!isQuestionnaireStep(row.currentStep)) return undefined
  const answers = parseQuestionnaireAnswers(row.answers)
  const uncertainty = parseQuestionnaireUncertainty(row.uncertainty)
  if (!answers || !uncertainty) return undefined
  const locationOverrides = parseQuestionnaireLocationOverrides(row.locationOverrides)
  if (!locationOverrides) return undefined
  if (row.submittedAt != null && (typeof row.submittedAt !== "string" || Number.isNaN(new Date(row.submittedAt).getTime()))) {
    return undefined
  }
  if (typeof row.updatedAt !== "string" || Number.isNaN(new Date(row.updatedAt).getTime())) return undefined
  return {
    status: row.status,
    schemaVersion: row.schemaVersion,
    recordVersion: row.recordVersion,
    currentStep: row.currentStep,
    answers,
    uncertainty,
    locationOverrides,
    submittedAt: typeof row.submittedAt === "string" ? row.submittedAt : null,
    updatedAt: row.updatedAt,
    actorKind: typeof row.actorKind === "string" ? row.actorKind : null,
  }
}

function events(value: unknown): AdminSetupQuestionnaireEvent[] | null {
  if (!Array.isArray(value)) return null
  const rows: AdminSetupQuestionnaireEvent[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return null
    const row = entry as Record<string, unknown>
    if (typeof row.operation !== "string") return null
    if (row.fromVersion !== null && (typeof row.fromVersion !== "number" || !Number.isInteger(row.fromVersion))) return null
    if (row.toVersion !== null && (typeof row.toVersion !== "number" || !Number.isInteger(row.toVersion))) return null
    if (row.beforeStatus !== null && typeof row.beforeStatus !== "string") return null
    if (row.afterStatus !== null && typeof row.afterStatus !== "string") return null
    if (row.currentStep !== null && typeof row.currentStep !== "string") return null
    if (typeof row.createdAt !== "string" || Number.isNaN(new Date(row.createdAt).getTime())) return null
    if (row.actorKind !== "staff" && row.actorKind !== "customer") return null
    rows.push({
      operation: row.operation,
      fromVersion: row.fromVersion as number | null,
      toVersion: row.toVersion as number | null,
      beforeStatus: row.beforeStatus as string | null,
      afterStatus: row.afterStatus as string | null,
      currentStep: row.currentStep as string | null,
      createdAt: row.createdAt,
      actorKind: row.actorKind,
    })
  }
  return rows
}

export function parseAdminSetupQuestionnaire(value: unknown): AdminSetupQuestionnaireView | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (typeof row.subscriptionId !== "string" || !isUuid(row.subscriptionId)) return null
  if (typeof row.reference !== "string" || !/^VC-\d{2}-[A-HJ-NP-Z2-9]{6}$/.test(row.reference)) return null
  if (typeof row.customerId !== "string" || !isUuid(row.customerId)) return null
  if (typeof row.businessId !== "string" || !isUuid(row.businessId)) return null
  if (row.onboardingRequestId !== null && (typeof row.onboardingRequestId !== "string" || !isUuid(row.onboardingRequestId))) return null
  if (!Array.isArray(row.selectedLocations)) return null
  const selectedLocations: { locationId: string; locationName: string }[] = []
  for (const entry of row.selectedLocations) {
    if (!entry || typeof entry !== "object") return null
    const location = entry as Record<string, unknown>
    if (typeof location.locationId !== "string" || !isUuid(location.locationId)) return null
    if (typeof location.locationName !== "string" || location.locationName.trim().length === 0) return null
    selectedLocations.push({ locationId: location.locationId, locationName: location.locationName })
  }
  const draft = draftView(row.draft)
  if (draft === undefined) return null
  const parsedEvents = events(row.events ?? [])
  if (!parsedEvents) return null
  return {
    subscriptionId: row.subscriptionId,
    reference: row.reference,
    customerId: row.customerId,
    businessId: row.businessId,
    onboardingRequestId: row.onboardingRequestId as string | null,
    selectedLocations,
    draft,
    events: parsedEvents,
  }
}

export function parseAdminSetupQuestionnaireSavePayload(value: unknown): AdminSetupQuestionnaireSavePayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const body = value as Record<string, unknown>
  if (typeof body.subscriptionId !== "string" || !isUuid(body.subscriptionId)) return null
  if (typeof body.expectedVersion !== "number" || !Number.isInteger(body.expectedVersion) || body.expectedVersion < 0) return null
  if (!isQuestionnaireStep(body.currentStep)) return null
  const answers = parseQuestionnaireAnswers(body.answers)
  const uncertainty = parseQuestionnaireUncertainty(body.uncertainty)
  if (!answers || !uncertainty) return null
  const locationOverrides = parseQuestionnaireLocationOverrides(body.locationOverrides)
  if (!locationOverrides) return null
  return {
    subscriptionId: body.subscriptionId,
    expectedVersion: body.expectedVersion,
    currentStep: body.currentStep,
    answers,
    uncertainty,
    locationOverrides,
  }
}

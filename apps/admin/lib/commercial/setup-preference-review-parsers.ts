import {
  parseQuestionnaireAnswers,
  parseQuestionnaireLocationOverrides,
  parseQuestionnaireUncertainty,
  type QuestionnaireAnswers,
  type QuestionnaireLocationOverride,
  type QuestionnaireUncertainty,
} from "./setup-questionnaire-types"

export const PREFERENCE_REVIEW_STATUSES = [
  "draft",
  "ready_for_review",
  "confirmed",
  "change_requested",
  "superseded",
] as const

export type PreferenceReviewStatus = (typeof PREFERENCE_REVIEW_STATUSES)[number]

export type PreferenceCompletenessItem = {
  path: string
  label: string
  reason: string
}

export type PreferenceCompleteness = {
  blocking: PreferenceCompletenessItem[]
  incomplete: PreferenceCompletenessItem[]
  optional: PreferenceCompletenessItem[]
  publishable: boolean
}

export type AdminPreferenceReview = {
  id: string
  reviewVersion: number
  recordVersion: number
  status: PreferenceReviewStatus
  questionnaireRecordVersion: number
  consultationRecordVersion: number
  reviewedQuestionnaireVersion: number
  answers: QuestionnaireAnswers
  uncertainty: QuestionnaireUncertainty
  locationOverrides: QuestionnaireLocationOverride[]
  completeness: PreferenceCompleteness
  outstandingInformation: string | null
  agreedNextActions: string | null
  publishedAt: string | null
  confirmedAt: string | null
  updatedAt: string | null
}

export type AdminPreferenceReviewView = {
  status: "ready"
  subscriptionId: string
  reference: string
  consultationStatus: string
  consultationRecordVersion: number | null
  reviewedQuestionnaireVersion: number | null
  outstandingInformation: string | null
  agreedNextActions: string | null
  questionnaireRecordVersion: number | null
  questionnaireStatus: string
  currentQuestionnaireAnswers: QuestionnaireAnswers | null
  currentQuestionnaireUncertainty: QuestionnaireUncertainty
  currentLocationOverrides: QuestionnaireLocationOverride[]
  review: AdminPreferenceReview | null
  versions: {
    reviewVersion: number
    recordVersion: number
    status: string
    publishedAt: string | null
    confirmedAt: string | null
    supersededByReviewVersion: number | null
  }[]
  changeRequests: {
    id: string
    reviewVersion: number
    notes: string
    status: string
    createdAt: string
    addressedAt: string | null
    addressedByReviewVersion: number | null
  }[]
  configurationReadiness: {
    status: string
    reviewVersion: number
    missingTechnicalPrerequisites: string[]
    derivedAt: string
  } | null
}

export type PreferenceReviewOperation = "prepare" | "save_draft" | "publish" | "revise"

export function expectedPreferenceReviewVersion(
  operation: PreferenceReviewOperation,
  review: { status: string; recordVersion: number } | null | undefined,
): number {
  if (operation === "prepare") {
    if (!review) return 0
    if (review.status === "draft" || review.status === "ready_for_review" || review.status === "change_requested") {
      return review.recordVersion
    }
    return 0
  }
  return review?.recordVersion ?? 0
}

function isIso(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(new Date(value).getTime())
}

function completenessItems(value: unknown): PreferenceCompletenessItem[] | null {
  if (!Array.isArray(value)) return null
  const items: PreferenceCompletenessItem[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return null
    const row = entry as Record<string, unknown>
    if (typeof row.path !== "string" || typeof row.label !== "string" || typeof row.reason !== "string") return null
    items.push({ path: row.path, label: row.label, reason: row.reason })
  }
  return items
}

function parseCompleteness(value: unknown): PreferenceCompleteness | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  const blocking = completenessItems(row.blocking)
  const incomplete = completenessItems(row.incomplete)
  const optional = completenessItems(row.optional)
  if (!blocking || !incomplete || !optional) return null
  if (typeof row.publishable !== "boolean") return null
  return { blocking, incomplete, optional, publishable: row.publishable }
}

export function parseAdminPreferenceReview(value: unknown): AdminPreferenceReviewView | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (row.status !== "ready") return null
  if (typeof row.subscriptionId !== "string" || typeof row.reference !== "string") return null
  let review: AdminPreferenceReview | null = null
  if (row.review != null) {
    if (!row.review || typeof row.review !== "object") return null
    const current = row.review as Record<string, unknown>
    if (!(PREFERENCE_REVIEW_STATUSES as readonly string[]).includes(current.status as string)) return null
    const answers = parseQuestionnaireAnswers(current.answers)
    const uncertainty = parseQuestionnaireUncertainty(current.uncertainty ?? {})
    const locationOverrides = parseQuestionnaireLocationOverrides(current.locationOverrides ?? [])
    const completeness = parseCompleteness(current.completeness)
    if (!answers || !uncertainty || !locationOverrides || !completeness) return null
    if (typeof current.reviewVersion !== "number" || typeof current.recordVersion !== "number") return null
    review = {
      id: typeof current.id === "string" ? current.id : "",
      reviewVersion: current.reviewVersion,
      recordVersion: current.recordVersion,
      status: current.status as PreferenceReviewStatus,
      questionnaireRecordVersion: typeof current.questionnaireRecordVersion === "number" ? current.questionnaireRecordVersion : 0,
      consultationRecordVersion: typeof current.consultationRecordVersion === "number" ? current.consultationRecordVersion : 0,
      reviewedQuestionnaireVersion: typeof current.reviewedQuestionnaireVersion === "number" ? current.reviewedQuestionnaireVersion : 0,
      answers,
      uncertainty,
      locationOverrides,
      completeness,
      outstandingInformation: typeof current.outstandingInformation === "string" ? current.outstandingInformation : null,
      agreedNextActions: typeof current.agreedNextActions === "string" ? current.agreedNextActions : null,
      publishedAt: isIso(current.publishedAt) ? current.publishedAt : null,
      confirmedAt: isIso(current.confirmedAt) ? current.confirmedAt : null,
      updatedAt: isIso(current.updatedAt) ? current.updatedAt : null,
    }
  }
  const currentAnswers = row.currentQuestionnaireAnswers == null
    ? null
    : parseQuestionnaireAnswers(row.currentQuestionnaireAnswers)
  if (row.currentQuestionnaireAnswers != null && !currentAnswers) return null
  return {
    status: "ready",
    subscriptionId: row.subscriptionId,
    reference: row.reference,
    consultationStatus: typeof row.consultationStatus === "string" ? row.consultationStatus : "none",
    consultationRecordVersion: typeof row.consultationRecordVersion === "number" ? row.consultationRecordVersion : null,
    reviewedQuestionnaireVersion: typeof row.reviewedQuestionnaireVersion === "number" ? row.reviewedQuestionnaireVersion : null,
    outstandingInformation: typeof row.outstandingInformation === "string" ? row.outstandingInformation : null,
    agreedNextActions: typeof row.agreedNextActions === "string" ? row.agreedNextActions : null,
    questionnaireRecordVersion: typeof row.questionnaireRecordVersion === "number" ? row.questionnaireRecordVersion : null,
    questionnaireStatus: typeof row.questionnaireStatus === "string" ? row.questionnaireStatus : "none",
    currentQuestionnaireAnswers: currentAnswers,
    currentQuestionnaireUncertainty: parseQuestionnaireUncertainty(row.currentQuestionnaireUncertainty ?? {}) ?? {},
    currentLocationOverrides: parseQuestionnaireLocationOverrides(row.currentLocationOverrides ?? []) ?? [],
    review,
    versions: Array.isArray(row.versions) ? row.versions.map(entry => {
      const item = entry as Record<string, unknown>
      return {
        reviewVersion: typeof item.reviewVersion === "number" ? item.reviewVersion : 0,
        recordVersion: typeof item.recordVersion === "number" ? item.recordVersion : 0,
        status: typeof item.status === "string" ? item.status : "",
        publishedAt: isIso(item.publishedAt) ? item.publishedAt : null,
        confirmedAt: isIso(item.confirmedAt) ? item.confirmedAt : null,
        supersededByReviewVersion: typeof item.supersededByReviewVersion === "number" ? item.supersededByReviewVersion : null,
      }
    }) : [],
    changeRequests: Array.isArray(row.changeRequests) ? row.changeRequests.map(entry => {
      const item = entry as Record<string, unknown>
      return {
        id: typeof item.id === "string" ? item.id : "",
        reviewVersion: typeof item.reviewVersion === "number" ? item.reviewVersion : 0,
        notes: typeof item.notes === "string" ? item.notes : "",
        status: typeof item.status === "string" ? item.status : "",
        createdAt: isIso(item.createdAt) ? item.createdAt : "",
        addressedAt: isIso(item.addressedAt) ? item.addressedAt : null,
        addressedByReviewVersion: typeof item.addressedByReviewVersion === "number" ? item.addressedByReviewVersion : null,
      }
    }) : [],
    configurationReadiness: row.configurationReadiness && typeof row.configurationReadiness === "object" ? {
      status: String((row.configurationReadiness as Record<string, unknown>).status ?? ""),
      reviewVersion: Number((row.configurationReadiness as Record<string, unknown>).reviewVersion ?? 0),
      missingTechnicalPrerequisites: Array.isArray((row.configurationReadiness as Record<string, unknown>).missingTechnicalPrerequisites)
        ? ((row.configurationReadiness as Record<string, unknown>).missingTechnicalPrerequisites as unknown[]).filter(item => typeof item === "string") as string[]
        : [],
      derivedAt: String((row.configurationReadiness as Record<string, unknown>).derivedAt ?? ""),
    } : null,
  }
}

export function parsePreferenceReviewCommandPayload(value: unknown): {
  subscriptionId: string
  operation: PreferenceReviewOperation
  expectedVersion: number
  answers?: QuestionnaireAnswers
  uncertainty?: QuestionnaireUncertainty
  locationOverrides?: QuestionnaireLocationOverride[]
  outstandingInformation?: string | null
  agreedNextActions?: string | null
} | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (typeof row.subscriptionId !== "string") return null
  if (row.operation !== "prepare" && row.operation !== "save_draft" && row.operation !== "publish" && row.operation !== "revise") return null
  if (typeof row.expectedVersion !== "number" || !Number.isInteger(row.expectedVersion) || row.expectedVersion < 0) return null
  if (row.operation !== "save_draft") {
    return { subscriptionId: row.subscriptionId, operation: row.operation, expectedVersion: row.expectedVersion }
  }
  const answers = parseQuestionnaireAnswers(row.answers)
  const uncertainty = parseQuestionnaireUncertainty(row.uncertainty ?? {})
  const locationOverrides = parseQuestionnaireLocationOverrides(row.locationOverrides ?? [])
  if (!answers || !uncertainty || !locationOverrides) return null
  return {
    subscriptionId: row.subscriptionId,
    operation: row.operation,
    expectedVersion: row.expectedVersion,
    answers,
    uncertainty,
    locationOverrides,
    outstandingInformation: typeof row.outstandingInformation === "string" ? row.outstandingInformation : null,
    agreedNextActions: typeof row.agreedNextActions === "string" ? row.agreedNextActions : null,
  }
}

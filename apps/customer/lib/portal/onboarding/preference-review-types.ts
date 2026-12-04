import {
  parseQuestionnaireAnswers,
  parseQuestionnaireLocationOverrides,
  parseQuestionnaireUncertainty,
  type QuestionnaireAnswers,
  type QuestionnaireLocationOverride,
  type QuestionnaireUncertainty,
} from "./questionnaire-types"

export const PREFERENCE_CUSTOMER_STATES = [
  "none",
  "preparing",
  "ready_for_review",
  "change_requested",
  "confirmed",
  "preparing_receptionist",
] as const

export type PreferenceCustomerState = (typeof PREFERENCE_CUSTOMER_STATES)[number]

export type PreferenceReviewSnapshot = {
  status: "ready_for_review" | "confirmed" | "change_requested" | "preparing"
  reviewVersion: number
  recordVersion: number
  answers: QuestionnaireAnswers | null
  uncertainty: QuestionnaireUncertainty
  locationOverrides: QuestionnaireLocationOverride[]
  outstandingInformation: string | null
  agreedNextActions: string | null
  publishedAt: string | null
  confirmedAt: string | null
}

export type PreferenceChangeRequestView = {
  reviewVersion: number
  notes: string
  createdAt: string
}

export type PreferenceReviewRead =
  | { status: "unauthenticated" }
  | { status: "unavailable" }
  | { status: "forbidden" }
  | { status: "active" }
  | {
      status: "ready"
      reference: string
      businessName: string
      product: "Telloya" | "Complete"
      customerState: PreferenceCustomerState
      review: PreferenceReviewSnapshot | null
      openChangeRequest: PreferenceChangeRequestView | null
      confirmedAt: string | null
    }

export type SetupPreferenceReviewInput = {
  customerState: PreferenceCustomerState | "none"
  reviewVersion: number | null
}

function isIso(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(new Date(value).getTime())
}

export function parsePreferenceReviewSnapshot(value: unknown): PreferenceReviewSnapshot | null {
  if (value == null) return null
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (
    row.status !== "ready_for_review"
    && row.status !== "confirmed"
    && row.status !== "change_requested"
    && row.status !== "preparing"
  ) return null
  if (typeof row.reviewVersion !== "number" || !Number.isInteger(row.reviewVersion) || row.reviewVersion < 1) return null
  if (typeof row.recordVersion !== "number" || !Number.isInteger(row.recordVersion) || row.recordVersion < 1) return null
  if (row.status === "preparing") {
    return {
      status: "preparing",
      reviewVersion: row.reviewVersion,
      recordVersion: row.recordVersion,
      answers: null,
      uncertainty: {},
      locationOverrides: [],
      outstandingInformation: null,
      agreedNextActions: null,
      publishedAt: null,
      confirmedAt: null,
    }
  }
  const answers = parseQuestionnaireAnswers(row.answers)
  const uncertainty = parseQuestionnaireUncertainty(row.uncertainty ?? {})
  const locationOverrides = parseQuestionnaireLocationOverrides(row.locationOverrides ?? [])
  if (!answers || !uncertainty || !locationOverrides) return null
  if (row.outstandingInformation != null && typeof row.outstandingInformation !== "string") return null
  if (row.agreedNextActions != null && typeof row.agreedNextActions !== "string") return null
  if (row.publishedAt != null && !isIso(row.publishedAt)) return null
  if (row.confirmedAt != null && !isIso(row.confirmedAt)) return null
  return {
    status: row.status,
    reviewVersion: row.reviewVersion,
    recordVersion: row.recordVersion,
    answers,
    uncertainty,
    locationOverrides,
    outstandingInformation: typeof row.outstandingInformation === "string" ? row.outstandingInformation : null,
    agreedNextActions: typeof row.agreedNextActions === "string" ? row.agreedNextActions : null,
    publishedAt: typeof row.publishedAt === "string" ? row.publishedAt : null,
    confirmedAt: typeof row.confirmedAt === "string" ? row.confirmedAt : null,
  }
}

export function parsePreferenceReviewRead(value: unknown, expectedReference?: string): PreferenceReviewRead | null {
  if (value == null) return { status: "unauthenticated" }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (row.status === "forbidden" || row.status === "active" || row.status === "unavailable") {
    return { status: row.status }
  }
  if (row.status !== "ready") return null
  if (typeof row.reference !== "string" || (expectedReference && row.reference !== expectedReference)) return null
  if (typeof row.businessName !== "string" || row.businessName.trim().length === 0) return null
  if (row.product !== "Telloya" && row.product !== "Complete") return null
  if (!(PREFERENCE_CUSTOMER_STATES as readonly string[]).includes(row.customerState as string)) return null
  const review = row.review == null ? null : parsePreferenceReviewSnapshot(row.review)
  if (row.review != null && !review) return null
  let openChangeRequest: PreferenceChangeRequestView | null = null
  if (row.openChangeRequest != null) {
    if (!row.openChangeRequest || typeof row.openChangeRequest !== "object") return null
    const change = row.openChangeRequest as Record<string, unknown>
    if (typeof change.reviewVersion !== "number" || !Number.isInteger(change.reviewVersion) || change.reviewVersion < 1) return null
    if (typeof change.notes !== "string" || change.notes.trim().length === 0) return null
    if (!isIso(change.createdAt)) return null
    openChangeRequest = {
      reviewVersion: change.reviewVersion,
      notes: change.notes,
      createdAt: change.createdAt,
    }
  }
  if (row.confirmedAt != null && !isIso(row.confirmedAt)) return null
  return {
    status: "ready",
    reference: row.reference,
    businessName: row.businessName,
    product: row.product,
    customerState: row.customerState as PreferenceCustomerState,
    review,
    openChangeRequest,
    confirmedAt: typeof row.confirmedAt === "string" ? row.confirmedAt : null,
  }
}

export function preferenceReviewHref(reference: string): string {
  return `/portal/onboarding/setup/${encodeURIComponent(reference)}/preferences`
}

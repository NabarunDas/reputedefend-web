/**
 * Client-safe setup queue filter helpers and SETUP-03 status labels.
 * Kept outside server-only so the paid setup view can filter without a server boundary.
 */

export const SETUP_QUEUE_FILTERS = [
  "awaiting_questionnaire",
  "questionnaire_in_progress",
  "assistance_requested",
  "submitted_for_review",
  "consultation_to_arrange",
  "consultation_arranged",
  "consultation_completed",
  "preferences_preparing",
  "preferences_ready_for_review",
  "preferences_change_requested",
  "preferences_confirmed",
  "preparing_receptionist",
] as const

export type SetupQueueFilter = (typeof SETUP_QUEUE_FILTERS)[number]

export type QuestionnaireQueueStatus = "none" | "draft" | "submitted"
export type AssistanceQueueStatus = "none" | "open" | "resolved" | "cancelled"
export type ConsultationQueueStatus =
  | "none"
  | "to_arrange"
  | "requested"
  | "arranged"
  | "completed"
  | "cancelled"
  | "reschedule_required"

export type SetupQueueFilterable = {
  setupFilter: SetupQueueFilter | null
}

export function filterSetupQueueItems<T extends SetupQueueFilterable>(
  items: readonly T[],
  filter: SetupQueueFilter | "all",
): T[] {
  if (filter === "all") return [...items]
  return items.filter(item => item.setupFilter === filter)
}

export function setupFilterLabel(filter: SetupQueueFilter | "all"): string {
  if (filter === "all") return "All"
  if (filter === "awaiting_questionnaire") return "Awaiting questionnaire"
  if (filter === "questionnaire_in_progress") return "Questionnaire in progress"
  if (filter === "assistance_requested") return "Assistance requested"
  if (filter === "submitted_for_review") return "Submitted for review"
  if (filter === "consultation_to_arrange") return "Consultation to arrange"
  if (filter === "consultation_arranged") return "Consultation arranged"
  if (filter === "consultation_completed") return "Consultation completed"
  if (filter === "preferences_preparing") return "Preferences being prepared"
  if (filter === "preferences_ready_for_review") return "Ready for customer review"
  if (filter === "preferences_change_requested") return "Changes requested"
  if (filter === "preferences_confirmed") return "Preferences confirmed"
  if (filter === "preparing_receptionist") return "Preparing receptionist"
  return "Consultation completed"
}

export function questionnaireStatusLabel(status: QuestionnaireQueueStatus | null): string {
  if (status === "draft") return "Draft in progress"
  if (status === "submitted") return "Submitted for review"
  if (status === "none") return "Not started"
  return "Unknown"
}

export function assistanceStatusLabel(status: AssistanceQueueStatus | null): string {
  if (status === "open") return "Open"
  if (status === "resolved") return "Resolved"
  if (status === "cancelled") return "Cancelled"
  if (status === "none") return "None"
  return "Unknown"
}

export function consultationStatusLabel(status: ConsultationQueueStatus | null): string {
  if (status === "to_arrange" || status === "requested" || status === "reschedule_required") return "To arrange"
  if (status === "arranged") return "Arranged"
  if (status === "completed") return "Completed"
  if (status === "cancelled") return "Cancelled"
  if (status === "none") return "None"
  return "Unknown"
}

export function preferenceReviewStatusLabel(status: string | null): string {
  if (status === "draft") return "Preferences being prepared"
  if (status === "ready_for_review") return "Ready for customer review"
  if (status === "change_requested") return "Changes requested"
  if (status === "confirmed") return "Preferences confirmed"
  if (status === "none") return "None"
  return "Unknown"
}

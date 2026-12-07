/**
 * Re-export the admin-local questionnaire contract for assisted editing.
 * Answers, uncertainty, and location-override shapes match the customer module.
 * Draft saves are not preference confirmation or service activation.
 */
export {
  QUESTIONNAIRE_SCHEMA_VERSION,
  QUESTIONNAIRE_STEPS,
  QUESTIONNAIRE_STEP_LABELS,
  acceptSuggestedOpeningHours,
  approvedFaqEntries,
  buildQuestionnaireReview,
  defaultWeeklyHours,
  openingHoursSaved,
  emptyQuestionnaireAnswers,
  formatFaqEntriesForReview,
  isCompleteFaqEntry,
  isQuestionnaireStep,
  parseQuestionnaireAnswers,
  parseQuestionnaireLocationOverrides,
  parseQuestionnaireUncertainty,
  questionnaireProgress,
  suggestedGreeting,
  suggestedQuestionnaireAnswers,
  type FaqEntry,
  type OpeningHourDay,
  type QuestionnaireAnswers,
  type QuestionnaireDraftView,
  type QuestionnaireLocationOverride,
  type QuestionnairePrepopulate,
  type QuestionnaireStatus,
  type QuestionnaireStep,
  type QuestionnaireUncertainty,
  type ReviewField,
  type ReviewFieldKind,
  type ReviewSection,
} from "./questionnaire/types"

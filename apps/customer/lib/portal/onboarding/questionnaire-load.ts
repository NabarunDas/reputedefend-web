import { cookies } from "next/headers"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { portalSessionCookieName } from "@/lib/portal/config"
import { commercialSetupHandoverReadEnabled } from "./flag"
import { OFFER_REF } from "./offer-types"
import {
  isQuestionnaireStep,
  parseQuestionnaireAnswers,
  parseQuestionnaireLocationOverrides,
  parseQuestionnaireUncertainty,
  type QuestionnaireDraftView,
  type QuestionnairePrepopulate,
  type QuestionnaireRead,
} from "./questionnaire-types"
import {
  assistanceOpen,
  parseSetupAssistanceView,
  parseSetupConsultationView,
  type SetupAssistanceView,
  type SetupConsultationView,
} from "./setup-assistance-model"

function prepopulate(value: unknown): QuestionnairePrepopulate | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (!Array.isArray(row.locations)) return null
  const locations: { locationId: string; locationName: string }[] = []
  for (const entry of row.locations) {
    if (!entry || typeof entry !== "object") return null
    const location = entry as Record<string, unknown>
    if (typeof location.locationId !== "string" || typeof location.locationName !== "string") return null
    locations.push({ locationId: location.locationId, locationName: location.locationName })
  }
  return {
    tradingName: typeof row.tradingName === "string" ? row.tradingName : null,
    contactName: typeof row.contactName === "string" ? row.contactName : null,
    contactEmail: typeof row.contactEmail === "string" ? row.contactEmail : null,
    contactPhone: typeof row.contactPhone === "string" ? row.contactPhone : null,
    locations,
    timezoneHint: typeof row.timezoneHint === "string" ? row.timezoneHint : null,
  }
}

function draftView(value: unknown): QuestionnaireDraftView | null {
  if (value == null) return null
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (row.status !== "draft" && row.status !== "submitted") return null
  if (typeof row.schemaVersion !== "number" || row.schemaVersion !== 1) return null
  if (typeof row.recordVersion !== "number" || !Number.isInteger(row.recordVersion) || row.recordVersion < 1) return null
  if (!isQuestionnaireStep(row.currentStep)) return null
  const answers = parseQuestionnaireAnswers(row.answers)
  const uncertainty = parseQuestionnaireUncertainty(row.uncertainty)
  if (!answers || !uncertainty) return null
  const locationOverrides = parseQuestionnaireLocationOverrides(row.locationOverrides)
  if (!locationOverrides) return null
  if (row.submittedAt != null && (typeof row.submittedAt !== "string" || Number.isNaN(new Date(row.submittedAt).getTime()))) {
    return null
  }
  if (typeof row.updatedAt !== "string" || Number.isNaN(new Date(row.updatedAt).getTime())) return null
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
  }
}

export async function loadSetupQuestionnaire(reference: string): Promise<QuestionnaireRead> {
  if (!commercialSetupHandoverReadEnabled()) return { status: "unavailable" }
  if (!OFFER_REF.test(reference)) return { status: "unavailable" }
  const token = (await cookies()).get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return { status: "unauthenticated" }
  try {
    const row = await backend().rpc<unknown>("customer_portal_setup_questionnaire_v1", {
      p_token_hash: tokenHash(token),
      p_selector: reference,
    })
    if (row == null) return { status: "unauthenticated" }
    if (!row || typeof row !== "object" || Array.isArray(row)) return { status: "unavailable" }
    const body = row as Record<string, unknown>
    if (body.status === "forbidden" || body.status === "active" || body.status === "unavailable") {
      return { status: body.status }
    }
    if (body.status !== "ready") return { status: "unavailable" }
    if (typeof body.reference !== "string" || body.reference !== reference) return { status: "unavailable" }
    if (typeof body.businessName !== "string" || body.businessName.trim().length === 0) return { status: "unavailable" }
    if (body.product !== "Telloya" && body.product !== "Complete") return { status: "unavailable" }
    if (body.financialVerified !== true) return { status: "unavailable" }
    const populated = prepopulate(body.prepopulate)
    if (!populated) return { status: "unavailable" }
    let draft: QuestionnaireDraftView | null = null
    if (body.draft != null) {
      draft = draftView(body.draft)
      if (!draft) return { status: "unavailable" }
    }
    let assistance: SetupAssistanceView | null = null
    if (body.assistance != null) {
      assistance = parseSetupAssistanceView(body.assistance)
      if (!assistance) return { status: "unavailable" }
    }
    let consultation: SetupConsultationView | null = null
    if (body.consultation != null) {
      consultation = parseSetupConsultationView(body.consultation)
      if (!consultation) return { status: "unavailable" }
    }
    return {
      status: "ready",
      reference: body.reference,
      businessName: body.businessName,
      product: body.product,
      financialVerified: true,
      draft,
      prepopulate: populated,
      assistance,
      consultation,
    }
  } catch {
    return { status: "unavailable" }
  }
}

export type QuestionnaireSummary = {
  reference: string
  state: "none" | "draft" | "submitted" | "unavailable"
  currentStep: string | null
  recordVersion: number | null
  assistance: SetupAssistanceView | null
  consultation: SetupConsultationView | null
  helpRequested: boolean
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
  timezoneHint: string | null
}

function emptyQuestionnaireSummary(
  reference: string,
  state: "none" | "unavailable",
): QuestionnaireSummary {
  return {
    reference,
    state,
    currentStep: null,
    recordVersion: null,
    assistance: null,
    consultation: null,
    helpRequested: false,
    contactName: null,
    contactEmail: null,
    contactPhone: null,
    timezoneHint: null,
  }
}

export async function loadQuestionnaireSummaries(
  references: readonly string[],
): Promise<Readonly<Record<string, QuestionnaireSummary>>> {
  const out: Record<string, QuestionnaireSummary> = {}
  await Promise.all(references.map(async reference => {
    const loaded = await loadSetupQuestionnaire(reference)
    if (loaded.status !== "ready") {
      out[reference] = emptyQuestionnaireSummary(reference, "unavailable")
      return
    }
    out[reference] = {
      reference,
      state: loaded.draft?.status ?? "none",
      currentStep: loaded.draft?.currentStep ?? null,
      recordVersion: loaded.draft?.recordVersion ?? null,
      assistance: loaded.assistance,
      consultation: loaded.consultation,
      helpRequested: assistanceOpen(loaded.assistance),
      contactName: loaded.prepopulate.contactName,
      contactEmail: loaded.prepopulate.contactEmail,
      contactPhone: loaded.prepopulate.contactPhone,
      timezoneHint: loaded.prepopulate.timezoneHint,
    }
  }))
  return out
}

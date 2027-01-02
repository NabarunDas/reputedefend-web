import { OFFER_REF } from "./offer-types"

export type HeldQuestionnairePhase = "dirty" | "expired" | "verified"

export type HeldQuestionnaireDraft = {
  reference: string
  phase: HeldQuestionnairePhase
}

export const QUESTIONNAIRE_AUTHORITY_PATH = "/api/portal/onboarding/setup/questionnaire/authority"

const listeners = new Set<(held: HeldQuestionnaireDraft | null) => void>()
let current: HeldQuestionnaireDraft | null = null

function emit() {
  for (const listener of listeners) listener(current)
}

export function questionnairePathFor(reference: string) {
  return `/portal/onboarding/setup/${reference}/questionnaire`
}

export function heldQuestionnaireDraft() {
  return current
}

export function questionnaireHoldsExpiredDraft() {
  return current?.phase === "expired"
}

export function subscribeHeldQuestionnaire(listener: (held: HeldQuestionnaireDraft | null) => void) {
  listeners.add(listener)
  listener(current)
  return () => {
    listeners.delete(listener)
  }
}

export function registerDirtyQuestionnaire(reference: string) {
  if (!OFFER_REF.test(reference)) return
  if (current?.reference === reference && (current.phase === "expired" || current.phase === "verified")) return
  current = { reference, phase: "dirty" }
  emit()
}

export function markQuestionnaireSessionExpired() {
  if (!current) return false
  current = { ...current, phase: "expired" }
  emit()
  return true
}

export function markHeldQuestionnaireVerified() {
  if (!current) return false
  if (current.phase !== "expired" && current.phase !== "verified") return false
  current = { ...current, phase: "verified" }
  emit()
  return true
}

export function clearHeldQuestionnaire() {
  if (!current) return
  current = null
  emit()
}

export function clearHeldQuestionnaireIf(reference: string) {
  if (current?.reference !== reference) return
  clearHeldQuestionnaire()
}

export async function verifyHeldQuestionnaireAuthority(): Promise<"ready" | "unauthenticated" | "denied" | "unknown"> {
  const held = current
  if (!held || !OFFER_REF.test(held.reference)) return "denied"
  try {
    const response = await fetch(`${QUESTIONNAIRE_AUTHORITY_PATH}?selector=${encodeURIComponent(held.reference)}`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    })
    if (response.status === 401) return "unauthenticated"
    if (response.status === 503) return "unknown"
    const body = await response.json().catch(() => null) as { status?: unknown; reference?: unknown } | null
    if (
      response.ok
      && body?.status === "ready"
      && typeof body.reference === "string"
      && body.reference === held.reference
    ) {
      return "ready"
    }
    return "denied"
  } catch {
    return "unknown"
  }
}

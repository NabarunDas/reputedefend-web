import { portalDeadlineMs } from "@/lib/portal/idle"
import { OFFER_REF } from "./offer-types"

export type HeldQuestionnairePhase = "dirty" | "expired" | "checking" | "unlocked"

export type HeldQuestionnaireDeadlines = {
  authenticatedAt: string
  expiresAt: string
  lastActivityAt: string
  idleExpiresAt: string
}

export type HeldQuestionnaireDraft = {
  reference: string
  binding: string
  phase: HeldQuestionnairePhase
  writesHeld: boolean
  generation: number
  deadlines: HeldQuestionnaireDeadlines | null
  statusMessage: string | null
}

export type HeldQuestionnaireRecovery =
  | "ready"
  | "unauthenticated"
  | "denied"
  | "unknown"
  | "stale"

export const QUESTIONNAIRE_AUTHORITY_PATH = "/api/portal/onboarding/setup/questionnaire/authority"
export const QUESTIONNAIRE_SESSION_PATH = "/api/portal/auth/session"
export const QUESTIONNAIRE_IDENTITY_BINDING = /^[a-f0-9]{64}$/

const listeners = new Set<(held: HeldQuestionnaireDraft | null) => void>()
let current: HeldQuestionnaireDraft | null = null
let nextGeneration = 1
let recoveryFlight: number | null = null

function emit() {
  for (const listener of listeners) listener(current)
}

function bumpGeneration() {
  nextGeneration += 1
  return nextGeneration
}

export function questionnairePathFor(reference: string) {
  return `/portal/onboarding/setup/${reference}/questionnaire`
}

export function heldQuestionnaireDraft() {
  return current
}

export function heldQuestionnaireGeneration() {
  return current?.generation ?? 0
}

export function questionnaireHoldsExpiredDraft() {
  return current?.phase === "expired" || current?.phase === "checking"
}

export function questionnaireHoldsWrites() {
  return Boolean(current?.writesHeld)
}

export function questionnaireRecoveryUnlocked() {
  return current?.phase === "unlocked"
}

export function subscribeHeldQuestionnaire(listener: (held: HeldQuestionnaireDraft | null) => void) {
  listeners.add(listener)
  listener(current)
  return () => {
    listeners.delete(listener)
  }
}

export function registerDirtyQuestionnaire(reference: string, binding: string) {
  if (!OFFER_REF.test(reference) || !QUESTIONNAIRE_IDENTITY_BINDING.test(binding)) return
  if (current?.reference === reference && current.phase !== "dirty") {
    return
  }
  current = {
    reference,
    binding,
    phase: "dirty",
    writesHeld: false,
    generation: bumpGeneration(),
    deadlines: null,
    statusMessage: null,
  }
  emit()
}

export function markQuestionnaireSessionExpired(message?: string) {
  if (!current) return false
  recoveryFlight = null
  current = {
    ...current,
    phase: "expired",
    writesHeld: true,
    generation: bumpGeneration(),
    deadlines: null,
    statusMessage: message ?? "Your sign-in expired. Keep this page open — your answers are still here.",
  }
  emit()
  return true
}

export function markHeldQuestionnaireUnlocked(deadlines: HeldQuestionnaireDeadlines) {
  if (!current) return false
  if (current.phase !== "expired" && current.phase !== "unlocked" && current.phase !== "checking") return false
  current = {
    ...current,
    phase: "unlocked",
    writesHeld: true,
    deadlines,
    statusMessage: "Signed in. Choose Retry save to send your unsaved answers. Saving will not restart on its own.",
  }
  emit()
  return true
}

export function beginHeldQuestionnaireRecoveryCheck() {
  if (!current || (current.phase !== "expired" && current.phase !== "unlocked" && current.phase !== "checking")) {
    return 0
  }
  const generation = bumpGeneration()
  recoveryFlight = generation
  current = {
    ...current,
    phase: "checking",
    writesHeld: true,
    generation,
    deadlines: null,
    statusMessage: "Checking your sign-in.",
  }
  emit()
  return generation
}

export function releaseHeldQuestionnaireWrites() {
  if (!current?.writesHeld) return
  current = {
    ...current,
    writesHeld: false,
    phase: current.phase === "unlocked" ? "dirty" : current.phase,
    statusMessage: null,
  }
  emit()
}

export function clearHeldQuestionnaire() {
  if (!current) return
  recoveryFlight = null
  current = null
  bumpGeneration()
  emit()
}

export function clearHeldQuestionnaireIf(reference: string) {
  if (current?.reference !== reference) return
  clearHeldQuestionnaire()
}

export function recoveryMatches(ticket: number, reference?: string) {
  if (!current || current.generation !== ticket) return false
  if (reference && current.reference !== reference) return false
  return true
}

async function readSessionDeadlines(response: Response): Promise<HeldQuestionnaireDeadlines | null> {
  const payload = await response.json().catch(() => null) as Partial<HeldQuestionnaireDeadlines> | null
  if (!response.ok || !payload?.authenticatedAt || !payload.expiresAt || !payload.idleExpiresAt || !payload.lastActivityAt) {
    return null
  }
  return {
    authenticatedAt: payload.authenticatedAt,
    expiresAt: payload.expiresAt,
    lastActivityAt: payload.lastActivityAt,
    idleExpiresAt: payload.idleExpiresAt,
  }
}

function stillOpen(next: HeldQuestionnaireDeadlines, now = Date.now()) {
  const deadline = portalDeadlineMs(next)
  return deadline !== null && now < deadline
}

export async function verifyHeldQuestionnaireAuthority(): Promise<"ready" | "unauthenticated" | "denied" | "unknown"> {
  const held = current
  if (!held || !OFFER_REF.test(held.reference) || !QUESTIONNAIRE_IDENTITY_BINDING.test(held.binding)) return "denied"
  try {
    const response = await fetch(
      `${QUESTIONNAIRE_AUTHORITY_PATH}?selector=${encodeURIComponent(held.reference)}&binding=${encodeURIComponent(held.binding)}`,
      {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      },
    )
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

/**
 * Single recovery transition used by the idle guard and Retry save.
 * Confirms live session deadlines and the original customer/auth binding plus
 * exact selector before unlock. Does not send the draft.
 */
export async function confirmHeldQuestionnaireRecovery(): Promise<{
  status: HeldQuestionnaireRecovery
  deadlines?: HeldQuestionnaireDeadlines
}> {
  const ticket = beginHeldQuestionnaireRecoveryCheck()
  if (!ticket) return { status: "denied" }
  try {
    const response = await fetch(QUESTIONNAIRE_SESSION_PATH, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    })
    if (!recoveryMatches(ticket)) return { status: "stale" }
    if (response.status === 401) {
      markQuestionnaireSessionExpired("Your sign-in expired. Keep this page open — your answers are still here.")
      return { status: "unauthenticated" }
    }
    const deadlines = await readSessionDeadlines(response)
    if (!recoveryMatches(ticket)) return { status: "stale" }
    if (!deadlines || !stillOpen(deadlines)) {
      markQuestionnaireSessionExpired("We couldn't confirm your sign-in just now. Keep this page open and try again.")
      return { status: "unknown" }
    }
    const authority = await verifyHeldQuestionnaireAuthority()
    if (!recoveryMatches(ticket)) return { status: "stale" }
    if (authority === "ready") {
      markHeldQuestionnaireUnlocked(deadlines)
      return { status: "ready", deadlines }
    }
    if (authority === "unauthenticated") {
      markQuestionnaireSessionExpired("Your sign-in expired. Keep this page open — your answers are still here.")
      return { status: "unauthenticated" }
    }
    if (authority === "unknown") {
      markQuestionnaireSessionExpired("We couldn't confirm your sign-in just now. Keep this page open and try again.")
      return { status: "unknown" }
    }
    return { status: "denied" }
  } catch {
    if (!recoveryMatches(ticket)) return { status: "stale" }
    markQuestionnaireSessionExpired("We couldn't confirm your sign-in just now. Keep this page open and try again.")
    return { status: "unknown" }
  } finally {
    if (recoveryFlight === ticket) recoveryFlight = null
  }
}

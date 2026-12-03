import type {
  QuestionnaireAnswers,
  QuestionnaireLocationOverride,
  QuestionnaireStep,
  QuestionnaireUncertainty,
} from "./questionnaire-types"

export type PersistOperation = "save" | "submit"

export type PersistSnapshot = {
  editRevision: number
  version: number
  step: QuestionnaireStep
  answers: QuestionnaireAnswers
  uncertainty: QuestionnaireUncertainty
  locationOverrides: QuestionnaireLocationOverride[]
  operation: PersistOperation
  idempotencyKey: string
}

export type PersistQueueState = {
  inFlight: PersistSnapshot | null
  queued: PersistSnapshot | null
  /** Last successful edit revision that was persisted. */
  savedRevision: number
  /** Stable key while retrying the same in-flight/queued snapshot. */
  activeKey: string | null
}

export function createPersistQueueState(): PersistQueueState {
  return {
    inFlight: null,
    queued: null,
    savedRevision: 0,
    activeKey: null,
  }
}

/** Enqueue a save. Newer snapshots replace a pending queue entry; in-flight work finishes first. */
export function enqueuePersist(
  state: PersistQueueState,
  snapshot: PersistSnapshot,
): { state: PersistQueueState; start: PersistSnapshot | null } {
  if (!state.inFlight) {
    return {
      state: { ...state, inFlight: snapshot, queued: null, activeKey: snapshot.idempotencyKey },
      start: snapshot,
    }
  }
  return {
    state: {
      ...state,
      queued: {
        ...snapshot,
        // Keep a stable key when retrying the same revision/operation after uncertainty.
        idempotencyKey: state.queued && state.queued.editRevision === snapshot.editRevision
          && state.queued.operation === snapshot.operation
          ? state.queued.idempotencyKey
          : snapshot.idempotencyKey,
      },
    },
    start: null,
  }
}

export function completePersist(
  state: PersistQueueState,
  completed: PersistSnapshot,
  outcome: "ok" | "failed" | "stale" | "unauthenticated",
): { state: PersistQueueState; next: PersistSnapshot | null; clearDirty: boolean } {
  if (!state.inFlight || state.inFlight.editRevision !== completed.editRevision) {
    return { state, next: null, clearDirty: false }
  }
  if (outcome === "ok") {
    const next = state.queued
    return {
      state: {
        inFlight: next,
        queued: null,
        savedRevision: completed.editRevision,
        activeKey: next?.idempotencyKey ?? null,
      },
      next,
      clearDirty: !next || next.editRevision === completed.editRevision,
    }
  }
  // Keep the failed snapshot as queued with the same idempotency key for explicit retry.
  return {
    state: {
      inFlight: null,
      queued: state.queued ?? {
        ...completed,
        idempotencyKey: state.activeKey ?? completed.idempotencyKey,
      },
      savedRevision: state.savedRevision,
      activeKey: state.activeKey ?? completed.idempotencyKey,
    },
    next: null,
    clearDirty: false,
  }
}

export function shouldClearDirtyAfterSave(
  savedRevision: number,
  currentRevision: number,
  hasQueuedWork: boolean,
): boolean {
  return !hasQueuedWork && savedRevision === currentRevision
}

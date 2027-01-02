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

/** Uncertain outcomes may safely replay the exact request. Definitive ones must not. */
export type PersistOutcome = "ok" | "failed" | "stale" | "invalid" | "unauthenticated"

export type PersistSendResult = {
  outcome: PersistOutcome
  recordVersion?: number
  draftStatus?: "draft" | "submitted"
  submittedAt?: string | null
  message?: string
}

export type PersistQueueState = {
  inFlight: PersistSnapshot | null
  /** Newer work waiting until the in-flight request succeeds or is definitively rejected. */
  queued: PersistSnapshot | null
  /** Uncertain request that must be retried with the same key and body. */
  retry: PersistSnapshot | null
  /** Latest successfully acknowledged database record_version from a write we completed. */
  acknowledgedVersion: number
  savedRevision: number
  /**
   * Version conflict: another session wrote a newer draft.
   * Automatic and queued writes stay paused until the customer resolves the conflict.
   */
  conflict: null | {
    remoteVersion: number | null
  }
  /** Auth rejection: no further writes, queued drain, or retry. */
  closed: boolean
}

export type PersistWaitResult = {
  /** True only when this specific request completed successfully and nothing blocks settlement. */
  ok: boolean
  /** True when this specific request's idempotency key was accepted by the server. */
  requestCompleted: boolean
  outcome: PersistOutcome | "idle"
  savedRevision: number
  acknowledgedVersion: number
}

export function createPersistQueueState(acknowledgedVersion = 0): PersistQueueState {
  return {
    inFlight: null,
    queued: null,
    retry: null,
    acknowledgedVersion,
    savedRevision: 0,
    conflict: null,
    closed: false,
  }
}

export function isUncertainPersistOutcome(outcome: PersistOutcome): boolean {
  return outcome === "failed" || outcome === "unauthenticated"
}

export function isDefinitivePersistFailure(outcome: PersistOutcome): boolean {
  return outcome === "invalid" || outcome === "stale"
}

export function writesBlockedByConflict(state: PersistQueueState) {
  return state.conflict != null
}

/** Same customer intent: revision, operation, and destination step must all match. */
export function sameRequestIdentity(left: PersistSnapshot, right: PersistSnapshot) {
  return left.editRevision === right.editRevision
    && left.operation === right.operation
    && left.step === right.step
}

function withAcknowledgedVersion(snapshot: PersistSnapshot, version: number): PersistSnapshot {
  return {
    ...snapshot,
    version,
  }
}

/** Enqueue a save. In-flight work finishes first; newer queued work replaces older queued work. */
export function enqueuePersist(
  state: PersistQueueState,
  snapshot: PersistSnapshot,
): { state: PersistQueueState; start: PersistSnapshot | null } {
  if (state.closed) {
    return { state, start: null }
  }
  // Version conflict: never automatically queue or dispatch writes that could overwrite newer answers.
  if (writesBlockedByConflict(state)) {
    return { state, start: null }
  }

  // Uncertain prior request must be resolved before new edits are dispatched.
  if (state.retry && !state.inFlight) {
    if (sameRequestIdentity(state.retry, snapshot)) {
      return {
        state: { ...state, inFlight: state.retry, queued: null, retry: state.retry },
        start: state.retry,
      }
    }
    return {
      state: {
        ...state,
        inFlight: state.retry,
        queued: withAcknowledgedVersion(snapshot, state.acknowledgedVersion),
        retry: state.retry,
      },
      start: state.retry,
    }
  }

  if (!state.inFlight) {
    const start = withAcknowledgedVersion(snapshot, state.acknowledgedVersion)
    return {
      state: {
        ...state,
        inFlight: start,
        queued: null,
        retry: null,
      },
      start,
    }
  }

  return {
    state: {
      ...state,
      queued: {
        ...withAcknowledgedVersion(snapshot, state.acknowledgedVersion),
        idempotencyKey: state.queued && sameRequestIdentity(state.queued, snapshot)
          ? state.queued.idempotencyKey
          : snapshot.idempotencyKey,
      },
    },
    start: null,
  }
}

/**
 * Complete one in-flight request.
 * On success, any queued snapshot is rewritten to the latest acknowledged DB version.
 * On uncertain failure, the exact request is parked in `retry` for idempotent replay.
 * On validation failure, queued work may continue with the same acknowledged version.
 * On stale conflict, queued work is dropped and further writes stay blocked until resolved.
 */
export function completePersist(
  state: PersistQueueState,
  completed: PersistSnapshot,
  outcome: PersistOutcome,
  acknowledgedVersion?: number,
): { state: PersistQueueState; next: PersistSnapshot | null; wait: PersistWaitResult } {
  if (!state.inFlight || state.inFlight.idempotencyKey !== completed.idempotencyKey) {
    return {
      state,
      next: null,
      wait: {
        ok: false,
        requestCompleted: false,
        outcome,
        savedRevision: state.savedRevision,
        acknowledgedVersion: state.acknowledgedVersion,
      },
    }
  }

  if (outcome === "ok") {
    const nextVersion = typeof acknowledgedVersion === "number"
      ? acknowledgedVersion
      : state.acknowledgedVersion
    const queued = state.queued
      ? withAcknowledgedVersion(state.queued, nextVersion)
      : null
    const nextState: PersistQueueState = {
      inFlight: queued,
      queued: null,
      retry: null,
      acknowledgedVersion: nextVersion,
      savedRevision: completed.editRevision,
      conflict: null,
      closed: false,
    }
    return {
      state: nextState,
      next: queued,
      wait: {
        ok: queued == null,
        requestCompleted: true,
        outcome: "ok",
        savedRevision: completed.editRevision,
        acknowledgedVersion: nextVersion,
      },
    }
  }

  if (outcome === "stale") {
    // A stale response proves another writer advanced the draft. It does not reconcile local answers.
    // Do not adopt the remote version for automatic writes, and do not dispatch queued saves.
    const nextState: PersistQueueState = {
      inFlight: null,
      queued: null,
      retry: null,
      acknowledgedVersion: state.acknowledgedVersion,
      savedRevision: state.savedRevision,
      conflict: {
        remoteVersion: typeof acknowledgedVersion === "number" ? acknowledgedVersion : null,
      },
      closed: false,
    }
    return {
      state: nextState,
      next: null,
      wait: {
        ok: false,
        requestCompleted: false,
        outcome: "stale",
        savedRevision: state.savedRevision,
        acknowledgedVersion: state.acknowledgedVersion,
      },
    }
  }

  if (outcome === "invalid") {
    const queued = state.queued
      ? withAcknowledgedVersion(state.queued, state.acknowledgedVersion)
      : null
    const nextState: PersistQueueState = {
      inFlight: queued,
      queued: null,
      retry: null,
      acknowledgedVersion: state.acknowledgedVersion,
      savedRevision: state.savedRevision,
      conflict: null,
      closed: false,
    }
    return {
      state: nextState,
      next: queued,
      wait: {
        ok: false,
        requestCompleted: false,
        outcome: "invalid",
        savedRevision: state.savedRevision,
        acknowledgedVersion: state.acknowledgedVersion,
      },
    }
  }

  // Uncertain failure: park the exact request for idempotent replay.
  // Unauthenticated fail-closes: drop queued and retry, and refuse later writes.
  const closed = outcome === "unauthenticated"
  const nextState: PersistQueueState = {
    inFlight: null,
    queued: closed ? null : state.queued,
    retry: closed ? null : {
      ...completed,
      idempotencyKey: completed.idempotencyKey,
      version: completed.version,
      answers: completed.answers,
      uncertainty: completed.uncertainty,
      locationOverrides: completed.locationOverrides,
      operation: completed.operation,
      step: completed.step,
      editRevision: completed.editRevision,
    },
    acknowledgedVersion: state.acknowledgedVersion,
    savedRevision: state.savedRevision,
    conflict: null,
    closed,
  }
  return {
    state: nextState,
    next: null,
    wait: {
      ok: false,
      requestCompleted: false,
      outcome,
      savedRevision: state.savedRevision,
      acknowledgedVersion: state.acknowledgedVersion,
    },
  }
}

export function retryPersist(state: PersistQueueState): { state: PersistQueueState; start: PersistSnapshot | null } {
  if (state.closed || writesBlockedByConflict(state) || !state.retry || state.inFlight) {
    return { state, start: null }
  }
  return {
    state: {
      ...state,
      inFlight: state.retry,
    },
    start: state.retry,
  }
}

/**
 * Explicit customer choice to overwrite the remote draft with local answers.
 * Adopts the remote version as the next expectedVersion so the write can succeed.
 */
export function resolveStaleConflictForOverwrite(state: PersistQueueState): PersistQueueState {
  if (!state.conflict) return state
  const remote = state.conflict.remoteVersion
  return {
    ...state,
    conflict: null,
    queued: null,
    retry: null,
    inFlight: null,
    closed: false,
    acknowledgedVersion: typeof remote === "number" ? remote : state.acknowledgedVersion,
  }
}

/** Clear the conflict block after the customer reloads the saved questionnaire. */
export function clearStaleConflict(state: PersistQueueState): PersistQueueState {
  if (!state.conflict) return state
  return {
    ...state,
    conflict: null,
    queued: null,
    retry: null,
    inFlight: null,
  }
}

export function shouldClearDirtyAfterSave(
  savedRevision: number,
  currentRevision: number,
  hasOutstandingWork: boolean,
): boolean {
  return !hasOutstandingWork && savedRevision >= currentRevision
}

export function hasOutstandingPersistWork(state: PersistQueueState) {
  return Boolean(state.inFlight || state.queued || state.retry || state.conflict)
}

/**
 * Whether the form may clear dirty state / navigate after a persist attempt.
 * Compares against the live edit revision so newer unsaved edits are never discarded.
 */
export function canSettlePersistSuccess(
  state: PersistQueueState,
  requestCompleted: boolean,
  currentEditRevision: number,
): boolean {
  return requestCompleted
    && !hasOutstandingPersistWork(state)
    && state.savedRevision >= currentEditRevision
}

/** Testable controller used by the questionnaire form. */
export function createQuestionnairePersistController(options: {
  send: (snapshot: PersistSnapshot) => Promise<PersistSendResult>
  initialVersion?: number
}) {
  let state = createPersistQueueState(options.initialVersion ?? 0)
  const completedKeys = new Set<string>()
  const waiters = new Set<(result: PersistWaitResult) => void>()

  const notify = (result: PersistWaitResult) => {
    const pending = [...waiters]
    waiters.clear()
    for (const resolve of pending) resolve(result)
  }

  const waitUntilSettled = () => new Promise<PersistWaitResult>(resolve => {
    if (!state.inFlight) {
      resolve({
        ok: false,
        requestCompleted: false,
        outcome: state.closed ? "unauthenticated" : state.conflict ? "stale" : state.retry ? "failed" : "idle",
        savedRevision: state.savedRevision,
        acknowledgedVersion: state.acknowledgedVersion,
      })
      return
    }
    waiters.add(resolve)
  })

  const resultFor = (snapshot: PersistSnapshot, waited: PersistWaitResult): PersistWaitResult => {
    const requestCompleted = completedKeys.has(snapshot.idempotencyKey)
    return {
      ...waited,
      requestCompleted,
      ok: requestCompleted
        && state.retry == null
        && state.conflict == null
        && !state.inFlight
        && (!state.queued || state.queued.editRevision < snapshot.editRevision),
      acknowledgedVersion: state.acknowledgedVersion,
      savedRevision: state.savedRevision,
    }
  }

  const drain = async (seed: PersistSnapshot | null) => {
    let current = seed
    let lastWait: PersistWaitResult = {
      ok: true,
      requestCompleted: false,
      outcome: "idle",
      savedRevision: state.savedRevision,
      acknowledgedVersion: state.acknowledgedVersion,
    }
    while (current) {
      const result = await options.send(current)
      const finished = completePersist(
        state,
        current,
        result.outcome,
        typeof result.recordVersion === "number" ? result.recordVersion : undefined,
      )
      state = finished.state
      lastWait = finished.wait
      if (result.outcome === "ok") {
        completedKeys.add(current.idempotencyKey)
      }
      if (result.outcome === "stale" || result.outcome === "unauthenticated" || state.closed) {
        notify(finished.wait)
        return finished.wait
      }
      if (result.outcome !== "ok" && isUncertainPersistOutcome(result.outcome)) {
        notify(finished.wait)
        return finished.wait
      }
      if (result.outcome === "invalid") {
        current = finished.next
        if (!current) {
          notify(finished.wait)
          return finished.wait
        }
        continue
      }
      current = finished.next
      if (!current) {
        const done: PersistWaitResult = {
          ok: true,
          requestCompleted: true,
          outcome: "ok",
          savedRevision: state.savedRevision,
          acknowledgedVersion: state.acknowledgedVersion,
        }
        notify(done)
        return done
      }
    }
    notify(lastWait)
    return lastWait
  }

  return {
    getState: () => state,
    acknowledgedVersion: () => state.acknowledgedVersion,
    writesBlocked: () => writesBlockedByConflict(state),
    closed: () => state.closed,
    hasCompleted: (idempotencyKey: string) => completedKeys.has(idempotencyKey),
    resolveConflictForOverwrite() {
      state = resolveStaleConflictForOverwrite(state)
      return state
    },
    clearConflict() {
      state = clearStaleConflict(state)
      return state
    },
    async persist(snapshot: PersistSnapshot): Promise<PersistWaitResult> {
      if (state.closed) {
        return {
          ok: false,
          requestCompleted: false,
          outcome: "unauthenticated",
          savedRevision: state.savedRevision,
          acknowledgedVersion: state.acknowledgedVersion,
        }
      }
      if (writesBlockedByConflict(state)) {
        return {
          ok: false,
          requestCompleted: false,
          outcome: "stale",
          savedRevision: state.savedRevision,
          acknowledgedVersion: state.acknowledgedVersion,
        }
      }
      const enqueued = enqueuePersist(state, snapshot)
      state = enqueued.state
      const waited = enqueued.start
        ? await drain(enqueued.start)
        : await waitUntilSettled()
      return resultFor(snapshot, waited)
    },
    async retry(): Promise<PersistWaitResult> {
      if (state.closed) {
        return {
          ok: false,
          requestCompleted: false,
          outcome: "unauthenticated",
          savedRevision: state.savedRevision,
          acknowledgedVersion: state.acknowledgedVersion,
        }
      }
      if (writesBlockedByConflict(state)) {
        return {
          ok: false,
          requestCompleted: false,
          outcome: "stale",
          savedRevision: state.savedRevision,
          acknowledgedVersion: state.acknowledgedVersion,
        }
      }
      const parked = state.retry
      if (!parked) {
        return {
          ok: false,
          requestCompleted: false,
          outcome: "failed",
          savedRevision: state.savedRevision,
          acknowledgedVersion: state.acknowledgedVersion,
        }
      }
      const restarted = retryPersist(state)
      state = restarted.state
      if (!restarted.start) {
        return {
          ok: false,
          requestCompleted: false,
          outcome: "failed",
          savedRevision: state.savedRevision,
          acknowledgedVersion: state.acknowledgedVersion,
        }
      }
      const waited = await drain(restarted.start)
      return resultFor(parked, waited)
    },
  }
}

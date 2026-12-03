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

export type PersistOutcome = "ok" | "failed" | "stale" | "unauthenticated"

export type PersistSendResult = {
  outcome: PersistOutcome
  recordVersion?: number
  draftStatus?: "draft" | "submitted"
  submittedAt?: string | null
  message?: string
}

export type PersistQueueState = {
  inFlight: PersistSnapshot | null
  /** Newer work waiting until the in-flight request succeeds. */
  queued: PersistSnapshot | null
  /** Uncertain/failed request that must be retried with the same key and body. */
  retry: PersistSnapshot | null
  /** Latest successfully acknowledged database record_version. */
  acknowledgedVersion: number
  savedRevision: number
}

export type PersistWaitResult = {
  ok: boolean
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
  }
}

function sameRetryTarget(left: PersistSnapshot, right: PersistSnapshot) {
  return left.editRevision === right.editRevision && left.operation === right.operation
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
  // Uncertain prior request must be resolved before new edits are dispatched.
  if (state.retry && !state.inFlight) {
    if (sameRetryTarget(state.retry, snapshot)) {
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
        // Keep the immutable key of an already-queued same revision; otherwise take the new key.
        idempotencyKey: state.queued && sameRetryTarget(state.queued, snapshot)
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
 * On failure/uncertainty, the exact request is parked in `retry` for idempotent replay.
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
    }
    return {
      state: nextState,
      next: queued,
      wait: {
        ok: queued == null,
        outcome: "ok",
        savedRevision: completed.editRevision,
        acknowledgedVersion: nextVersion,
      },
    }
  }

  // Keep newer queued edits, but do not dispatch them until the uncertain request is resolved.
  const nextState: PersistQueueState = {
    inFlight: null,
    queued: state.queued,
    retry: {
      ...completed,
      idempotencyKey: completed.idempotencyKey,
      version: completed.version,
      answers: completed.answers,
      uncertainty: completed.uncertainty,
      locationOverrides: completed.locationOverrides,
      operation: completed.operation,
      step: completed.step,
    },
    acknowledgedVersion: state.acknowledgedVersion,
    savedRevision: state.savedRevision,
  }
  return {
    state: nextState,
    next: null,
    wait: {
      ok: false,
      outcome,
      savedRevision: state.savedRevision,
      acknowledgedVersion: state.acknowledgedVersion,
    },
  }
}

export function retryPersist(state: PersistQueueState): { state: PersistQueueState; start: PersistSnapshot | null } {
  if (!state.retry || state.inFlight) {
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

export function shouldClearDirtyAfterSave(
  savedRevision: number,
  currentRevision: number,
  hasOutstandingWork: boolean,
): boolean {
  return !hasOutstandingWork && savedRevision === currentRevision
}

export function hasOutstandingPersistWork(state: PersistQueueState) {
  return Boolean(state.inFlight || state.queued || state.retry)
}

function settledOk(state: PersistQueueState, targetRevision: number): boolean {
  return state.retry == null
    && !state.inFlight
    && state.savedRevision >= targetRevision
    && (!state.queued || state.queued.editRevision < targetRevision)
}

/** Testable controller used by the questionnaire form. */
export function createQuestionnairePersistController(options: {
  send: (snapshot: PersistSnapshot) => Promise<PersistSendResult>
  initialVersion?: number
}) {
  let state = createPersistQueueState(options.initialVersion ?? 0)
  const waiters = new Set<(result: PersistWaitResult) => void>()

  const notify = (result: PersistWaitResult) => {
    const pending = [...waiters]
    waiters.clear()
    for (const resolve of pending) resolve(result)
  }

  const waitUntilSettled = () => new Promise<PersistWaitResult>(resolve => {
    if (!state.inFlight) {
      resolve({
        ok: settledOk(state, state.savedRevision),
        outcome: state.retry ? "failed" : "idle",
        savedRevision: state.savedRevision,
        acknowledgedVersion: state.acknowledgedVersion,
      })
      return
    }
    waiters.add(resolve)
  })

  const drain = async (seed: PersistSnapshot | null) => {
    let current = seed
    let lastWait: PersistWaitResult = {
      ok: true,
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
      if (result.outcome !== "ok") {
        // Always resolve waiters on failure so navigation/help/submit never hang.
        notify(finished.wait)
        return finished.wait
      }
      current = finished.next
      if (!current) {
        const done: PersistWaitResult = {
          ok: true,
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
    async persist(snapshot: PersistSnapshot): Promise<PersistWaitResult> {
      // Enqueue synchronously so edits during an in-flight save join the queue and
      // receive the acknowledged version when that save completes.
      const enqueued = enqueuePersist(state, snapshot)
      state = enqueued.state
      const waited = enqueued.start
        ? await drain(enqueued.start)
        : await waitUntilSettled()
      return {
        ...waited,
        ok: settledOk(state, snapshot.editRevision),
        acknowledgedVersion: state.acknowledgedVersion,
        savedRevision: state.savedRevision,
      }
    },
    async retry(): Promise<PersistWaitResult> {
      const targetRevision = state.retry?.editRevision ?? state.savedRevision
      const restarted = retryPersist(state)
      state = restarted.state
      if (!restarted.start) {
        return {
          ok: false,
          outcome: "failed",
          savedRevision: state.savedRevision,
          acknowledgedVersion: state.acknowledgedVersion,
        }
      }
      const waited = await drain(restarted.start)
      return {
        ...waited,
        ok: settledOk(state, targetRevision),
        acknowledgedVersion: state.acknowledgedVersion,
        savedRevision: state.savedRevision,
      }
    },
  }
}

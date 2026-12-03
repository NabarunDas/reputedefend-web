import { describe, expect, it } from "vitest"
import {
  completePersist,
  createPersistQueueState,
  enqueuePersist,
  shouldClearDirtyAfterSave,
  type PersistSnapshot,
} from "./questionnaire-persist"
import { emptyQuestionnaireAnswers } from "./questionnaire-types"

function snap(partial: Partial<PersistSnapshot> & Pick<PersistSnapshot, "editRevision" | "idempotencyKey">): PersistSnapshot {
  return {
    version: 1,
    step: "business",
    answers: emptyQuestionnaireAnswers(),
    uncertainty: {},
    locationOverrides: [],
    operation: "save",
    ...partial,
  }
}

describe("questionnaire persist queue", () => {
  it("serialises saves and only clears dirty when the latest revision is saved", () => {
    let state = createPersistQueueState()
    const first = snap({ editRevision: 1, idempotencyKey: "11111111-1111-4111-8111-111111111111" })
    const second = snap({ editRevision: 2, idempotencyKey: "22222222-2222-4222-8222-222222222222" })

    const started = enqueuePersist(state, first)
    state = started.state
    expect(started.start?.editRevision).toBe(1)

    const queued = enqueuePersist(state, second)
    state = queued.state
    expect(queued.start).toBeNull()
    expect(state.queued?.editRevision).toBe(2)

    const afterFirst = completePersist(state, first, "ok")
    state = afterFirst.state
    expect(afterFirst.clearDirty).toBe(false)
    expect(state.inFlight?.editRevision).toBe(2)
    expect(shouldClearDirtyAfterSave(state.savedRevision, 2, Boolean(state.inFlight || state.queued))).toBe(false)

    const afterSecond = completePersist(state, state.inFlight!, "ok")
    state = afterSecond.state
    expect(state.savedRevision).toBe(2)
    expect(shouldClearDirtyAfterSave(state.savedRevision, 2, Boolean(state.inFlight || state.queued))).toBe(true)
  })

  it("keeps a stable idempotency key when retrying the same queued revision", () => {
    let state = createPersistQueueState()
    const first = snap({ editRevision: 1, idempotencyKey: "11111111-1111-4111-8111-111111111111" })
    state = enqueuePersist(state, first).state
    const failed = completePersist(state, first, "failed")
    state = failed.state
    expect(state.queued?.idempotencyKey).toBe(first.idempotencyKey)

    const retry = snap({ editRevision: 1, idempotencyKey: "33333333-3333-4333-8333-333333333333" })
    // Re-queue while idle uses the new key; keep explicit key reuse in the form for retries.
    const restarted = enqueuePersist(state, {
      ...retry,
      idempotencyKey: state.activeKey ?? retry.idempotencyKey,
    })
    expect(restarted.start?.idempotencyKey).toBe(first.idempotencyKey)
  })
})

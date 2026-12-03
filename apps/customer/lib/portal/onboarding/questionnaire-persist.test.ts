import { describe, expect, it, vi } from "vitest"
import {
  completePersist,
  createPersistQueueState,
  createQuestionnairePersistController,
  enqueuePersist,
  hasOutstandingPersistWork,
  retryPersist,
  shouldClearDirtyAfterSave,
  type PersistSendResult,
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
  it("rewrites queued saves to the latest acknowledged version", () => {
    let state = createPersistQueueState(1)
    const first = snap({ editRevision: 1, version: 1, idempotencyKey: "11111111-1111-4111-8111-111111111111" })
    const second = snap({ editRevision: 2, version: 1, idempotencyKey: "22222222-2222-4222-8222-222222222222" })

    state = enqueuePersist(state, first).state
    state = enqueuePersist(state, second).state
    expect(state.queued?.version).toBe(1)

    const afterFirst = completePersist(state, first, "ok", 2)
    state = afterFirst.state
    expect(afterFirst.next?.version).toBe(2)
    expect(state.inFlight?.version).toBe(2)
    expect(state.acknowledgedVersion).toBe(2)
    expect(shouldClearDirtyAfterSave(state.savedRevision, 2, hasOutstandingPersistWork(state))).toBe(false)

    const afterSecond = completePersist(state, state.inFlight!, "ok", 3)
    state = afterSecond.state
    expect(state.savedRevision).toBe(2)
    expect(state.acknowledgedVersion).toBe(3)
    expect(shouldClearDirtyAfterSave(state.savedRevision, 2, hasOutstandingPersistWork(state))).toBe(true)
  })

  it("parks the exact failed request for idempotent retry", () => {
    let state = createPersistQueueState(4)
    const first = snap({
      editRevision: 1,
      version: 4,
      idempotencyKey: "11111111-1111-4111-8111-111111111111",
      answers: { ...emptyQuestionnaireAnswers(), business: { ...emptyQuestionnaireAnswers().business, tradingName: "Alpha" } },
    })
    state = enqueuePersist(state, first).state
    const failed = completePersist(state, first, "failed")
    state = failed.state
    expect(state.retry?.idempotencyKey).toBe(first.idempotencyKey)
    expect(state.retry?.version).toBe(4)
    expect(state.retry?.answers.business.tradingName).toBe("Alpha")
    expect(failed.wait.ok).toBe(false)

    const newer = snap({ editRevision: 2, version: 4, idempotencyKey: "22222222-2222-4222-8222-222222222222" })
    const queuedBehindRetry = enqueuePersist(state, newer)
    state = queuedBehindRetry.state
    expect(queuedBehindRetry.start?.idempotencyKey).toBe(first.idempotencyKey)
    expect(queuedBehindRetry.start?.version).toBe(4)
    expect(state.queued?.editRevision).toBe(2)

    // Explicit retry while idle also replays the parked request unchanged.
    state = completePersist(state, first, "failed").state
    const restarted = retryPersist(state)
    expect(restarted.start?.idempotencyKey).toBe(first.idempotencyKey)
    expect(restarted.start?.version).toBe(4)
  })
})

describe("questionnaire persist controller integration", () => {
  it("uses the latest acknowledged version for a save queued during an in-flight autosave", async () => {
    let resolveFirst!: (result: PersistSendResult) => void
    const send = vi.fn(async (snapshot: PersistSnapshot): Promise<PersistSendResult> => {
      if (snapshot.editRevision === 1) {
        return new Promise(resolve => {
          resolveFirst = resolve
        })
      }
      return { outcome: "ok", recordVersion: snapshot.version + 1 }
    })
    const controller = createQuestionnairePersistController({ send, initialVersion: 1 })

    const firstPromise = controller.persist(snap({
      editRevision: 1,
      version: controller.acknowledgedVersion(),
      idempotencyKey: "11111111-1111-4111-8111-111111111111",
    }))
    const second = snap({
      editRevision: 2,
      version: controller.acknowledgedVersion(),
      idempotencyKey: "22222222-2222-4222-8222-222222222222",
      answers: { ...emptyQuestionnaireAnswers(), business: { ...emptyQuestionnaireAnswers().business, tradingName: "Edited" } },
    })
    const secondPromise = controller.persist(second)

    expect(controller.getState().queued?.editRevision).toBe(2)
    resolveFirst({ outcome: "ok", recordVersion: 2 })

    const [firstResult, secondResult] = await Promise.all([firstPromise, secondPromise])
    expect(firstResult.ok).toBe(true)
    expect(secondResult.ok).toBe(true)
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1]?.[0].version).toBe(2)
    expect(send.mock.calls[1]?.[0].idempotencyKey).toBe(second.idempotencyKey)
    expect(controller.acknowledgedVersion()).toBe(3)
  })

  it("resolves navigation waiters when a save fails and keeps answers for retry", async () => {
    const key = "33333333-3333-4333-8333-333333333333"
    const send = vi.fn(async (_snapshot: PersistSnapshot): Promise<PersistSendResult> => (
      { outcome: "failed", message: "network" }
    ))
    const controller = createQuestionnairePersistController({ send, initialVersion: 1 })
    const snapshot = snap({ editRevision: 3, version: 1, idempotencyKey: key })

    const result = await controller.persist(snapshot)
    expect(result.ok).toBe(false)
    expect(result.outcome).toBe("failed")
    expect(controller.getState().retry?.idempotencyKey).toBe(key)
    expect(hasOutstandingPersistWork(controller.getState())).toBe(true)

    send.mockImplementation(async (retrySnap: PersistSnapshot): Promise<PersistSendResult> => {
      expect(retrySnap.idempotencyKey).toBe(key)
      expect(retrySnap.version).toBe(1)
      return { outcome: "ok", recordVersion: 2 }
    })
    const retried = await controller.retry()
    expect(retried.ok).toBe(true)
    expect(controller.acknowledgedVersion()).toBe(2)
    expect(controller.getState().retry).toBeNull()
  })

  it("retries the same key and body after a lost response that already committed", async () => {
    const key = "44444444-4444-4444-8444-444444444444"
    let attempts = 0
    const send = vi.fn(async (snapshot: PersistSnapshot): Promise<PersistSendResult> => {
      attempts += 1
      expect(snapshot.idempotencyKey).toBe(key)
      expect(snapshot.version).toBe(5)
      if (attempts === 1) return { outcome: "failed" }
      return { outcome: "ok", recordVersion: 6, draftStatus: "draft" }
    })
    const controller = createQuestionnairePersistController({ send, initialVersion: 5 })
    const snapshot = snap({ editRevision: 1, version: 5, idempotencyKey: key })
    expect((await controller.persist(snapshot)).ok).toBe(false)
    expect((await controller.retry()).ok).toBe(true)
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[0]?.[0]).toMatchObject(send.mock.calls[1]?.[0] as PersistSnapshot)
  })

  it("resolves uncertain earlier requests before dispatching later edits", async () => {
    const firstKey = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const secondKey = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    let firstAttempts = 0
    const send = vi.fn(async (snapshot: PersistSnapshot): Promise<PersistSendResult> => {
      if (snapshot.idempotencyKey === firstKey) {
        firstAttempts += 1
        if (firstAttempts === 1) return { outcome: "failed" }
        return { outcome: "ok", recordVersion: 2 }
      }
      expect(snapshot.version).toBe(2)
      return { outcome: "ok", recordVersion: 3 }
    })
    const controller = createQuestionnairePersistController({ send, initialVersion: 1 })
    const first = snap({ editRevision: 1, version: 1, idempotencyKey: firstKey })
    expect((await controller.persist(first)).ok).toBe(false)

    const secondResult = await controller.persist(snap({
      editRevision: 2,
      version: 1,
      idempotencyKey: secondKey,
    }))
    expect(secondResult.ok).toBe(true)
    expect(send.mock.calls.map(call => call[0].idempotencyKey)).toEqual([firstKey, firstKey, secondKey])
    expect(send.mock.calls[2]?.[0].version).toBe(2)
  })

  it("treats session expiry as a definite failure with a retryable original request", async () => {
    const send = vi.fn(async (): Promise<PersistSendResult> => ({ outcome: "unauthenticated" }))
    const controller = createQuestionnairePersistController({ send, initialVersion: 2 })
    const snapshot = snap({
      editRevision: 4,
      version: 2,
      idempotencyKey: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      answers: { ...emptyQuestionnaireAnswers(), business: { ...emptyQuestionnaireAnswers().business, description: "Keep me" } },
    })
    const result = await controller.persist(snapshot)
    expect(result.ok).toBe(false)
    expect(result.outcome).toBe("unauthenticated")
    expect(controller.getState().retry?.answers.business.description).toBe("Keep me")
  })

  it("lets help wait settle when an autosave is already pending", async () => {
    let resolveAutosave!: (result: PersistSendResult) => void
    const send = vi.fn(async (snapshot: PersistSnapshot): Promise<PersistSendResult> => {
      if (snapshot.editRevision === 1) {
        return new Promise(resolve => {
          resolveAutosave = resolve
        })
      }
      return { outcome: "ok", recordVersion: snapshot.version + 1 }
    })
    const controller = createQuestionnairePersistController({ send, initialVersion: 1 })

    const autosave = controller.persist(snap({
      editRevision: 1,
      version: 1,
      operation: "save",
      idempotencyKey: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    }))
    const help = controller.persist(snap({
      editRevision: 2,
      version: 1,
      operation: "save",
      step: "hours",
      idempotencyKey: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    }))
    resolveAutosave({ outcome: "ok", recordVersion: 2 })
    expect((await help).ok).toBe(true)
    expect((await autosave).ok).toBe(true)
    expect(send.mock.calls[1]?.[0].version).toBe(2)
  })

  it("lets submit wait settle when an autosave is already pending", async () => {
    let resolveAutosave!: (result: PersistSendResult) => void
    const send = vi.fn(async (snapshot: PersistSnapshot): Promise<PersistSendResult> => {
      if (snapshot.editRevision === 1) {
        return new Promise(resolve => {
          resolveAutosave = resolve
        })
      }
      return {
        outcome: "ok",
        recordVersion: snapshot.version + 1,
        draftStatus: snapshot.operation === "submit" ? "submitted" : "draft",
      }
    })
    const controller = createQuestionnairePersistController({ send, initialVersion: 1 })

    const autosave = controller.persist(snap({
      editRevision: 1,
      version: 1,
      operation: "save",
      idempotencyKey: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    }))
    const submit = controller.persist(snap({
      editRevision: 2,
      version: 1,
      operation: "submit",
      step: "review",
      idempotencyKey: "99999999-9999-4999-8999-999999999999",
    }))
    resolveAutosave({ outcome: "ok", recordVersion: 2 })
    expect((await submit).ok).toBe(true)
    expect((await autosave).ok).toBe(true)
    expect(send.mock.calls.at(-1)?.[0].operation).toBe("submit")
    expect(send.mock.calls.at(-1)?.[0].version).toBe(2)
  })

  it("does not hang when a failed snapshot remains parked for retry", async () => {
    const send = vi.fn(async (): Promise<PersistSendResult> => ({ outcome: "failed" }))
    const controller = createQuestionnairePersistController({ send, initialVersion: 1 })
    const first = controller.persist(snap({ editRevision: 1, version: 1, idempotencyKey: "12121212-1212-4121-8121-121212121212" }))
    const second = controller.persist(snap({ editRevision: 2, version: 1, idempotencyKey: "13131313-1313-4131-8131-131313131313" }))
    await expect(first).resolves.toMatchObject({ ok: false })
    await expect(second).resolves.toMatchObject({ ok: false })
  })
})

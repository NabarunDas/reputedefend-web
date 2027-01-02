import { describe, expect, it, vi } from "vitest"
import {
  canSettlePersistSuccess,
  completePersist,
  createPersistQueueState,
  createQuestionnairePersistController,
  enqueuePersist,
  hasOutstandingPersistWork,
  retryPersist,
  sameRequestIdentity,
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

  it("matches retry identity by revision, operation, and destination step", () => {
    const saveBusiness = snap({
      editRevision: 3,
      step: "business",
      operation: "save",
      idempotencyKey: "11111111-1111-4111-8111-111111111111",
    })
    const saveHours = snap({
      editRevision: 3,
      step: "hours",
      operation: "save",
      idempotencyKey: "22222222-2222-4222-8222-222222222222",
    })
    const submit = snap({
      editRevision: 3,
      step: "review",
      operation: "submit",
      idempotencyKey: "33333333-3333-4333-8333-333333333333",
    })
    expect(sameRequestIdentity(saveBusiness, saveHours)).toBe(false)
    expect(sameRequestIdentity(saveBusiness, submit)).toBe(false)
    expect(sameRequestIdentity(saveBusiness, { ...saveBusiness, idempotencyKey: "99999999-9999-4999-8999-999999999999" })).toBe(true)

    let state = createPersistQueueState(1)
    state = enqueuePersist(state, saveBusiness).state
    state = completePersist(state, saveBusiness, "failed").state
    const hoursQueued = enqueuePersist(state, saveHours)
    expect(hoursQueued.start?.idempotencyKey).toBe(saveBusiness.idempotencyKey)
    expect(hoursQueued.state.queued?.step).toBe("hours")
    expect(hoursQueued.state.queued?.idempotencyKey).toBe(saveHours.idempotencyKey)
  })

  it("parks uncertain failures for idempotent retry and blocks writes on stale conflicts", () => {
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

    state = completePersist({ ...state, inFlight: first, retry: null, conflict: null }, first, "invalid").state
    expect(state.retry).toBeNull()

    state = enqueuePersist(createPersistQueueState(4), first).state
    state = enqueuePersist(state, snap({
      editRevision: 2,
      version: 4,
      idempotencyKey: "22222222-2222-4222-8222-222222222222",
    })).state
    const stale = completePersist(state, first, "stale", 9)
    expect(stale.state.retry).toBeNull()
    expect(stale.state.queued).toBeNull()
    expect(stale.next).toBeNull()
    expect(stale.state.acknowledgedVersion).toBe(4)
    expect(stale.state.conflict).toEqual({ remoteVersion: 9 })
    expect(enqueuePersist(stale.state, snap({
      editRevision: 3,
      idempotencyKey: "33333333-3333-4333-8333-333333333333",
    })).start).toBeNull()

    state = enqueuePersist(createPersistQueueState(4), first).state
    state = completePersist(state, first, "failed").state
    const restarted = retryPersist(state)
    expect(restarted.start?.idempotencyKey).toBe(first.idempotencyKey)
  })

  it("does not clear dirty when the live edit revision is newer than the saved revision", () => {
    const state = createPersistQueueState(2)
    state.savedRevision = 4
    expect(canSettlePersistSuccess(state, true, 4)).toBe(true)
    expect(canSettlePersistSuccess(state, true, 5)).toBe(false)
    expect(canSettlePersistSuccess({ ...state, retry: snap({ editRevision: 4, idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }) }, true, 4)).toBe(false)
  })

  it("drops a queued write on unauthenticated so it cannot drain during the hold", () => {
    let state = createPersistQueueState(1)
    const first = snap({ editRevision: 1, version: 1, idempotencyKey: "11111111-1111-4111-8111-111111111111" })
    const queued = snap({ editRevision: 2, version: 1, idempotencyKey: "22222222-2222-4222-8222-222222222222" })
    state = enqueuePersist(state, first).state
    state = enqueuePersist(state, queued).state
    const finished = completePersist(state, first, "unauthenticated")
    expect(finished.next).toBeNull()
    expect(finished.state.queued).toBeNull()
    expect(finished.state.retry?.idempotencyKey).toBe(first.idempotencyKey)
    expect(finished.state.retry?.version).toBe(1)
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
    expect(firstResult.requestCompleted).toBe(true)
    expect(secondResult.requestCompleted).toBe(true)
    expect(send.mock.calls[1]?.[0].version).toBe(2)
  })

  it("does not report navigation success when only an earlier save with the same revision completed", async () => {
    let resolveSave!: (result: PersistSendResult) => void
    const send = vi.fn(async (snapshot: PersistSnapshot): Promise<PersistSendResult> => {
      if (snapshot.step === "business") {
        return new Promise(resolve => {
          resolveSave = resolve
        })
      }
      return { outcome: "failed" }
    })
    const controller = createQuestionnairePersistController({ send, initialVersion: 1 })
    const saveKey = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const navKey = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"

    const savePromise = controller.persist(snap({
      editRevision: 3,
      step: "business",
      operation: "save",
      idempotencyKey: saveKey,
    }))
    const navPromise = controller.persist(snap({
      editRevision: 3,
      step: "hours",
      operation: "save",
      idempotencyKey: navKey,
    }))

    resolveSave({ outcome: "ok", recordVersion: 2 })
    const [saveResult, navResult] = await Promise.all([savePromise, navPromise])
    expect(saveResult.requestCompleted).toBe(true)
    expect(navResult.requestCompleted).toBe(false)
    expect(navResult.ok).toBe(false)
    expect(controller.hasCompleted(saveKey)).toBe(true)
    expect(controller.hasCompleted(navKey)).toBe(false)
  })

  it("retries uncertain failures with the same key and recovers definitive failures with a fresh request", async () => {
    const key = "44444444-4444-4444-8444-444444444444"
    let attempts = 0
    const send = vi.fn(async (snapshot: PersistSnapshot): Promise<PersistSendResult> => {
      attempts += 1
      if (attempts === 1) {
        expect(snapshot.idempotencyKey).toBe(key)
        return { outcome: "failed" }
      }
      if (attempts === 2) {
        expect(snapshot.idempotencyKey).toBe(key)
        return { outcome: "ok", recordVersion: 6 }
      }
      return { outcome: "invalid" }
    })
    const controller = createQuestionnairePersistController({ send, initialVersion: 5 })
    const snapshot = snap({ editRevision: 1, version: 5, idempotencyKey: key })
    expect((await controller.persist(snapshot)).requestCompleted).toBe(false)
    expect((await controller.retry()).requestCompleted).toBe(true)

    const rejected = snap({ editRevision: 2, version: 6, idempotencyKey: "55555555-5555-4555-8555-555555555555" })
    expect((await controller.persist(rejected)).outcome).toBe("invalid")
    expect(controller.getState().retry).toBeNull()
    expect(controller.acknowledgedVersion()).toBe(6)

    send.mockImplementation(async (snapshot: PersistSnapshot): Promise<PersistSendResult> => {
      expect(snapshot.idempotencyKey).not.toBe(rejected.idempotencyKey)
      return { outcome: "ok", recordVersion: 7 }
    })
    const recovered = await controller.persist(snap({
      editRevision: 2,
      version: 6,
      idempotencyKey: "66666666-6666-4666-8666-666666666666",
    }))
    expect(recovered.requestCompleted).toBe(true)
  })

  it("pauses automatic writes on stale without adopting the remote version for overwrite", async () => {
    const send = vi.fn(async (): Promise<PersistSendResult> => (
      { outcome: "stale", recordVersion: 12 }
    ))
    const controller = createQuestionnairePersistController({ send, initialVersion: 3 })
    const first = snap({
      editRevision: 1,
      version: 3,
      idempotencyKey: "77777777-7777-4777-8777-777777777777",
      answers: { ...emptyQuestionnaireAnswers(), business: { ...emptyQuestionnaireAnswers().business, tradingName: "Local device" } },
    })
    const queued = snap({
      editRevision: 2,
      version: 3,
      idempotencyKey: "88888888-8888-4888-8888-888888888888",
      answers: { ...emptyQuestionnaireAnswers(), business: { ...emptyQuestionnaireAnswers().business, tradingName: "Would overwrite" } },
    })
    const firstPromise = controller.persist(first)
    const queuedPromise = controller.persist(queued)
    const [firstResult, queuedResult] = await Promise.all([firstPromise, queuedPromise])
    expect(firstResult.outcome).toBe("stale")
    expect(queuedResult.outcome).toBe("stale")
    expect(queuedResult.requestCompleted).toBe(false)
    expect(controller.getState().retry).toBeNull()
    expect(controller.getState().queued).toBeNull()
    expect(controller.acknowledgedVersion()).toBe(3)
    expect(controller.writesBlocked()).toBe(true)
    expect(send).toHaveBeenCalledTimes(1)

    send.mockClear()
    send.mockResolvedValue({ outcome: "ok", recordVersion: 13 })
    expect((await controller.persist(snap({
      editRevision: 3,
      idempotencyKey: "99999999-9999-4999-8999-999999999999",
    }))).outcome).toBe("stale")
    expect(send).not.toHaveBeenCalled()

    controller.resolveConflictForOverwrite()
    expect(controller.acknowledgedVersion()).toBe(12)
    expect(controller.writesBlocked()).toBe(false)
    const overwritten = await controller.persist(snap({
      editRevision: 3,
      idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      answers: first.answers,
    }))
    expect(overwritten.requestCompleted).toBe(true)
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      version: 12,
      answers: expect.objectContaining({
        business: expect.objectContaining({ tradingName: "Local device" }),
      }),
    }))
  })

  it("lets help and submit wait settle when an autosave is already pending", async () => {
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
      idempotencyKey: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    }))
    const submit = controller.persist(snap({
      editRevision: 2,
      version: 1,
      operation: "submit",
      step: "review",
      idempotencyKey: "99999999-9999-4999-8999-999999999999",
    }))
    resolveAutosave({ outcome: "ok", recordVersion: 2 })
    expect((await submit).requestCompleted).toBe(true)
    expect((await autosave).requestCompleted).toBe(true)
    expect(send.mock.calls.at(-1)?.[0].operation).toBe("submit")
    expect(send.mock.calls.at(-1)?.[0].version).toBe(2)
  })

  it("does not start a queued or automatic write while writes are held after 401", async () => {
    let resolveFirst!: (result: PersistSendResult) => void
    const send = vi.fn(async (snapshot: PersistSnapshot): Promise<PersistSendResult> => {
      if (snapshot.editRevision === 1 && send.mock.calls.length === 1) {
        return new Promise(resolve => {
          resolveFirst = resolve
        })
      }
      return { outcome: "ok", recordVersion: snapshot.version + 1 }
    })
    let held = false
    const controller = createQuestionnairePersistController({
      send,
      initialVersion: 1,
      writesHeld: () => held,
    })
    const firstPromise = controller.persist(snap({
      editRevision: 1,
      version: 1,
      idempotencyKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    }))
    const queuedPromise = controller.persist(snap({
      editRevision: 2,
      version: 1,
      idempotencyKey: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    }))
    held = true
    resolveFirst({ outcome: "unauthenticated" })
    const [firstResult, queuedResult] = await Promise.all([firstPromise, queuedPromise])
    expect(firstResult.outcome).toBe("unauthenticated")
    expect(queuedResult.outcome).toBe("unauthenticated")
    expect(send).toHaveBeenCalledTimes(1)
    expect(controller.getState().retry?.idempotencyKey).toBe("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
    expect((await controller.persist(snap({
      editRevision: 3,
      idempotencyKey: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    }))).outcome).toBe("unauthenticated")
    expect(send).toHaveBeenCalledTimes(1)
    expect((await controller.retry()).requestCompleted).toBe(true)
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1]?.[0].idempotencyKey).toBe("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
  })

  it("does not leave a phantom inFlight when a 200 completes while writes are held", async () => {
    let resolveFirst!: (result: PersistSendResult) => void
    const send = vi.fn(async (snapshot: PersistSnapshot): Promise<PersistSendResult> => {
      if (snapshot.editRevision === 1 && send.mock.calls.length === 1) {
        return new Promise(resolve => {
          resolveFirst = resolve
        })
      }
      return { outcome: "ok", recordVersion: snapshot.version + 1 }
    })
    let held = false
    const controller = createQuestionnairePersistController({
      send,
      initialVersion: 1,
      writesHeld: () => held,
    })
    const firstPromise = controller.persist(snap({
      editRevision: 1,
      version: 1,
      idempotencyKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    }))
    const queuedPromise = controller.persist(snap({
      editRevision: 2,
      version: 1,
      idempotencyKey: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    }))
    held = true
    resolveFirst({ outcome: "ok", recordVersion: 2 })
    await Promise.all([firstPromise, queuedPromise])
    expect(send).toHaveBeenCalledTimes(1)
    expect(controller.getState()).toMatchObject({
      inFlight: null,
      queued: null,
      retry: null,
      acknowledgedVersion: 2,
    })
    expect((await controller.persist(snap({
      editRevision: 3,
      version: 2,
      idempotencyKey: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    }), { explicit: true })).requestCompleted).toBe(true)
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1]?.[0].editRevision).toBe(3)
    expect(send.mock.calls[1]?.[0].version).toBe(2)
  })

  it("does not leave a phantom inFlight when invalid completes while writes are held", async () => {
    let resolveFirst!: (result: PersistSendResult) => void
    const send = vi.fn(async (snapshot: PersistSnapshot): Promise<PersistSendResult> => {
      if (snapshot.editRevision === 1 && send.mock.calls.length === 1) {
        return new Promise(resolve => {
          resolveFirst = resolve
        })
      }
      return { outcome: "ok", recordVersion: snapshot.version + 1 }
    })
    let held = false
    const controller = createQuestionnairePersistController({
      send,
      initialVersion: 1,
      writesHeld: () => held,
    })
    const firstPromise = controller.persist(snap({
      editRevision: 1,
      version: 1,
      idempotencyKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    }))
    const queuedPromise = controller.persist(snap({
      editRevision: 2,
      version: 1,
      idempotencyKey: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    }))
    held = true
    resolveFirst({ outcome: "invalid" })
    await Promise.all([firstPromise, queuedPromise])
    expect(send).toHaveBeenCalledTimes(1)
    expect(controller.getState().inFlight).toBeNull()
    expect(controller.getState().queued).toBeNull()
    expect((await controller.persist(snap({
      editRevision: 3,
      idempotencyKey: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    }), { explicit: true })).requestCompleted).toBe(true)
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1]?.[0].editRevision).toBe(3)
  })
})

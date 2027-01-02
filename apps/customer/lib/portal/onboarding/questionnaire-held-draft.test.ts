import { afterEach, describe, expect, it, vi } from "vitest"
import {
  QUESTIONNAIRE_AUTHORITY_PATH,
  clearHeldQuestionnaire,
  confirmHeldQuestionnaireRecovery,
  heldQuestionnaireDraft,
  markQuestionnaireSessionExpired,
  questionnaireHoldsExpiredDraft,
  questionnaireHoldsWrites,
  questionnairePathFor,
  registerDirtyQuestionnaire,
  releaseHeldQuestionnaireWrites,
  verifyHeldQuestionnaireAuthority,
} from "./questionnaire-held-draft"

const fetchMock = vi.fn()
const BINDING = "ab".repeat(32)
const REFERENCE = "VC-26-W6WUPJ"

function sessionOk() {
  const now = Date.now()
  return {
    ok: true,
    status: 200,
    json: async () => ({
      authenticatedAt: new Date(now - 60 * 60 * 1000).toISOString(),
      expiresAt: new Date(now + 7 * 60 * 60 * 1000).toISOString(),
      lastActivityAt: new Date(now).toISOString(),
      idleExpiresAt: new Date(now + 30 * 60 * 1000).toISOString(),
    }),
  }
}

afterEach(() => {
  clearHeldQuestionnaire()
  vi.unstubAllGlobals()
})

describe("held questionnaire draft registry", () => {
  it("keeps only the current document reference and parks a dirty questionnaire", () => {
    expect(heldQuestionnaireDraft()).toBeNull()
    registerDirtyQuestionnaire("not-a-ref", BINDING)
    expect(heldQuestionnaireDraft()).toBeNull()
    registerDirtyQuestionnaire(REFERENCE, BINDING)
    expect(heldQuestionnaireDraft()).toMatchObject({ reference: REFERENCE, phase: "dirty", binding: BINDING, writesHeld: false })
    expect(questionnairePathFor(REFERENCE)).toBe("/portal/onboarding/setup/VC-26-W6WUPJ/questionnaire")
    expect(markQuestionnaireSessionExpired()).toBe(true)
    expect(questionnaireHoldsExpiredDraft()).toBe(true)
    expect(questionnaireHoldsWrites()).toBe(true)
    registerDirtyQuestionnaire(REFERENCE, BINDING)
    expect(heldQuestionnaireDraft()?.phase).toBe("expired")
    clearHeldQuestionnaire()
    expect(markQuestionnaireSessionExpired()).toBe(false)
  })

  it("confirms the same selector and opaque binding and does not send a draft or identity", async () => {
    registerDirtyQuestionnaire(REFERENCE, BINDING)
    markQuestionnaireSessionExpired()
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: "ready", reference: REFERENCE }),
    })
    vi.stubGlobal("fetch", fetchMock)
    await expect(verifyHeldQuestionnaireAuthority()).resolves.toBe("ready")
    expect(fetchMock).toHaveBeenCalledWith(
      `${QUESTIONNAIRE_AUTHORITY_PATH}?selector=${REFERENCE}&binding=${BINDING}`,
      expect.objectContaining({ method: "GET", credentials: "same-origin", cache: "no-store" }),
    )
    expect(JSON.stringify(fetchMock.mock.calls[0])).not.toMatch(/tradingName|answers|draft|customerId|authUserId/)
  })

  it("treats another customer's ready response as a denial and a thrown fetch as unknown", async () => {
    registerDirtyQuestionnaire(REFERENCE, BINDING)
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ status: "ready", reference: "VC-26-AAAAAA" }),
      })
      .mockRejectedValueOnce(new TypeError("offline"))
    vi.stubGlobal("fetch", fetchMock)
    await expect(verifyHeldQuestionnaireAuthority()).resolves.toBe("denied")
    await expect(verifyHeldQuestionnaireAuthority()).resolves.toBe("unknown")
  })

  it("unlocks only after session deadlines and authority succeed, and keeps writes held", async () => {
    registerDirtyQuestionnaire(REFERENCE, BINDING)
    markQuestionnaireSessionExpired()
    fetchMock.mockImplementation(async (url: unknown) => {
      if (String(url) === "/api/portal/auth/session") return sessionOk()
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: "ready", reference: REFERENCE }),
      }
    })
    vi.stubGlobal("fetch", fetchMock)
    await expect(confirmHeldQuestionnaireRecovery()).resolves.toMatchObject({ status: "ready" })
    expect(heldQuestionnaireDraft()?.phase).toBe("unlocked")
    expect(questionnaireHoldsWrites()).toBe(true)
    releaseHeldQuestionnaireWrites()
    expect(questionnaireHoldsWrites()).toBe(false)
    expect(heldQuestionnaireDraft()?.phase).toBe("dirty")
  })

  it("checks recovery in a concealed generation and ignores a superseded in-flight result", async () => {
    registerDirtyQuestionnaire(REFERENCE, BINDING)
    markQuestionnaireSessionExpired()
    const firstGate = Promise.withResolvers<ReturnType<typeof sessionOk>>()
    fetchMock.mockImplementation((url: unknown) => {
      if (String(url) === "/api/portal/auth/session") return firstGate.promise
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ status: "ready", reference: REFERENCE }),
      })
    })
    vi.stubGlobal("fetch", fetchMock)
    const first = confirmHeldQuestionnaireRecovery()
    expect(heldQuestionnaireDraft()?.phase).toBe("checking")
    expect(heldQuestionnaireDraft()?.deadlines).toBeNull()
    expect(questionnaireHoldsExpiredDraft()).toBe(true)
    fetchMock.mockImplementation(async (url: unknown) => {
      if (String(url) === "/api/portal/auth/session") return sessionOk()
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: "ready", reference: REFERENCE }),
      }
    })
    await expect(confirmHeldQuestionnaireRecovery()).resolves.toMatchObject({ status: "ready" })
    expect(heldQuestionnaireDraft()?.phase).toBe("unlocked")
    firstGate.resolve(sessionOk())
    await expect(first).resolves.toEqual({ status: "stale" })
    expect(heldQuestionnaireDraft()?.phase).toBe("unlocked")
    expect(questionnaireHoldsWrites()).toBe(true)
  })
})

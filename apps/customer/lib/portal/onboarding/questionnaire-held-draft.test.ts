import { afterEach, describe, expect, it, vi } from "vitest"
import {
  QUESTIONNAIRE_AUTHORITY_PATH,
  clearHeldQuestionnaire,
  heldQuestionnaireDraft,
  markHeldQuestionnaireVerified,
  markQuestionnaireSessionExpired,
  questionnaireHoldsExpiredDraft,
  questionnairePathFor,
  registerDirtyQuestionnaire,
  verifyHeldQuestionnaireAuthority,
} from "./questionnaire-held-draft"

const fetchMock = vi.fn()

afterEach(() => {
  clearHeldQuestionnaire()
  vi.unstubAllGlobals()
})

describe("held questionnaire draft registry", () => {
  it("keeps only the current document reference and parks a dirty questionnaire", () => {
    expect(heldQuestionnaireDraft()).toBeNull()
    registerDirtyQuestionnaire("not-a-ref")
    expect(heldQuestionnaireDraft()).toBeNull()
    registerDirtyQuestionnaire("VC-26-W6WUPJ")
    expect(heldQuestionnaireDraft()).toEqual({ reference: "VC-26-W6WUPJ", phase: "dirty" })
    expect(questionnairePathFor("VC-26-W6WUPJ")).toBe("/portal/onboarding/setup/VC-26-W6WUPJ/questionnaire")
    expect(markQuestionnaireSessionExpired()).toBe(true)
    expect(questionnaireHoldsExpiredDraft()).toBe(true)
    registerDirtyQuestionnaire("VC-26-W6WUPJ")
    expect(heldQuestionnaireDraft()?.phase).toBe("expired")
    expect(markHeldQuestionnaireVerified()).toBe(true)
    expect(heldQuestionnaireDraft()?.phase).toBe("verified")
    expect(questionnaireHoldsExpiredDraft()).toBe(false)
    clearHeldQuestionnaire()
    expect(markQuestionnaireSessionExpired()).toBe(false)
  })

  it("confirms the same selector through the current-authority read and does not send a draft", async () => {
    registerDirtyQuestionnaire("VC-26-W6WUPJ")
    markQuestionnaireSessionExpired()
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: "ready", reference: "VC-26-W6WUPJ" }),
    })
    vi.stubGlobal("fetch", fetchMock)
    await expect(verifyHeldQuestionnaireAuthority()).resolves.toBe("ready")
    expect(fetchMock).toHaveBeenCalledWith(
      `${QUESTIONNAIRE_AUTHORITY_PATH}?selector=VC-26-W6WUPJ`,
      expect.objectContaining({ method: "GET", credentials: "same-origin", cache: "no-store" }),
    )
    expect(JSON.stringify(fetchMock.mock.calls[0]?.[1])).not.toMatch(/tradingName|answers|draft/)
  })

  it("treats another customer's ready response as a denial and a thrown fetch as unknown", async () => {
    registerDirtyQuestionnaire("VC-26-W6WUPJ")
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
})

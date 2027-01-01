import { describe, expect, it } from "vitest"
import { questionnaireSaveStatusCopy } from "./questionnaire-save-status"

describe("questionnaireSaveStatusCopy", () => {
  it("shows only the current state and drops leftover Saved. text", () => {
    expect(questionnaireSaveStatusCopy({ saveState: "saved", dirty: false, message: "Saved." })).toBe("Saved")
    expect(questionnaireSaveStatusCopy({ saveState: "idle", dirty: true, message: "Saved." })).toBe("Unsaved changes")
    expect(questionnaireSaveStatusCopy({ saveState: "saving", dirty: true, message: "Saved." })).toBe("Saving…")
    expect(questionnaireSaveStatusCopy({ saveState: "saved", dirty: false, message: "Saved" })).toBe("Saved")
  })

  it("keeps current error, conflict and reauth instructions", () => {
    expect(questionnaireSaveStatusCopy({
      saveState: "failed",
      dirty: true,
      message: "We couldn't save your answers. Please try again.",
    })).toBe("Couldn’t save — We couldn't save your answers. Please try again.")
    expect(questionnaireSaveStatusCopy({
      saveState: "stale",
      dirty: true,
      message: "This questionnaire was updated somewhere else.",
    })).toBe("Refresh needed — This questionnaire was updated somewhere else.")
    expect(questionnaireSaveStatusCopy({
      saveState: "reauth",
      dirty: true,
      message: "Your sign-in expired. Keep this page open — your answers are still here.",
    })).toBe("Sign-in needed — Your sign-in expired. Keep this page open — your answers are still here.")
  })

  it("shows submitted review copy when idle and clean", () => {
    expect(questionnaireSaveStatusCopy({
      saveState: "idle",
      dirty: false,
      message: "These answers are submitted. You can review them here without changing the saved copy.",
    })).toBe("These answers are submitted. You can review them here without changing the saved copy.")
  })

  it("does not append superseded failure or reauth copy while saving or after a confirmed save", () => {
    expect(questionnaireSaveStatusCopy({
      saveState: "saving",
      dirty: true,
      message: "Your sign-in expired. Keep this page open — your answers are still here.",
    })).toBe("Saving…")
    expect(questionnaireSaveStatusCopy({
      saveState: "saving",
      dirty: true,
      message: "We couldn't save your answers. Please try again.",
    })).toBe("Saving…")
    expect(questionnaireSaveStatusCopy({
      saveState: "saved",
      dirty: false,
      message: "Your sign-in expired. Keep this page open — your answers are still here.",
    })).toBe("Saved")
  })
})

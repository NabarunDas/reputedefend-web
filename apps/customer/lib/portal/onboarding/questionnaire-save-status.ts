export type QuestionnaireSaveState = "idle" | "saving" | "saved" | "failed" | "stale" | "reauth"

/**
 * Current save-status copy only. Leftover success text such as "Saved." is not
 * concatenated onto a later dirty or saving state.
 */
export function questionnaireSaveStatusCopy(input: {
  saveState: QuestionnaireSaveState
  dirty: boolean
  message: string | null
}): string {
  const label =
    input.saveState === "saving" ? "Saving…"
    : input.saveState === "saved" ? "Saved"
    : input.saveState === "failed" ? "Couldn’t save"
    : input.saveState === "stale" ? "Refresh needed"
    : input.saveState === "reauth" ? "Sign-in needed"
    : input.saveState === "idle" && input.dirty ? "Unsaved changes"
    : ""
  const extra = supplementarySaveMessage(input.saveState, input.message)
  if (label && extra) return `${label} — ${extra}`
  return label || extra
}

function supplementarySaveMessage(saveState: QuestionnaireSaveState, message: string | null): string {
  if (!message) return ""
  const trimmed = message.trim()
  if (!trimmed) return ""
  if (/^saved\.?$/i.test(trimmed)) return ""
  // An in-flight save is the current operation. Leftover failure/reauth/conflict copy is not.
  if (saveState === "saving") return ""
  if (saveState === "saved") {
    if (isSupersededRecoveryMessage(trimmed)) return ""
    return trimmed.replace(/^saved\.?\s*/i, "").trim()
  }
  return trimmed
}

function isSupersededRecoveryMessage(message: string): boolean {
  return /sign-in expired|couldn['’]t save|could not save|updated somewhere else|sign in in the new window|saving is paused/i.test(message)
}

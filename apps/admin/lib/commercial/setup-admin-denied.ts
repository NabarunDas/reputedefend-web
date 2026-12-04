/** Shared copy for Admin commercial setup eligibility denials. */

export function setupAdminDeniedMessage(reason: string | undefined): string {
  if (reason === "subscription") return "This subscription is not available for setup edits."
  if (reason === "onboarding") return "Setup onboarding is not available for this subscription."
  if (reason === "payment") return "Payment has not been verified for this subscription."
  if (reason === "inactive") return "This subscription is not in an eligible setup state."
  if (reason === "expired") return "This subscription period has ended."
  if (reason === "active") return "This subscription is already operational."
  if (reason === "membership") return "The customer membership is not verified."
  if (reason === "revoked") return "The customer membership has been revoked."
  if (reason === "handover") return "Setup handover is not available for this subscription."
  return "This subscription is not available for setup."
}

export function parseDeniedStatus(value: unknown): { status: "denied"; reason?: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (row.status !== "denied") return null
  return {
    status: "denied",
    reason: typeof row.reason === "string" ? row.reason : undefined,
  }
}

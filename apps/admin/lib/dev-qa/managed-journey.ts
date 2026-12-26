/**
 * DEV-only Managed journey rehearsal controls.
 *
 * This module does not verify Google access, submit to Google, or collect a
 * payment. It decides whether a designated fictional fixture may be used for
 * a simulated rehearsal. Meadow RV-26-KVCR8E is preserved and is never a
 * simulation target.
 */
import { CANONICAL_DEV } from "../recovery/canonical-dev"

export const MEADOW_PRESERVED_CASE = "RV-26-KVCR8E"
export const MEADOW_PRESERVED_QUOTE = "QT-26-CJURDT"
export const MEADOW_PRESERVED_ORDER = "SO-26-EQ28YP"

/** Isolated fictional fixtures. Not Meadow. Not live customer data. */
export const DEV_QA_MANAGED_FIXTURES = ["RV-26-QATEST"] as const

export const SIMULATED_LABEL = "SIMULATED / DEV QA ONLY"
export const SIMULATED_EVIDENCE_PREFIX = "SIMULATED / DEV QA ONLY — not genuine Google verification."

export type ManagedJourneyGate = {
  allowed: boolean
  reason: string
}

export type ManagedJourneyEnvironment = {
  projectRef: string | null | undefined
  vercelEnv: string | null | undefined
  nodeEnv: string | null | undefined
  caseRef: string
}

const PUBLIC_REF = /^RV-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/

export function isDesignatedManagedQaFixture(caseRef: string): boolean {
  return (DEV_QA_MANAGED_FIXTURES as readonly string[]).includes(caseRef.trim())
}

export function isPreservedMeadowCase(caseRef: string): boolean {
  return caseRef.trim() === MEADOW_PRESERVED_CASE
}

/**
 * Fail closed unless every identity check is explicit.
 * A missing project ref is not canonical DEV. Production Vercel is never allowed.
 */
export function managedJourneySimulationGate(input: ManagedJourneyEnvironment): ManagedJourneyGate {
  const caseRef = input.caseRef.trim()
  if (!PUBLIC_REF.test(caseRef)) {
    return { allowed: false, reason: "The case reference is not a designated Review fixture." }
  }
  if (isPreservedMeadowCase(caseRef)) {
    return { allowed: false, reason: "The Meadow DEV case is preserved and cannot be used for simulated Google access." }
  }
  if (!isDesignatedManagedQaFixture(caseRef)) {
    return { allowed: false, reason: "This case is not a designated DEV QA fixture." }
  }
  if (input.vercelEnv === "production" || input.nodeEnv === "production") {
    return { allowed: false, reason: "Managed journey simulation is not available in production." }
  }
  if (!input.projectRef || input.projectRef !== CANONICAL_DEV.projectRef) {
    return { allowed: false, reason: "The environment is not the canonical DEV project." }
  }
  if (input.vercelEnv !== "preview" && input.vercelEnv !== "development" && input.nodeEnv !== "test" && input.nodeEnv !== "development") {
    return { allowed: false, reason: "The environment identity is uncertain, so simulation stays closed." }
  }
  return {
    allowed: true,
    reason: `${SIMULATED_LABEL} rehearsal may continue on this designated fixture. Simulated evidence is not genuine Google verification.`,
  }
}

export function simulatedManagerEvidence(note: string): string | null {
  const trimmed = note.trim()
  if (trimmed.length < 10 || trimmed.length > 800) return null
  if (/password|otp|one-time|recovery code/i.test(trimmed)) return null
  return `${SIMULATED_EVIDENCE_PREFIX} ${trimmed}`
}

export function isSimulatedEvidence(value: string): boolean {
  return value.startsWith(SIMULATED_EVIDENCE_PREFIX)
}

export function projectRefFromSupabaseUrl(url: string | null | undefined): string | null {
  const raw = url?.trim() ?? ""
  if (!raw) return null
  try {
    const host = new URL(raw).hostname
    const match = host.match(/^([a-z0-9]+)\.supabase\.co$/)
    return match?.[1] ?? null
  } catch {
    return null
  }
}

export function currentManagedJourneyEnvironment(caseRef: string): ManagedJourneyEnvironment {
  return {
    projectRef: projectRefFromSupabaseUrl(process.env.SUPABASE_URL),
    vercelEnv: process.env.VERCEL_ENV ?? null,
    nodeEnv: process.env.NODE_ENV ?? null,
    caseRef,
  }
}

export function simulatedVerifyMessage(): string {
  return `${SIMULATED_LABEL} — this is not genuine Google verification. Simulated evidence is labelled in the audit record and must not be treated as a live Google check.`
}

export const MANAGED_JOURNEY_REHEARSAL_STEPS = [
  "service_activation",
  "case_preparation",
  "internal_approval",
  "prepared_pack_publication",
  "simulated_external_submission",
  "submission_tracking",
  "outcome_verification",
  "success_fee_eligibility",
  "test_only_invoice_lifecycle",
  "case_closure",
  "customer_communications",
] as const

export const MANAGED_JOURNEY_NEGATIVE_SCENARIOS = [
  "missing_agreement",
  "missing_case_permission",
  "revoked_permission",
  "missing_or_revoked_google_access",
  "stale_preparation_or_approval",
  "duplicate_submission",
  "pending_outcome",
  "unsuccessful_outcome",
  "review_returning",
  "verification_period_not_satisfied",
  "premature_fee_approval",
  "duplicate_fee_invoice",
  "unsettled_payment_state",
  "cancellation_or_withdrawal",
  "premature_closure",
] as const

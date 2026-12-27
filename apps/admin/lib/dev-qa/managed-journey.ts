/**
 * DEV-only Managed journey rehearsal controls.
 *
 * This module does not verify Google access, submit to Google, or collect a
 * payment. Simulation is case-scoped and must never write genuine
 * location_manager_access VERIFIED records.
 *
 * Meadow RV-26-KVCR8E is preserved and is never a simulation target.
 */
import { isDevSupabaseUrl } from "../../../../lib/supabase/projects"
import { CANONICAL_DEV } from "../recovery/canonical-dev"

export const MEADOW_PRESERVED_CASE = "RV-26-KVCR8E"
export const MEADOW_PRESERVED_QUOTE = "QT-26-CJURDT"
export const MEADOW_PRESERVED_ORDER = "SO-26-EQ28YP"

/** Isolated fictional fixtures. Not Meadow. Not live customer data. Google simulation stays QATEST-only. */
export const DEV_QA_MANAGED_FIXTURES = ["RV-26-QATEST"] as const
/** Designated fictional QA fixtures that may receive labelled DEV isolated operational templates. */
export const DEV_QA_OPERATIONAL_FIXTURES = ["RV-26-QATEST", "RV-26-ZEPMNB"] as const
export const DEV_QA_TELLOYA_FIXTURE = "VC-26-QATEST"

export const DEV_QA_FIXTURE_IDENTITY = {
  reference: "RV-26-QATEST",
  telloyaReference: DEV_QA_TELLOYA_FIXTURE,
  businessName: "North Harbour Clinic",
  locationName: "High Street",
  track: "MANAGED",
} as const

export const SIMULATED_LABEL = "SIMULATED / DEV QA ONLY"
export const SIMULATED_EVIDENCE_PREFIX = "SIMULATED / DEV QA ONLY — not genuine Google verification."
export const SIMULATED_STATUS = "SIMULATED_NOT_VERIFIED"
export const SIMULATION_CONTROL = "case-scoped-rehearsal-v1"

export type ManagedJourneyGate = {
  allowed: boolean
  reason: string
}

export type ManagedJourneyEnvironment = {
  projectRef: string | null | undefined
  vercelEnv: string | null | undefined
  nodeEnv: string | null | undefined
  supabaseUrl?: string | null | undefined
  caseRef: string
}

export type SimulationTarget = {
  caseId: string
  reference: string
  customerId: string
  businessId: string
  locationId: string | null
  track: string
}

export type CaseScopedSimulation = {
  caseId: string
  reference: string
  customerId: string
  businessId: string
  locationId: string | null
  note: string
  recordedAt: string
  provenance: typeof SIMULATION_CONTROL
}

const PUBLIC_REF = /^RV-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/
/** Process-local guard against genuine VERIFIED writes. Not hosted rehearsal evidence. */
const simulationsByCase = new Map<string, CaseScopedSimulation>()

export function isDesignatedManagedQaFixture(caseRef: string): boolean {
  return (DEV_QA_MANAGED_FIXTURES as readonly string[]).includes(caseRef.trim())
}

export function isDesignatedOperationalQaFixture(caseRef: string): boolean {
  return (DEV_QA_OPERATIONAL_FIXTURES as readonly string[]).includes(caseRef.trim())
}

export function isPreservedMeadowCase(caseRef: string): boolean {
  return caseRef.trim() === MEADOW_PRESERVED_CASE
}

export function isReviewPublicRef(caseRef: string): boolean {
  return PUBLIC_REF.test(caseRef.trim())
}

/**
 * Canonical DEV may issue labelled, non-binding DEV isolated operational
 * templates only on designated fictional QA fixtures. Google simulation stays
 * QATEST-only. Production and Meadow stay closed. This is not owner-approved
 * production wording.
 */
export function operationalDevIsolatedGate(input: ManagedJourneyEnvironment): ManagedJourneyGate {
  const caseRef = input.caseRef.trim()
  if (!isReviewPublicRef(caseRef)) {
    return { allowed: false, reason: "The case reference is not a Review public reference." }
  }
  if (isPreservedMeadowCase(caseRef)) {
    return { allowed: false, reason: "The Meadow DEV case is preserved and cannot receive DEV isolated operational templates." }
  }
  if (!isDesignatedOperationalQaFixture(caseRef)) {
    return { allowed: false, reason: "DEV isolated operational templates are limited to designated fictional QA fixtures." }
  }
  const environment = managedJourneySimulationEnvironmentAllowed(input)
  if (!environment.allowed) {
    return {
      allowed: false,
      reason: environment.reason
        .replace("Managed journey simulation is not available in production.", "DEV isolated operational templates are not available in production.")
        .replace("simulation stays closed.", "DEV isolated operational templates stay closed."),
    }
  }
  return {
    allowed: true,
    reason: `${SIMULATED_LABEL} DEV isolated operational templates may be issued on designated fictional QA fixtures ${DEV_QA_OPERATIONAL_FIXTURES.join(", ")}. They are not production terms and do not bind a live customer.`,
  }
}

/**
 * Isolated issuance uses the server-loaded case identity and a verified
 * fictional fixture recipient. Client-supplied case refs and Meadow mailboxes
 * cannot authorise this path.
 */
export function operationalIsolatedRecipientAllowed(input: {
  caseRef: string
  membershipStatus: string
  emailMasked: string
}): ManagedJourneyGate {
  const caseRef = input.caseRef.trim()
  if (isPreservedMeadowCase(caseRef)) {
    return { allowed: false, reason: "The Meadow DEV case is preserved and cannot receive DEV isolated operational templates." }
  }
  if (!isDesignatedOperationalQaFixture(caseRef)) {
    return { allowed: false, reason: "DEV isolated operational templates are limited to designated fictional QA fixtures." }
  }
  if (input.membershipStatus !== "verified") {
    return { allowed: false, reason: "DEV isolated operational templates can only be issued to a verified fixture customer." }
  }
  const masked = input.emailMasked.trim()
  if (!masked.includes("@") || /meadow/i.test(masked)) {
    return { allowed: false, reason: "The loaded recipient is not a designated fictional QA mailbox." }
  }
  return { allowed: true, reason: "The loaded case identity and verified fixture recipient are authorised for labelled DEV isolated wording." }
}

/**
 * Hosted Next.js Preview sets NODE_ENV=production. Vercel production is the
 * production detector, matching the established DEV mail and journey gates.
 */
export function managedJourneySimulationEnvironmentAllowed(input: ManagedJourneyEnvironment): ManagedJourneyGate {
  if (input.vercelEnv === "production") {
    return { allowed: false, reason: "Managed journey simulation is not available in production." }
  }
  const supabaseUrl = input.supabaseUrl ?? (input.projectRef ? `https://${input.projectRef}.supabase.co` : "")
  if (!input.projectRef || input.projectRef !== CANONICAL_DEV.projectRef || !isDevSupabaseUrl(supabaseUrl)) {
    return { allowed: false, reason: "The environment is not the canonical DEV project." }
  }
  if (input.vercelEnv === "preview" || input.vercelEnv === "development") {
    return { allowed: true, reason: `${SIMULATION_CONTROL} is available on this Preview or development deployment.` }
  }
  if (input.nodeEnv === "test") {
    return { allowed: true, reason: `${SIMULATION_CONTROL} is available in the isolated test harness.` }
  }
  return { allowed: false, reason: "The environment identity is uncertain, so simulation stays closed." }
}

/**
 * Fail closed unless every identity check is explicit.
 * The case reference here must already be the server-loaded public ref.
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
  const environment = managedJourneySimulationEnvironmentAllowed(input)
  if (!environment.allowed) return environment
  return {
    allowed: true,
    reason: `${SIMULATED_LABEL} ${SIMULATION_CONTROL} rehearsal may continue on this designated fixture. Simulated evidence is not genuine Google verification.`,
  }
}

export function simulationTargetMatchesFixture(target: SimulationTarget): ManagedJourneyGate {
  if (isPreservedMeadowCase(target.reference)) {
    return { allowed: false, reason: "The Meadow DEV case is preserved and cannot be used for simulated Google access." }
  }
  if (!isDesignatedManagedQaFixture(target.reference)) {
    return { allowed: false, reason: "This case is not a designated DEV QA fixture." }
  }
  if (target.track !== "MANAGED") {
    return { allowed: false, reason: "Managed journey simulation is only available on a Managed fixture." }
  }
  if (!target.customerId || !target.businessId) {
    return { allowed: false, reason: "The fixture customer or business identity is missing." }
  }
  if (!target.locationId) {
    return { allowed: false, reason: "The fixture has no dedicated location, so simulation stays closed." }
  }
  return { allowed: true, reason: "The loaded case matches the designated isolated fixture." }
}

export function clientCaseRefMatchesTarget(clientCaseRef: string | undefined, target: SimulationTarget): ManagedJourneyGate {
  if (!clientCaseRef) {
    return { allowed: false, reason: "The simulation request did not identify a fixture." }
  }
  if (clientCaseRef.trim() !== target.reference) {
    return { allowed: false, reason: "The requested fixture does not match the case being updated." }
  }
  return { allowed: true, reason: "The requested fixture matches the authoritative case reference." }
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
  const supabaseUrl = process.env.SUPABASE_URL ?? null
  return {
    projectRef: projectRefFromSupabaseUrl(supabaseUrl),
    vercelEnv: process.env.VERCEL_ENV ?? null,
    nodeEnv: process.env.NODE_ENV ?? null,
    supabaseUrl,
    caseRef,
  }
}

export function recordCaseScopedSimulation(record: CaseScopedSimulation): void {
  simulationsByCase.set(record.caseId, record)
}

export function simulatedAccessForCase(caseId: string): CaseScopedSimulation | null {
  return simulationsByCase.get(caseId) ?? null
}

export function resetManagedJourneySimulations(): void {
  simulationsByCase.clear()
}

export function simulatedVerifyMessage(): string {
  return `${SIMULATED_LABEL} — this is not genuine Google verification. No location-scoped Manager access was written, and this cannot authorise another case.`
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

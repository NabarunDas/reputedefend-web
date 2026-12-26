import { describe, expect, it } from "vitest"
import { CANONICAL_DEV } from "../recovery/canonical-dev"
import {
  currentManagedJourneyEnvironment,
  DEV_QA_MANAGED_FIXTURES,
  isPreservedMeadowCase,
  isSimulatedEvidence,
  managedJourneySimulationGate,
  MEADOW_PRESERVED_CASE,
  projectRefFromSupabaseUrl,
  simulatedManagerEvidence,
  SIMULATED_EVIDENCE_PREFIX,
} from "./managed-journey"

const preview = {
  projectRef: CANONICAL_DEV.projectRef,
  vercelEnv: "preview",
  nodeEnv: "development",
  caseRef: DEV_QA_MANAGED_FIXTURES[0],
}

describe("DEV QA Managed journey gate", () => {
  it("allows only a designated fixture on canonical DEV preview", () => {
    const allowed = managedJourneySimulationGate(preview)
    expect(allowed.allowed).toBe(true)
    expect(allowed.reason).toContain("SIMULATED / DEV QA ONLY")
    expect(allowed.reason).toContain("not genuine Google verification")
  })

  it("preserves Meadow and fails closed on production or unknown identity", () => {
    expect(isPreservedMeadowCase(MEADOW_PRESERVED_CASE)).toBe(true)
    expect(managedJourneySimulationGate({ ...preview, caseRef: MEADOW_PRESERVED_CASE }).allowed).toBe(false)
    expect(managedJourneySimulationGate({ ...preview, caseRef: "PR-26-ABCDEF" }).allowed).toBe(false)
    expect(managedJourneySimulationGate({ ...preview, caseRef: "RV-26-LIVE01" }).allowed).toBe(false)
    expect(managedJourneySimulationGate({ ...preview, vercelEnv: "production" }).allowed).toBe(false)
    expect(managedJourneySimulationGate({ ...preview, nodeEnv: "production", vercelEnv: "preview" }).allowed).toBe(false)
    expect(managedJourneySimulationGate({ ...preview, projectRef: null }).allowed).toBe(false)
    expect(managedJourneySimulationGate({ ...preview, projectRef: "rmzozuiamjcclvtgutgd" }).allowed).toBe(false)
    expect(managedJourneySimulationGate({ ...preview, vercelEnv: "staging", nodeEnv: "staging" }).allowed).toBe(false)
  })

  it("labels simulated evidence and refuses credential language", () => {
    const evidence = simulatedManagerEvidence("Fixture rehearsal for Google Manager access.")
    expect(evidence).toContain(SIMULATED_EVIDENCE_PREFIX)
    expect(isSimulatedEvidence(evidence!)).toBe(true)
    expect(simulatedManagerEvidence("Ask the customer for the Google password")).toBeNull()
    expect(simulatedManagerEvidence("short")).toBeNull()
  })

  it("reads the project ref from the hosted URL and fails closed when it is missing", () => {
    expect(projectRefFromSupabaseUrl("https://zxrpyhqjlkkyjphctiam.supabase.co")).toBe(CANONICAL_DEV.projectRef)
    expect(projectRefFromSupabaseUrl("https://example.supabase.co")).toBe("example")
    expect(projectRefFromSupabaseUrl(null)).toBeNull()
    expect(currentManagedJourneyEnvironment(DEV_QA_MANAGED_FIXTURES[0]).caseRef).toBe(DEV_QA_MANAGED_FIXTURES[0])
  })
})

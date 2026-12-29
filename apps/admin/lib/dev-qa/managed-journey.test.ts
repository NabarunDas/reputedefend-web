import { afterEach, describe, expect, it } from "vitest"
import { CANONICAL_DEV } from "../recovery/canonical-dev"
import {
  clientCaseRefMatchesTarget,
  currentManagedJourneyEnvironment,
  DEV_QA_MANAGED_FIXTURES,
  DEV_QA_MANAGED_REVIEW_FIXTURE,
  DEV_QA_MANAGED_REVIEW_FIXTURE_IDENTITY,
  DEV_QA_OPERATIONAL_FIXTURES,
  isDesignatedManagedQaFixture,
  isDesignatedManagedReviewFixture,
  isDesignatedOperationalQaFixture,
  isPreservedMeadowCase,
  isSimulatedEvidence,
  managedJourneySimulationGate,
  MEADOW_PRESERVED_CASE,
  operationalDevIsolatedGate,
  projectRefFromSupabaseUrl,
  recordCaseScopedSimulation,
  resetManagedJourneySimulations,
  SIMULATED_EVIDENCE_PREFIX,
  SIMULATED_STATUS,
  SIMULATION_CONTROL,
  simulatedAccessForCase,
  simulatedManagerEvidence,
  simulationTargetMatchesFixture,
} from "./managed-journey"

const preview = {
  projectRef: CANONICAL_DEV.projectRef,
  vercelEnv: "preview",
  nodeEnv: "development",
  supabaseUrl: `https://${CANONICAL_DEV.projectRef}.supabase.co`,
  caseRef: DEV_QA_MANAGED_FIXTURES[0],
}

const fixtureTarget = {
  caseId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  reference: DEV_QA_MANAGED_FIXTURES[0],
  customerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  businessId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  locationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  track: "MANAGED",
}

afterEach(() => resetManagedJourneySimulations())

describe("DEV QA Managed journey gate", () => {
  it("allows a designated fixture on canonical DEV Preview even when NODE_ENV is production", () => {
    const allowed = managedJourneySimulationGate({ ...preview, nodeEnv: "production" })
    expect(allowed.allowed).toBe(true)
    expect(allowed.reason).toContain(SIMULATION_CONTROL)
    expect(allowed.reason).toContain("not genuine Google verification")
  })

  it("preserves Meadow and fails closed on production or unknown identity", () => {
    expect(isPreservedMeadowCase(MEADOW_PRESERVED_CASE)).toBe(true)
    expect(managedJourneySimulationGate({ ...preview, caseRef: MEADOW_PRESERVED_CASE }).allowed).toBe(false)
    expect(managedJourneySimulationGate({ ...preview, caseRef: "PR-26-ABCDEF" }).allowed).toBe(false)
    expect(managedJourneySimulationGate({ ...preview, caseRef: "RV-26-LIVE01" }).allowed).toBe(false)
    expect(managedJourneySimulationGate({ ...preview, vercelEnv: "production" }).allowed).toBe(false)
    expect(managedJourneySimulationGate({ ...preview, projectRef: null }).allowed).toBe(false)
    expect(managedJourneySimulationGate({ ...preview, projectRef: "rmzozuiamjcclvtgutgd" }).allowed).toBe(false)
    expect(managedJourneySimulationGate({ ...preview, vercelEnv: "staging", nodeEnv: "staging" }).allowed).toBe(false)
  })

  it("rejects a client caseRef that does not match the loaded case", () => {
    expect(clientCaseRefMatchesTarget("RV-26-QATEST", fixtureTarget).allowed).toBe(true)
    expect(clientCaseRefMatchesTarget("RV-26-KVCR8E", fixtureTarget).allowed).toBe(false)
    expect(clientCaseRefMatchesTarget(undefined, fixtureTarget).allowed).toBe(false)
    expect(simulationTargetMatchesFixture({ ...fixtureTarget, reference: MEADOW_PRESERVED_CASE }).allowed).toBe(false)
    expect(simulationTargetMatchesFixture({ ...fixtureTarget, locationId: null }).allowed).toBe(false)
    expect(simulationTargetMatchesFixture({ ...fixtureTarget, track: "GUIDED" }).allowed).toBe(false)
  })

  it("keeps simulated access case-scoped and never represents it as VERIFIED", () => {
    const otherCase = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"
    recordCaseScopedSimulation({
      caseId: fixtureTarget.caseId,
      reference: fixtureTarget.reference,
      customerId: fixtureTarget.customerId,
      businessId: fixtureTarget.businessId,
      locationId: fixtureTarget.locationId,
      note: `${SIMULATED_EVIDENCE_PREFIX} rehearsal`,
      recordedAt: "2026-12-26T12:00:00.000Z",
      provenance: SIMULATION_CONTROL,
    })
    expect(simulatedAccessForCase(fixtureTarget.caseId)?.provenance).toBe(SIMULATION_CONTROL)
    expect(simulatedAccessForCase(otherCase)).toBeNull()
    expect(SIMULATED_STATUS).toBe("SIMULATED_NOT_VERIFIED")
    expect(SIMULATED_STATUS).not.toBe("VERIFIED")
  })

  it("allows labelled DEV isolated operational templates only on designated fictional QA fixtures", () => {
    expect(DEV_QA_OPERATIONAL_FIXTURES).toEqual(["RV-26-QATEST", "RV-26-ZEPMNB"])
    expect(isDesignatedOperationalQaFixture("RV-26-QATEST")).toBe(true)
    expect(isDesignatedOperationalQaFixture("RV-26-ZEPMNB")).toBe(true)
    expect(operationalDevIsolatedGate(preview).allowed).toBe(true)
    expect(operationalDevIsolatedGate({ ...preview, caseRef: "RV-26-ZEPMNB" }).allowed).toBe(true)
    expect(operationalDevIsolatedGate({ ...preview, caseRef: "RV-26-ABCDEF" }).allowed).toBe(false)
    expect(operationalDevIsolatedGate({ ...preview, caseRef: MEADOW_PRESERVED_CASE }).allowed).toBe(false)
    expect(operationalDevIsolatedGate({ ...preview, caseRef: "PR-26-ABCDEF" }).allowed).toBe(false)
    expect(operationalDevIsolatedGate({ ...preview, vercelEnv: "production" }).allowed).toBe(false)
    expect(operationalDevIsolatedGate({ ...preview, projectRef: "rmzozuiamjcclvtgutgd" }).allowed).toBe(false)
    expect(operationalDevIsolatedGate({ ...preview, caseRef: "RV-26-ABCDEF" }).reason).toMatch(/designated fictional QA fixtures/)
    expect(managedJourneySimulationGate({ ...preview, caseRef: "RV-26-ZEPMNB" }).allowed).toBe(false)
    expect(isDesignatedManagedReviewFixture(DEV_QA_MANAGED_REVIEW_FIXTURE)).toBe(true)
    expect(isDesignatedManagedQaFixture(DEV_QA_MANAGED_REVIEW_FIXTURE)).toBe(false)
    expect(isDesignatedOperationalQaFixture(DEV_QA_MANAGED_REVIEW_FIXTURE)).toBe(false)
    expect(managedJourneySimulationGate({ ...preview, caseRef: DEV_QA_MANAGED_REVIEW_FIXTURE }).allowed).toBe(false)
    expect(operationalDevIsolatedGate({ ...preview, caseRef: DEV_QA_MANAGED_REVIEW_FIXTURE }).allowed).toBe(false)
    expect(DEV_QA_MANAGED_REVIEW_FIXTURE).toMatch(/^RV-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/)
    expect(DEV_QA_MANAGED_REVIEW_FIXTURE_IDENTITY.reference).toBe(DEV_QA_MANAGED_REVIEW_FIXTURE)
    expect(DEV_QA_MANAGED_REVIEW_FIXTURE_IDENTITY.caseType).toBe("REVIEW_PROTECTION")
    expect(DEV_QA_MANAGED_REVIEW_FIXTURE_IDENTITY.caseId).not.toBe("d2d6260d-b248-4052-9a86-1cd4265692b5")
    expect(DEV_QA_MANAGED_REVIEW_FIXTURE_IDENTITY.businessId).not.toBe("f1e03d2f-6c04-42ef-9cc4-2f190350bd10")
    expect(DEV_QA_MANAGED_REVIEW_FIXTURE_IDENTITY.locationId).not.toBe("c2bcee98-67b7-4f32-af44-e1e7bd1e0024")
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

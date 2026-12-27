import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"
import { CANONICAL_DEV } from "../recovery/canonical-dev"
import {
  DEV_QA_CONTROLLED_RECIPIENT_EMAIL,
  DEV_QA_OPERATIONAL_IDENTITIES,
  isApprovedControlledQaRecipient,
  loadOperationalIsolatedDecision,
  operationalIsolatedEligibility,
} from "./operational-isolated"
import { MEADOW_PRESERVED_CASE } from "./managed-journey"

const identity = {
  customerId: "22222222-2222-4222-8222-222222222222",
  businessId: "33333333-3333-4333-8333-333333333333",
  locationId: "44444444-4444-4444-8444-444444444444",
}

const qatest = {
  caseRef: "RV-26-QATEST",
  membershipStatus: "verified",
  recipientEmail: DEV_QA_CONTROLLED_RECIPIENT_EMAIL,
  businessName: "North Harbour Clinic",
  locationName: "High Street",
  track: "MANAGED",
  ...identity,
}

const zepmnb = {
  caseRef: "RV-26-ZEPMNB",
  membershipStatus: "verified",
  recipientEmail: DEV_QA_CONTROLLED_RECIPIENT_EMAIL,
  businessName: "Harbour QA Two",
  locationName: "Harbour QA Two",
  track: "MANAGED",
  ...identity,
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("operational isolated eligibility", () => {
  it("allows only the designated fixture identity and exact controlled QA recipient", () => {
    expect(DEV_QA_OPERATIONAL_IDENTITIES["RV-26-QATEST"].recipientEmail).toBe("harbour@example.com")
    expect(DEV_QA_OPERATIONAL_IDENTITIES["RV-26-ZEPMNB"].businessName).toBe("Harbour QA Two")
    expect(operationalIsolatedEligibility(qatest).allowed).toBe(true)
    expect(operationalIsolatedEligibility(zepmnb).allowed).toBe(true)
  })

  it("rejects an incorrect recipient on an otherwise permitted QATEST fixture", () => {
    expect(operationalIsolatedEligibility({
      ...qatest,
      recipientEmail: "alex@example.com",
    }).allowed).toBe(false)
    expect(operationalIsolatedEligibility({
      ...qatest,
      recipientEmail: "verified.harbour@example.com",
    }).reason).toMatch(/approved controlled QA mailbox/)
    expect(isApprovedControlledQaRecipient("alex@example.com")).toBe(false)
    expect(isApprovedControlledQaRecipient("meadow@example.com")).toBe(false)
    expect(isApprovedControlledQaRecipient(DEV_QA_CONTROLLED_RECIPIENT_EMAIL)).toBe(true)
  })

  it("rejects an incorrect recipient on an otherwise permitted ZEPMNB fixture", () => {
    expect(operationalIsolatedEligibility({
      ...zepmnb,
      recipientEmail: "alex@example.com",
    }).allowed).toBe(false)
  })

  it("rejects a mismatched business or location on a designated fixture", () => {
    expect(operationalIsolatedEligibility({
      ...qatest,
      businessName: "Harbour QA Two",
    }).allowed).toBe(false)
    expect(operationalIsolatedEligibility({
      ...qatest,
      locationName: "Meadow High Street",
    }).allowed).toBe(false)
    expect(operationalIsolatedEligibility({
      ...zepmnb,
      businessName: "North Harbour Clinic",
      locationName: "High Street",
    }).allowed).toBe(false)
  })

  it("rejects Meadow, unverified membership, and missing identity", () => {
    expect(operationalIsolatedEligibility({
      ...qatest,
      caseRef: MEADOW_PRESERVED_CASE,
    }).allowed).toBe(false)
    expect(operationalIsolatedEligibility({
      ...qatest,
      membershipStatus: "unverified",
    }).allowed).toBe(false)
    expect(operationalIsolatedEligibility({
      ...qatest,
      locationId: null,
    }).allowed).toBe(false)
    expect(operationalIsolatedEligibility({
      ...qatest,
      recipientSuppressed: true,
    }).allowed).toBe(false)
  })

  it("loads the unmasked recipient server-side and never treats a masked address as authority", async () => {
    vi.stubEnv("SUPABASE_URL", `https://${CANONICAL_DEV.projectRef}.supabase.co`)
    vi.stubEnv("VERCEL_ENV", "preview")
    const calls = vi.fn(async (name: string) => {
      if (name === "admin_case_communications_v1") {
        return { status: "success", verifiedEmail: "alex@example.com", verifiedEmailSuppressed: false }
      }
      if (name === "admin_case_detail_v1") return { business: "North Harbour Clinic" }
      if (name === "admin_record_detail_v1") return { record: { name: "High Street" } }
      throw new Error(`unexpected rpc ${name}`)
    })
    const rpc = { rpc: calls } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> }
    const denied = await loadOperationalIsolatedDecision({
      rpc,
      tokenHash: "hash-test",
      caseId: "55555555-5555-4555-8555-555555555555",
      authorization: {
        reference: "RV-26-QATEST",
        membershipStatus: "verified",
        customerId: identity.customerId,
        businessId: identity.businessId,
        locationId: identity.locationId,
        track: "MANAGED",
      },
    })
    expect(denied.allowed).toBe(false)
    expect(denied.reason).toMatch(/approved controlled QA mailbox/)
    expect(calls).toHaveBeenCalledWith("admin_case_communications_v1", expect.objectContaining({
      p_case: "55555555-5555-4555-8555-555555555555",
    }))
  })

  it("allows the designated QATEST identity after loading the approved recipient", async () => {
    vi.stubEnv("SUPABASE_URL", `https://${CANONICAL_DEV.projectRef}.supabase.co`)
    vi.stubEnv("VERCEL_ENV", "preview")
    const rpc = {
      rpc: async (name: string) => {
        if (name === "admin_case_communications_v1") {
          return { status: "success", verifiedEmail: DEV_QA_CONTROLLED_RECIPIENT_EMAIL, verifiedEmailSuppressed: false }
        }
        if (name === "admin_case_detail_v1") return { business: "North Harbour Clinic" }
        if (name === "admin_record_detail_v1") return { record: { name: "High Street" } }
        throw new Error(`unexpected rpc ${name}`)
      },
    } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> }
    const allowed = await loadOperationalIsolatedDecision({
      rpc,
      tokenHash: "hash-test",
      caseId: "55555555-5555-4555-8555-555555555555",
      authorization: {
        reference: "RV-26-QATEST",
        membershipStatus: "verified",
        customerId: identity.customerId,
        businessId: identity.businessId,
        locationId: identity.locationId,
        track: "MANAGED",
      },
    })
    expect(allowed.allowed).toBe(true)
    expect(JSON.stringify(allowed)).not.toContain(DEV_QA_CONTROLLED_RECIPIENT_EMAIL)
  })

  it("keeps the unmasked recipient out of Admin UI and client-safe journey modules", () => {
    expect(readFileSync(new URL("../../app/cases/[id]/authorization-forms.tsx", import.meta.url), "utf8")).not.toContain(DEV_QA_CONTROLLED_RECIPIENT_EMAIL)
    expect(readFileSync(new URL("./managed-journey.ts", import.meta.url), "utf8")).not.toContain(DEV_QA_CONTROLLED_RECIPIENT_EMAIL)
    expect(readFileSync(new URL("./managed-journey.ts", import.meta.url), "utf8")).not.toContain("emailMasked")
  })
})

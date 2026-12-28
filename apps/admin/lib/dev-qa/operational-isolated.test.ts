import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { CANONICAL_DEV } from "../recovery/canonical-dev"
import {
  DEV_QA_OPERATIONAL_IDENTITIES,
  AUTHORIZATION_ACTION_LOOKUP_WINDOW,
  DISPATCH_LOOKUP_WINDOW,
  isApprovedControlledQaRecipient,
  loadIsolatedDispatchDecision,
  loadOperationalIsolatedDecision,
  operationalIsolatedAllowed,
  operationalIsolatedEligibility,
} from "./operational-isolated"
import { MEADOW_PRESERVED_CASE, operationalDevIsolatedGate } from "./managed-journey"

const TEST_OPERATIONAL_RECIPIENT = "qa-operational-fixture@example.test"
const qatestIds = DEV_QA_OPERATIONAL_IDENTITIES["RV-26-QATEST"]
const zepmnbIds = DEV_QA_OPERATIONAL_IDENTITIES["RV-26-ZEPMNB"]
const otherUuid = "55555555-5555-4555-8555-555555555555"

const qatest = {
  caseId: qatestIds.caseId,
  caseRef: "RV-26-QATEST",
  membershipStatus: "verified",
  recipientEmail: TEST_OPERATIONAL_RECIPIENT,
  businessName: qatestIds.businessName,
  locationName: qatestIds.locationName,
  track: "MANAGED" as const,
  customerId: qatestIds.customerId,
  businessId: qatestIds.businessId,
  locationId: qatestIds.locationId,
}

const zepmnb = {
  caseId: zepmnbIds.caseId,
  caseRef: "RV-26-ZEPMNB",
  membershipStatus: "verified",
  recipientEmail: TEST_OPERATIONAL_RECIPIENT,
  businessName: zepmnbIds.businessName,
  locationName: null,
  track: "MANAGED" as const,
  customerId: zepmnbIds.customerId,
  businessId: zepmnbIds.businessId,
  locationId: zepmnbIds.locationId,
}

beforeEach(() => {
  vi.stubEnv("DEV_QA_OPERATIONAL_RECIPIENT_EMAIL", TEST_OPERATIONAL_RECIPIENT)
  vi.stubEnv("SUPABASE_URL", `https://${CANONICAL_DEV.projectRef}.supabase.co`)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("operational isolated eligibility", () => {
  it("allows the verified QATEST and ZEPMNB hosted identities, including a null location name", () => {
    expect(DEV_QA_OPERATIONAL_IDENTITIES["RV-26-QATEST"]).toMatchObject({
      caseId: "d2d6260d-b248-4052-9a86-1cd4265692b5",
      customerId: "a55c4d62-505d-4bdf-a8aa-97642f98741f",
      businessId: "f1e03d2f-6c04-42ef-9cc4-2f190350bd10",
      locationId: "86e8a387-ae46-4aee-b967-fe94248c5fda",
      businessName: "North Harbour Clinic",
      locationName: "High Street",
    })
    expect(DEV_QA_OPERATIONAL_IDENTITIES["RV-26-ZEPMNB"]).toMatchObject({
      caseId: "f00028ee-1c71-4075-9ac3-d2a30153a48b",
      customerId: "a55c4d62-505d-4bdf-a8aa-97642f98741f",
      businessId: "b5db9042-3cad-4ced-b64f-299d50477169",
      locationId: "c2bcee98-67b7-4f32-af44-e1e7bd1e0024",
      businessName: "Harbour QA Two — DEV Fictional",
      locationName: null,
    })
    expect(operationalIsolatedEligibility(qatest).allowed).toBe(true)
    expect(operationalIsolatedEligibility(zepmnb).allowed).toBe(true)
    expect(operationalIsolatedEligibility({ ...zepmnb, locationName: "" }).allowed).toBe(true)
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
    expect(isApprovedControlledQaRecipient(TEST_OPERATIONAL_RECIPIENT)).toBe(true)
  })

  it("rejects an incorrect recipient on an otherwise permitted ZEPMNB fixture", () => {
    expect(operationalIsolatedEligibility({
      ...zepmnb,
      recipientEmail: "alex@example.com",
    }).allowed).toBe(false)
  })

  it("rejects syntactically valid UUIDs that are not the designated hosted IDs", () => {
    expect(operationalIsolatedEligibility({
      ...qatest,
      caseId: otherUuid,
    }).allowed).toBe(false)
    expect(operationalIsolatedEligibility({
      ...qatest,
      customerId: otherUuid,
    }).reason).toMatch(/not the designated fictional QA identity/)
    expect(operationalIsolatedEligibility({
      ...qatest,
      businessId: otherUuid,
    }).allowed).toBe(false)
    expect(operationalIsolatedEligibility({
      ...qatest,
      locationId: otherUuid,
    }).allowed).toBe(false)
    expect(operationalIsolatedEligibility({
      ...zepmnb,
      caseId: qatestIds.caseId,
      businessId: qatestIds.businessId,
      locationId: qatestIds.locationId,
    }).allowed).toBe(false)
  })

  it("rejects a mismatched business or a non-null location on ZEPMNB", () => {
    expect(operationalIsolatedEligibility({
      ...qatest,
      businessName: "Harbour QA Two — DEV Fictional",
    }).allowed).toBe(false)
    expect(operationalIsolatedEligibility({
      ...qatest,
      locationName: "Meadow High Street",
    }).allowed).toBe(false)
    expect(operationalIsolatedEligibility({
      ...zepmnb,
      businessName: "Harbour QA Two",
    }).allowed).toBe(false)
    expect(operationalIsolatedEligibility({
      ...zepmnb,
      locationName: "Harbour QA Two",
    }).allowed).toBe(false)
  })

  it("fails closed when DEV_QA_OPERATIONAL_RECIPIENT_EMAIL is missing", () => {
    vi.stubEnv("DEV_QA_OPERATIONAL_RECIPIENT_EMAIL", "")
    expect(operationalIsolatedEligibility(qatest).allowed).toBe(false)
    expect(operationalIsolatedEligibility(qatest).reason).toMatch(/DEV_QA_OPERATIONAL_RECIPIENT_EMAIL/)
    expect(isApprovedControlledQaRecipient(TEST_OPERATIONAL_RECIPIENT)).toBe(false)
    expect(operationalIsolatedEligibility(zepmnb).allowed).toBe(false)
  })

  it("refuses isolated templates in production even on the designated fixture", () => {
    expect(operationalDevIsolatedGate({
      projectRef: CANONICAL_DEV.projectRef,
      vercelEnv: "production",
      nodeEnv: "test",
      supabaseUrl: `https://${CANONICAL_DEV.projectRef}.supabase.co`,
      caseRef: "RV-26-QATEST",
    }).allowed).toBe(false)
    vi.stubEnv("VERCEL_ENV", "production")
    expect(operationalIsolatedAllowed(qatest).allowed).toBe(false)
    expect(operationalIsolatedAllowed(qatest).reason).toMatch(/not available in production/)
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
      caseId: qatestIds.caseId,
      authorization: {
        caseId: qatestIds.caseId,
        reference: "RV-26-QATEST",
        membershipStatus: "verified",
        customerId: qatestIds.customerId,
        businessId: qatestIds.businessId,
        locationId: qatestIds.locationId,
        track: "MANAGED",
      },
    })
    expect(denied.allowed).toBe(false)
    expect(denied.reason).toMatch(/approved controlled QA mailbox/)
    expect(calls).toHaveBeenCalledWith("admin_case_communications_v1", expect.objectContaining({
      p_case: qatestIds.caseId,
    }))
  })

  it("allows QATEST after loading the configured recipient and ZEPMNB with a null location name", async () => {
    const rpc = {
      rpc: async (name: string, args?: Record<string, unknown>) => {
        if (name === "admin_case_communications_v1") {
          return { status: "success", verifiedEmail: TEST_OPERATIONAL_RECIPIENT, verifiedEmailSuppressed: false }
        }
        if (name === "admin_case_detail_v1") {
          return args?.p_id === zepmnbIds.caseId
            ? { business: "Harbour QA Two — DEV Fictional" }
            : { business: "North Harbour Clinic" }
        }
        if (name === "admin_record_detail_v1") {
          return args?.p_id === zepmnbIds.locationId
            ? { record: { name: null } }
            : { record: { name: "High Street" } }
        }
        throw new Error(`unexpected rpc ${name}`)
      },
    } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> }
    const allowed = await loadOperationalIsolatedDecision({
      rpc,
      tokenHash: "hash-test",
      caseId: qatestIds.caseId,
      authorization: {
        caseId: qatestIds.caseId,
        reference: "RV-26-QATEST",
        membershipStatus: "verified",
        customerId: qatestIds.customerId,
        businessId: qatestIds.businessId,
        locationId: qatestIds.locationId,
        track: "MANAGED",
      },
    })
    expect(allowed.allowed).toBe(true)
    expect(JSON.stringify(allowed)).not.toContain(TEST_OPERATIONAL_RECIPIENT)
    const zepmnbAllowed = await loadOperationalIsolatedDecision({
      rpc,
      tokenHash: "hash-test",
      caseId: zepmnbIds.caseId,
      authorization: {
        caseId: zepmnbIds.caseId,
        reference: "RV-26-ZEPMNB",
        membershipStatus: "verified",
        customerId: zepmnbIds.customerId,
        businessId: zepmnbIds.businessId,
        locationId: zepmnbIds.locationId,
        track: "MANAGED",
      },
    })
    expect(zepmnbAllowed.allowed).toBe(true)
  })

  it("refuses dispatch from the persisted linked action, not from browser email wording", async () => {
    const communicationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const versionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    const calls = vi.fn(async (name: string) => {
      if (name === "admin_communication_list_v1") {
        return {
          communications: [{
            id: communicationId,
            caseId: qatestIds.caseId,
            recipient: "alex@example.com",
            subject: "Your service agreement is ready",
            bodyText: "Please review the agreement in your portal.",
          }],
        }
      }
      if (name === "admin_case_flow_facts_v1") {
        return {
          cases: [{
            caseId: qatestIds.caseId,
            communications: [{ id: communicationId, customerActionId: actionId }],
          }],
        }
      }
      if (name === "admin_case_authorization_v1") {
        return {
          caseId: qatestIds.caseId,
          reference: "RV-26-QATEST",
          customerId: qatestIds.customerId,
          businessId: qatestIds.businessId,
          locationId: qatestIds.locationId,
          track: "MANAGED",
          membershipStatus: "verified",
          actions: [{ id: actionId, kind: "AGREEMENT_ACCEPTANCE", status: "OPEN", agreementVersionId: versionId }],
          agreements: [{
            id: versionId,
            kind: "SERVICE_AGREEMENT",
            title: "ProfileRelaunch operational service agreement (DEV isolated fixture)",
            body: "This wording is a DEV-only fictional agreement for the designated isolated fixture.",
          }],
        }
      }
      throw new Error(`unexpected rpc ${name}`)
    })
    const denied = await loadIsolatedDispatchDecision({
      rpc: { rpc: calls } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> },
      tokenHash: "hash-test",
      communicationId,
    })
    expect(denied.outcome).toBe("isolated")
    expect(denied.allowed).toBe(false)
    expect(denied.reason).toMatch(/approved controlled QA mailbox/)
    expect(calls).toHaveBeenCalledWith("admin_communication_list_v1", expect.any(Object))
    expect(calls).toHaveBeenCalledWith("admin_case_flow_facts_v1", expect.any(Object))
    expect(calls).toHaveBeenCalledWith("admin_case_authorization_v1", expect.any(Object))
  })

  it("treats a confirmed non-isolated agreement as ordinary dispatch", async () => {
    const communicationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const versionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    const ordinary = await loadIsolatedDispatchDecision({
      rpc: {
        rpc: async (name: string) => {
          if (name === "admin_communication_list_v1") {
            return {
              communications: [{
                id: communicationId,
                caseId: qatestIds.caseId,
                recipient: "alex@example.com",
              }],
            }
          }
          if (name === "admin_case_flow_facts_v1") {
            return {
              cases: [{
                caseId: qatestIds.caseId,
                communications: [{ id: communicationId, customerActionId: actionId }],
              }],
            }
          }
          if (name === "admin_case_authorization_v1") {
            return {
              caseId: qatestIds.caseId,
              reference: "RV-26-QATEST",
              actions: [{ id: actionId, kind: "AGREEMENT_ACCEPTANCE", agreementVersionId: versionId }],
              agreements: [{ id: versionId, kind: "SERVICE_AGREEMENT", title: "Managed recovery service agreement", body: "Owner-approved wording." }],
            }
          }
          throw new Error(`unexpected rpc ${name}`)
        },
      } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> },
      tokenHash: "hash-test",
      communicationId,
    })
    expect(ordinary).toMatchObject({ outcome: "ordinary", allowed: true })
  })

  it("treats an ordinary non-authorization communication as existing dispatch", async () => {
    const communicationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    const ordinary = await loadIsolatedDispatchDecision({
      rpc: {
        rpc: async (name: string) => {
          if (name === "admin_communication_list_v1") {
            return {
              communications: [{
                id: communicationId,
                caseId: qatestIds.caseId,
                recipient: "alex@example.com",
              }],
            }
          }
          if (name === "admin_case_flow_facts_v1") {
            return {
              cases: [{
                caseId: qatestIds.caseId,
                communications: [{ id: communicationId, customerActionId: null }],
              }],
            }
          }
          throw new Error(`unexpected rpc ${name}`)
        },
      } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> },
      tokenHash: "hash-test",
      communicationId,
    })
    expect(ordinary).toMatchObject({ outcome: "ordinary", allowed: true })
  })

  it("rejects dispatch when the persisted communication is missing", async () => {
    const denied = await loadIsolatedDispatchDecision({
      rpc: {
        rpc: async (name: string) => {
          if (name === "admin_communication_list_v1") return { communications: [] }
          throw new Error(`unexpected rpc ${name}`)
        },
      } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> },
      tokenHash: "hash-test",
      communicationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    })
    expect(denied).toMatchObject({ outcome: "unresolved", allowed: false })
    expect(denied.reason).toMatch(/not in the loaded records/)
  })

  it("rejects dispatch when the communication is outside the 50-record lookup window", async () => {
    const communicationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    const window = Array.from({ length: DISPATCH_LOOKUP_WINDOW }, (_, index) => ({
      id: `dddddddd-dddd-4ddd-8ddd-${String(index).padStart(12, "0")}`,
      caseId: qatestIds.caseId,
      recipient: "alex@example.com",
    }))
    const denied = await loadIsolatedDispatchDecision({
      rpc: {
        rpc: async (name: string) => {
          if (name === "admin_communication_list_v1") return { communications: window }
          throw new Error(`unexpected rpc ${name}`)
        },
      } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> },
      tokenHash: "hash-test",
      communicationId,
    })
    expect(denied.outcome).toBe("unresolved")
    expect(denied.reason).toMatch(/50-record communication lookup window/)
  })

  it("rejects dispatch when CaseFlow's 50-record window omits the communication", async () => {
    const communicationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    const window = Array.from({ length: DISPATCH_LOOKUP_WINDOW }, (_, index) => ({
      id: `eeeeeeee-eeee-4eee-8eee-${String(index).padStart(12, "0")}`,
      customerActionId: null,
    }))
    const denied = await loadIsolatedDispatchDecision({
      rpc: {
        rpc: async (name: string) => {
          if (name === "admin_communication_list_v1") {
            return { communications: [{ id: communicationId, caseId: qatestIds.caseId, recipient: "alex@example.com" }] }
          }
          if (name === "admin_case_flow_facts_v1") {
            return { cases: [{ caseId: qatestIds.caseId, communications: window }] }
          }
          throw new Error(`unexpected rpc ${name}`)
        },
      } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> },
      tokenHash: "hash-test",
      communicationId,
    })
    expect(denied.outcome).toBe("unresolved")
    expect(denied.reason).toMatch(/50-record CaseFlow lookup window/)
  })

  it("rejects dispatch when the linked agreement version is missing", async () => {
    const communicationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const versionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    const denied = await loadIsolatedDispatchDecision({
      rpc: {
        rpc: async (name: string) => {
          if (name === "admin_communication_list_v1") {
            return { communications: [{ id: communicationId, caseId: qatestIds.caseId, recipient: TEST_OPERATIONAL_RECIPIENT }] }
          }
          if (name === "admin_case_flow_facts_v1") {
            return {
              cases: [{
                caseId: qatestIds.caseId,
                communications: [{ id: communicationId, customerActionId: actionId }],
              }],
            }
          }
          if (name === "admin_case_authorization_v1") {
            return {
              caseId: qatestIds.caseId,
              reference: "RV-26-QATEST",
              actions: [{ id: actionId, kind: "AGREEMENT_ACCEPTANCE", agreementVersionId: versionId }],
              agreements: [],
            }
          }
          throw new Error(`unexpected rpc ${name}`)
        },
      } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> },
      tokenHash: "hash-test",
      communicationId,
    })
    expect(denied).toMatchObject({ outcome: "unresolved", allowed: false })
    expect(denied.reason).toMatch(/agreement version is missing/)
  })

  it("rejects dispatch when the linked authorization record is missing", async () => {
    const communicationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const denied = await loadIsolatedDispatchDecision({
      rpc: {
        rpc: async (name: string) => {
          if (name === "admin_communication_list_v1") {
            return { communications: [{ id: communicationId, caseId: qatestIds.caseId, recipient: TEST_OPERATIONAL_RECIPIENT }] }
          }
          if (name === "admin_case_flow_facts_v1") {
            return {
              cases: [{
                caseId: qatestIds.caseId,
                communications: [{ id: communicationId, customerActionId: actionId }],
              }],
            }
          }
          if (name === "admin_case_authorization_v1") return { missing: true }
          throw new Error(`unexpected rpc ${name}`)
        },
      } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> },
      tokenHash: "hash-test",
      communicationId,
    })
    expect(denied).toMatchObject({ outcome: "unresolved", allowed: false })
    expect(denied.reason).toMatch(/authorization record is missing/)
  })

  it("rejects dispatch when the linked customer action is outside the 20-action lookup window", async () => {
    const communicationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const window = Array.from({ length: AUTHORIZATION_ACTION_LOOKUP_WINDOW }, (_, index) => ({
      id: `ffffffff-ffff-4fff-8fff-${String(index).padStart(12, "0")}`,
      kind: "COMMUNICATION_ACCESS",
    }))
    const denied = await loadIsolatedDispatchDecision({
      rpc: {
        rpc: async (name: string) => {
          if (name === "admin_communication_list_v1") {
            return { communications: [{ id: communicationId, caseId: qatestIds.caseId, recipient: TEST_OPERATIONAL_RECIPIENT }] }
          }
          if (name === "admin_case_flow_facts_v1") {
            return {
              cases: [{
                caseId: qatestIds.caseId,
                communications: [{ id: communicationId, customerActionId: actionId }],
              }],
            }
          }
          if (name === "admin_case_authorization_v1") {
            return {
              caseId: qatestIds.caseId,
              reference: "RV-26-QATEST",
              actions: window,
              agreements: [],
            }
          }
          throw new Error(`unexpected rpc ${name}`)
        },
      } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> },
      tokenHash: "hash-test",
      communicationId,
    })
    expect(denied).toMatchObject({ outcome: "unresolved", allowed: false })
    expect(denied.reason).toMatch(/20-action lookup window/)
  })

  it("rejects dispatch when an AGREEMENT_ACCEPTANCE action has no agreement version ID", async () => {
    const communicationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const denied = await loadIsolatedDispatchDecision({
      rpc: {
        rpc: async (name: string) => {
          if (name === "admin_communication_list_v1") {
            return { communications: [{ id: communicationId, caseId: qatestIds.caseId, recipient: TEST_OPERATIONAL_RECIPIENT }] }
          }
          if (name === "admin_case_flow_facts_v1") {
            return {
              cases: [{
                caseId: qatestIds.caseId,
                communications: [{ id: communicationId, customerActionId: actionId }],
              }],
            }
          }
          if (name === "admin_case_authorization_v1") {
            return {
              caseId: qatestIds.caseId,
              reference: "RV-26-QATEST",
              actions: [{ id: actionId, kind: "AGREEMENT_ACCEPTANCE", agreementVersionId: null }],
              agreements: [],
            }
          }
          throw new Error(`unexpected rpc ${name}`)
        },
      } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> },
      tokenHash: "hash-test",
      communicationId,
    })
    expect(denied).toMatchObject({ outcome: "unresolved", allowed: false })
    expect(denied.reason).toMatch(/missing its agreement version/)
  })

  it("treats a confirmed non-agreement action as ordinary dispatch", async () => {
    const communicationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const ordinary = await loadIsolatedDispatchDecision({
      rpc: {
        rpc: async (name: string) => {
          if (name === "admin_communication_list_v1") {
            return { communications: [{ id: communicationId, caseId: qatestIds.caseId, recipient: "alex@example.com" }] }
          }
          if (name === "admin_case_flow_facts_v1") {
            return {
              cases: [{
                caseId: qatestIds.caseId,
                communications: [{ id: communicationId, customerActionId: actionId }],
              }],
            }
          }
          if (name === "admin_case_authorization_v1") {
            return {
              caseId: qatestIds.caseId,
              reference: "RV-26-QATEST",
              actions: [{ id: actionId, kind: "COMMUNICATION_ACCESS", agreementVersionId: null }],
              agreements: [],
            }
          }
          throw new Error(`unexpected rpc ${name}`)
        },
      } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> },
      tokenHash: "hash-test",
      communicationId,
    })
    expect(ordinary).toMatchObject({ outcome: "ordinary", allowed: true })
  })

  it("rejects dispatch when the requested case filter does not match the persisted communication", async () => {
    const communicationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    const denied = await loadIsolatedDispatchDecision({
      rpc: {
        rpc: async (name: string) => {
          if (name === "admin_communication_list_v1") {
            return {
              communications: [{
                id: communicationId,
                caseId: qatestIds.caseId,
                recipient: TEST_OPERATIONAL_RECIPIENT,
              }],
            }
          }
          throw new Error(`unexpected rpc ${name}`)
        },
      } as { rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> },
      tokenHash: "hash-test",
      communicationId,
      caseId: zepmnbIds.caseId,
    })
    expect(denied).toMatchObject({ outcome: "unresolved", allowed: false })
    expect(denied.reason).toMatch(/not on the requested case/)
  })

  it("keeps the unmasked recipient and env mailbox out of Admin UI and client-safe journey modules", () => {
    const isolated = readFileSync(new URL("./operational-isolated.ts", import.meta.url), "utf8")
    const forms = readFileSync(new URL("../../app/cases/[id]/authorization-forms.tsx", import.meta.url), "utf8")
    const journey = readFileSync(new URL("./managed-journey.ts", import.meta.url), "utf8")
    expect(isolated).not.toMatch(/harbour@example\.com/)
    expect(isolated).toContain("process.env.DEV_QA_OPERATIONAL_RECIPIENT_EMAIL")
    expect(forms).not.toContain(TEST_OPERATIONAL_RECIPIENT)
    expect(forms).not.toMatch(/harbour@example\.com/)
    expect(journey).not.toContain("emailMasked")
    expect(journey).not.toContain("DEV_QA_OPERATIONAL_RECIPIENT_EMAIL")
  })
})

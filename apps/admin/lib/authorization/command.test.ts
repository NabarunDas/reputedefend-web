import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), newToken: vi.fn(() => "b".repeat(64)) }))
vi.mock("@/lib/auth/backend", async original => ({
  ...await original<typeof import("@/lib/auth/backend")>(),
  backend: () => mocks,
  newToken: () => mocks.newToken(),
  tokenHash: (value: string) => `hash-${value.slice(0, 8)}`,
}))
import { POST as authzPost } from "@/app/api/authorization/command/route"
import { POST as managerPost } from "@/app/api/manager-access/command/route"
import { authorizationCommand } from "./command"
import { sessionCookie } from "@/lib/auth/config"
import { authorizationArgs, managerArgs } from "./validation"
import { resetManagedJourneySimulations, simulatedAccessForCase, SIMULATED_STATUS } from "../dev-qa/managed-journey"
import { DEV_QA_OPERATIONAL_IDENTITIES } from "../dev-qa/operational-isolated"

const origin = "https://admin.profilerelaunch.com"
const TEST_OPERATIONAL_RECIPIENT = "qa-operational-fixture@example.test"
const qatestIds = DEV_QA_OPERATIONAL_IDENTITIES["RV-26-QATEST"]
const zepmnbIds = DEV_QA_OPERATIONAL_IDENTITIES["RV-26-ZEPMNB"]
const caseId = qatestIds.caseId
const key = "33333333-3333-4333-8333-333333333333"
const createBody = {
  operation: "create_agreement_action" as const, caseId, kind: "SERVICE_AGREEMENT",
  title: "Managed recovery service agreement",
  bodyText: "This is the owner-approved service wording for this exact case snapshot.",
  scopeText: "Restore the listed Google Business Profile for this case only.",
  expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
}
const issuedBody = {
  ...createBody,
  templateId: "oa-managed-service-agreement-v1-dev-isolated",
  templateVersion: "OA-DEV-ISOLATED-2026-12-26.1",
}
const fixtureAuth = {
  caseId, reference: "RV-26-QATEST",
  customerId: qatestIds.customerId,
  businessId: qatestIds.businessId,
  locationId: qatestIds.locationId,
  track: "MANAGED", stage: "AUTHORIZATION_REQUIRED",
  emailMasked: "a***@example.com", membershipStatus: "verified",
  readiness: {}, readinessNote: "", agreements: [], authorizations: [], actions: [], managerAccess: null,
}
const fixtureDetail = { business: "North Harbour Clinic" }
const fixtureCommunications = {
  status: "success",
  verifiedEmail: TEST_OPERATIONAL_RECIPIENT,
  verifiedEmailSuppressed: false,
}
const fixtureLocation = { record: { name: "High Street" as string | null } }

function mockIssueRpcs(result: Record<string, unknown>, auth = fixtureAuth, extras: {
  communications?: typeof fixtureCommunications
  detail?: typeof fixtureDetail
  location?: typeof fixtureLocation
} = {}) {
  mocks.rpc.mockImplementation(async (name: string) => {
    if (name === "admin_case_authorization_v1") return auth
    if (name === "admin_case_communications_v1") return extras.communications ?? fixtureCommunications
    if (name === "admin_case_detail_v1") return extras.detail ?? fixtureDetail
    if (name === "admin_record_detail_v1") return extras.location ?? fixtureLocation
    if (name === "admin_authorization_command_v1") return result
    if (name === "admin_draft_authorization_request_v1") {
      return { status: "success", id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", version: 1 }
    }
    throw new Error(`unexpected rpc ${name}`)
  })
}

function req(body: unknown = createBody, headers: Record<string, string> = {}, url = `${origin}/api/authorization/command`) {
  return new NextRequest(url, {
    method: "POST",
    headers: { origin, "content-type": "application/json", "idempotency-key": key, cookie: `${sessionCookie}=${"a".repeat(64)}`, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.stubEnv("ADMIN_AUTH_ENABLED", "true")
  vi.stubEnv("ADMIN_ORIGIN", origin)
  vi.stubEnv("CUSTOMER_ORIGIN", "https://customer.profilerelaunch.com")
  vi.stubEnv("COMMUNICATIONS_FROM_EMAIL", "ops@profilerelaunch.com")
  vi.stubEnv("COMMUNICATIONS_REPLY_TO_EMAIL", "support@profilerelaunch.com")
  vi.stubEnv("COMMUNICATIONS_REPLY_TO_CONFIRMED", "monitored")
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  vi.stubEnv("DEV_QA_OPERATIONAL_RECIPIENT_EMAIL", TEST_OPERATIONAL_RECIPIENT)
  mocks.rpc.mockReset()
  mocks.newToken.mockClear()
})
afterEach(() => {
  vi.unstubAllEnvs()
  resetManagedJourneySimulations()
})

describe("authorization commands", () => {
  it("rejects unauthenticated, wrong origin and invented legal-free payloads", async () => {
    expect((await authzPost(req(createBody, { cookie: "" }))).status).toBe(401)
    expect((await authzPost(req(createBody, { origin: "https://evil.example" }))).status).toBe(403)
    expect(authorizationArgs("create_agreement_action", { ...createBody, expiresAt: new Date(Date.now() + 8 * 24 * 3600 * 1000).toISOString() })).toBeNull()
    expect(managerArgs("verify", { operation: "verify", caseId, accessLevel: "MANAGER", evidence: "Seen in Google Business Manager on a live screen share.", confirmed: true })).toBeNull()
    expect(managerArgs("revoke", { operation: "revoke", caseId, reason: "Access removed after a live Google check.", confirmed: true })).toBeNull()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it("returns the action URL once and never sends a customer-accepted shortcut", async () => {
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    mockIssueRpcs({ status: "success", id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", replay: false, expiresAt: createBody.expiresAt })
    const response = await authorizationCommand(req(issuedBody))
    const payload = await response.json()
    expect(response.status).toBe(200)
    expect(payload.actionUrl).toMatch(/^https:\/\/customer\.profilerelaunch\.com\/action\/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa#t=/)
    expect(payload.communicationId).toBe("cccccccc-cccc-4ccc-8ccc-cccccccccccc")
    expect(JSON.stringify(payload)).not.toMatch(/Customer accepted|password|otp/i)
    expect(mocks.rpc).toHaveBeenCalledWith("admin_authorization_command_v1", expect.objectContaining({
      p_operation: "create_agreement_action",
      p_data: expect.objectContaining({
        secretHash: expect.stringMatching(/^hash-/),
        bodyText: expect.stringContaining("Issued operational template: oa-managed-service-agreement-v1-dev-isolated"),
      }),
    }))
    mockIssueRpcs({ status: "success", id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", replay: true })
    const replay = await (await authorizationCommand(req(issuedBody))).json()
    expect(replay.actionUrl).toBeUndefined()
    expect(replay.message).toMatch(/cannot be shown again/)
  })
  it("ignores a customer action cookie", async () => {
    expect((await authzPost(req(createBody, { cookie: `pr-action-dev=${"a".repeat(64)}` }))).status).toBe(401)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it("maps reauth and does not log secrets", async () => {
    mocks.rpc.mockResolvedValue({ status: "reauth_required" })
    const denied = await managerPost(req({
      operation: "verify", caseId, accessLevel: "MANAGER", evidence: "Seen in Google Business Manager on a live screen share.", confirmed: true, recordVersion: 0,
    }, {}, `${origin}/api/manager-access/command`))
    expect(denied.status).toBe(403)
    expect(await denied.text()).not.toMatch(/#[tT]=|password/)
  })
  it("fails closed when CUSTOMER_ORIGIN is missing or malformed and does not issue a secret", async () => {
    vi.stubEnv("CUSTOMER_ORIGIN", "")
    expect((await authorizationCommand(req(issuedBody))).status).toBe(503)
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(mocks.newToken).not.toHaveBeenCalled()
    vi.stubEnv("CUSTOMER_ORIGIN", "https://customer.profilerelaunch.com/extra")
    expect((await authorizationCommand(req(issuedBody))).status).toBe(503)
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(mocks.newToken).not.toHaveBeenCalled()
    vi.stubEnv("CUSTOMER_ORIGIN", "not-a-url")
    expect((await authorizationCommand(req({
      operation: "create_revocation_action", caseId,
      authorizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      expiresAt: createBody.expiresAt,
    }))).status).toBe(503)
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(mocks.newToken).not.toHaveBeenCalled()
  })
  it("still allows Admin revoke and open-action revoke without CUSTOMER_ORIGIN", async () => {
    vi.stubEnv("CUSTOMER_ORIGIN", "")
    mocks.rpc.mockResolvedValue({ status: "success", id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", authorizationStatus: "REVOKED", recordVersion: 2 })
    const response = await authorizationCommand(req({
      operation: "admin_revoke_authorization", caseId,
      authorizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      reason: "Customer asked for an emergency stop after a live call.",
      confirmed: true, recordVersion: 1,
    }))
    expect(response.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith("admin_authorization_command_v1", expect.objectContaining({ p_operation: "admin_revoke_authorization" }))
    expect(mocks.newToken).not.toHaveBeenCalled()
    mocks.rpc.mockResolvedValue({ status: "success", id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", actionStatus: "REVOKED" })
    const revoked = await authorizationCommand(req({
      operation: "revoke_action", caseId, actionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      reason: "Operator withdrew this unused action after a live check.", confirmed: true,
    }))
    expect(revoked.status).toBe(200)
    expect(mocks.newToken).not.toHaveBeenCalled()
  })
  it("issues a case-access link once and rejects invented email or case fields", async () => {
    expect(authorizationArgs("create_case_access_action", {
      operation: "create_case_access_action", caseId, expiresAt: createBody.expiresAt, email: "attacker@example.com",
    })).toBeNull()
    mocks.rpc.mockResolvedValue({ status: "success", id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", replay: false, expiresAt: createBody.expiresAt })
    const response = await authorizationCommand(req({
      operation: "create_case_access_action", caseId, expiresAt: createBody.expiresAt,
    }))
    const payload = await response.json()
    expect(response.status).toBe(200)
    expect(payload.actionUrl).toMatch(/^https:\/\/customer\.profilerelaunch\.com\/action\/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa#t=/)
    expect(mocks.rpc).toHaveBeenCalledWith("admin_authorization_command_v1", expect.objectContaining({
      p_operation: "create_case_access_action",
      p_data: expect.objectContaining({ secretHash: expect.stringMatching(/^hash-/), expiresAt: createBody.expiresAt }),
    }))
    expect(JSON.stringify(mocks.rpc.mock.calls[0][1].p_data)).not.toMatch(/email|caseId/)
  })
  it("records a case-scoped rehearsal without writing genuine Manager verification", async () => {
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_case_authorization_v1") {
        return {
          caseId, reference: "RV-26-QATEST",
          customerId: "22222222-2222-4222-8222-222222222222",
          businessId: "33333333-3333-4333-8333-333333333333",
          locationId: "44444444-4444-4444-8444-444444444444",
          track: "MANAGED", stage: "AUTHORIZATION_REQUIRED",
          emailMasked: "a***@example.com", membershipStatus: "verified",
          readiness: {}, readinessNote: "", agreements: [], authorizations: [], actions: [], managerAccess: null,
        }
      }
      throw new Error(`unexpected rpc ${name}`)
    })
    const allowed = await managerPost(req({
      operation: "verify",
      caseId,
      caseRef: "RV-26-QATEST",
      simulated: true,
      accessLevel: "MANAGER",
      evidence: "Fixture rehearsal for Google Manager access.",
      confirmed: true,
      recordVersion: 0,
    }, {}, `${origin}/api/manager-access/command`))
    const payload = await allowed.json()
    expect(allowed.status).toBe(200)
    expect(payload.message).toContain("SIMULATED / DEV QA ONLY")
    expect(payload.message).toContain("not genuine Google verification")
    expect(payload.simulated).toBe(true)
    expect(payload.managerStatus).toBe(SIMULATED_STATUS)
    expect(payload.managerStatus).not.toBe("VERIFIED")
    expect(mocks.rpc).toHaveBeenCalledWith("admin_case_authorization_v1", expect.objectContaining({ p_case: caseId }))
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("admin_manager_access_command_v1")
    expect(simulatedAccessForCase(caseId)?.reference).toBe("RV-26-QATEST")
    expect(simulatedAccessForCase("66666666-6666-4666-8666-666666666666")).toBeNull()
  })
  it("denies a mismatched case identity before any mutation", async () => {
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_case_authorization_v1") {
        return {
          caseId, reference: "RV-26-KVCR8E",
          customerId: "22222222-2222-4222-8222-222222222222",
          businessId: "33333333-3333-4333-8333-333333333333",
          locationId: "44444444-4444-4444-8444-444444444444",
          track: "MANAGED", stage: "AUTHORIZATION_REQUIRED",
          emailMasked: "a***@example.com", membershipStatus: "verified",
          readiness: {}, readinessNote: "", agreements: [], authorizations: [], actions: [], managerAccess: null,
        }
      }
      throw new Error(`unexpected rpc ${name}`)
    })
    const mismatched = await managerPost(req({
      operation: "verify",
      caseId,
      caseRef: "RV-26-QATEST",
      simulated: true,
      accessLevel: "MANAGER",
      evidence: "Fixture rehearsal for Google Manager access.",
      confirmed: true,
      recordVersion: 0,
    }, {}, `${origin}/api/manager-access/command`))
    expect(mismatched.status).toBe(403)
    expect(await mismatched.text()).toMatch(/does not match the case being updated/)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["admin_case_authorization_v1"])
    expect(simulatedAccessForCase(caseId)).toBeNull()
  })
  it("refuses simulated Manager access on Meadow, production, or unknown identity", async () => {
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_case_authorization_v1") {
        return {
          caseId, reference: "RV-26-KVCR8E",
          customerId: "22222222-2222-4222-8222-222222222222",
          businessId: "33333333-3333-4333-8333-333333333333",
          locationId: "44444444-4444-4444-8444-444444444444",
          track: "MANAGED", stage: "AUTHORIZATION_REQUIRED",
          emailMasked: "a***@example.com", membershipStatus: "verified",
          readiness: {}, readinessNote: "", agreements: [], authorizations: [], actions: [], managerAccess: null,
        }
      }
      throw new Error(`unexpected rpc ${name}`)
    })
    const meadow = await managerPost(req({
      operation: "verify",
      caseId,
      caseRef: "RV-26-KVCR8E",
      simulated: true,
      accessLevel: "MANAGER",
      evidence: "Fixture rehearsal for Google Manager access.",
      confirmed: true,
      recordVersion: 0,
    }, {}, `${origin}/api/manager-access/command`))
    expect(meadow.status).toBe(403)
    expect(await meadow.text()).toMatch(/Meadow DEV case is preserved/)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["admin_case_authorization_v1"])
    mocks.rpc.mockClear()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_case_authorization_v1") {
        return {
          caseId, reference: "RV-26-QATEST",
          customerId: "22222222-2222-4222-8222-222222222222",
          businessId: "33333333-3333-4333-8333-333333333333",
          locationId: "44444444-4444-4444-8444-444444444444",
          track: "MANAGED", stage: "AUTHORIZATION_REQUIRED",
          emailMasked: "a***@example.com", membershipStatus: "verified",
          readiness: {}, readinessNote: "", agreements: [], authorizations: [], actions: [], managerAccess: null,
        }
      }
      throw new Error(`unexpected rpc ${name}`)
    })
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
    const unknown = await managerPost(req({
      operation: "verify",
      caseId,
      caseRef: "RV-26-QATEST",
      simulated: true,
      accessLevel: "MANAGER",
      evidence: "Fixture rehearsal for Google Manager access.",
      confirmed: true,
      recordVersion: 0,
    }, {}, `${origin}/api/manager-access/command`))
    expect(unknown.status).toBe(403)
    expect(await unknown.text()).toMatch(/not the canonical DEV project/)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["admin_case_authorization_v1"])
    mocks.rpc.mockClear()
    const genuineSimulated = await managerPost(req({
      operation: "verify",
      caseId,
      accessLevel: "MANAGER",
      evidence: "SIMULATED / DEV QA ONLY — not genuine Google verification. pasted",
      confirmed: true,
      recordVersion: 0,
    }, {}, `${origin}/api/manager-access/command`))
    expect(genuineSimulated.status).toBe(403)
    expect(await genuineSimulated.text()).toMatch(/cannot be recorded as genuine/)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it("refuses unapproved draft wording before agreement issuance", async () => {
    expect(authorizationArgs("create_agreement_action", createBody)).toBeNull()
    expect(authorizationArgs("create_agreement_action", {
      ...createBody,
      templateId: "oa-managed-service-agreement-v1-draft",
      templateVersion: "OA-DRAFT-2026-12-26.1",
    })).toMatchObject({ templateId: "oa-managed-service-agreement-v1-draft" })
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_case_authorization_v1") return fixtureAuth
      throw new Error(`unexpected rpc ${name}`)
    })
    expect((await authorizationCommand(req({
      ...createBody,
      templateId: "oa-managed-service-agreement-v1-draft",
      templateVersion: "OA-DRAFT-2026-12-26.1",
    }))).status).toBe(403)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["admin_case_authorization_v1"])
  })

  it("refuses labelled DEV isolated templates on a non-designated canonical DEV Review case", async () => {
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_case_authorization_v1") return { ...fixtureAuth, reference: "RV-26-ABCDEF" }
      throw new Error(`unexpected rpc ${name}`)
    })
    const response = await authorizationCommand(req(issuedBody))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ message: expect.stringMatching(/not an approved operative version/) })
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["admin_case_authorization_v1"])
  })

  it("issues a labelled DEV isolated template on RV-26-ZEPMNB with the server-loaded identity", async () => {
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    mockIssueRpcs({
      status: "success", id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", replay: false, expiresAt: createBody.expiresAt,
    }, {
      ...fixtureAuth,
      caseId: zepmnbIds.caseId,
      reference: "RV-26-ZEPMNB",
      customerId: zepmnbIds.customerId,
      businessId: zepmnbIds.businessId,
      locationId: zepmnbIds.locationId,
      emailMasked: "a***@example.com",
    }, {
      detail: { business: "Harbour QA Two — DEV Fictional" },
      location: { record: { name: null } },
    })
    const response = await authorizationCommand(req({ ...issuedBody, caseId: zepmnbIds.caseId }))
    expect(response.status).toBe(200)
    const payload = mocks.rpc.mock.calls.find(call => call[0] === "admin_authorization_command_v1")?.[1] as {
      p_data: { bodyText: string }
    }
    expect(payload.p_data.bodyText).toContain("Issued operational template: oa-managed-service-agreement-v1-dev-isolated")
    expect(payload.p_data.bodyText).toContain("DEV-only fictional agreement")
    expect(mocks.rpc.mock.calls.map(call => call[0])).toContain("admin_case_communications_v1")
    expect(JSON.stringify(mocks.rpc.mock.calls.find(call => call[0] === "admin_authorization_command_v1"))).not.toContain(TEST_OPERATIONAL_RECIPIENT)
  })

  it("refuses isolated templates when hosted IDs are valid UUIDs but not the designated fixture", async () => {
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    mockIssueRpcs({ status: "success" }, {
      ...fixtureAuth,
      customerId: "22222222-2222-4222-8222-222222222222",
      businessId: "33333333-3333-4333-8333-333333333333",
      locationId: "44444444-4444-4444-8444-444444444444",
    })
    const response = await authorizationCommand(req(issuedBody))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ message: expect.stringMatching(/not an approved operative version/) })
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("admin_authorization_command_v1")
  })

  it("refuses isolated templates when DEV_QA_OPERATIONAL_RECIPIENT_EMAIL is missing", async () => {
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    vi.stubEnv("DEV_QA_OPERATIONAL_RECIPIENT_EMAIL", "")
    mockIssueRpcs({ status: "success" })
    const response = await authorizationCommand(req(issuedBody))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ message: expect.stringMatching(/not an approved operative version/) })
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("admin_authorization_command_v1")
  })

  it("refuses a verified non-Meadow recipient that is not the approved controlled QA mailbox", async () => {
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    mockIssueRpcs({ status: "success" }, fixtureAuth, {
      communications: { status: "success", verifiedEmail: "alex@example.com", verifiedEmailSuppressed: false },
    })
    const response = await authorizationCommand(req(issuedBody))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ message: expect.stringMatching(/not an approved operative version/) })
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("admin_authorization_command_v1")
  })

  it("refuses DEV isolated templates when the loaded fixture recipient is not verified", async () => {
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_case_authorization_v1") {
        return { ...fixtureAuth, membershipStatus: "unverified" }
      }
      throw new Error(`unexpected rpc ${name}`)
    })
    const response = await authorizationCommand(req(issuedBody))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ message: expect.stringMatching(/not an approved operative version/) })
  })

  it("refuses DEV isolated templates on Meadow and outside canonical DEV", async () => {
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_case_authorization_v1") return { ...fixtureAuth, reference: "RV-26-KVCR8E" }
      throw new Error(`unexpected rpc ${name}`)
    })
    const meadow = await authorizationCommand(req(issuedBody))
    expect(meadow.status).toBe(403)
    expect(await meadow.json()).toMatchObject({ message: expect.stringMatching(/not an approved operative version/) })
    mocks.rpc.mockReset()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_case_authorization_v1") return { ...fixtureAuth, reference: "RV-26-ABCDEF" }
      throw new Error(`unexpected rpc ${name}`)
    })
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
    const unknown = await authorizationCommand(req(issuedBody))
    expect(unknown.status).toBe(403)
    expect(await unknown.json()).toMatchObject({ message: expect.stringMatching(/not an approved operative version/) })
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["admin_case_authorization_v1"])
  })

  it("ignores arbitrary client wording and issues the selected template on the designated fixture", async () => {
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    mockIssueRpcs({ status: "success", id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", replay: false, expiresAt: createBody.expiresAt })
    const response = await authorizationCommand(req({
      ...issuedBody,
      title: "Attacker title for this snapshot",
      bodyText: "Attacker body that is long enough to pass client length checks.",
      scopeText: "Attacker scope text that is long enough.",
    }))
    expect(response.status).toBe(200)
    const payload = mocks.rpc.mock.calls.find(call => call[0] === "admin_authorization_command_v1")?.[1] as {
      p_data: { title: string; bodyText: string }
    }
    expect(payload.p_data.title).toContain("DEV isolated fixture")
    expect(payload.p_data.bodyText).toContain("Issued operational template:")
    expect(payload.p_data.bodyText).not.toContain("Attacker body")
  })

  it("does not treat masked email as isolated-template authority", () => {
    const source = readFileSync(new URL("./command.ts", import.meta.url), "utf8")
    expect(source).not.toContain("emailMasked")
    expect(source).toContain("loadOperationalIsolatedDecision")
  })
})

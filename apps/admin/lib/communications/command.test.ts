import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@/lib/auth/backend", async original => ({ ...await original<typeof import("@/lib/auth/backend")>(), backend: () => mocks }))

import { communicationsCommand } from "./command"
import { sessionCookie } from "@/lib/auth/config"
import { deriveCommunicationActionId, prepareCommunicationAccessLink } from "./link"
import { DEV_QA_OPERATIONAL_IDENTITIES } from "../dev-qa/operational-isolated"

const origin = "https://admin.profilerelaunch.com"
const key = "33333333-3333-4333-8333-333333333333"
const caseId = "55555555-5555-4555-8555-555555555555"
const TEST_OPERATIONAL_RECIPIENT = "qa-operational-fixture@example.test"
const qatestIds = DEV_QA_OPERATIONAL_IDENTITIES["RV-26-QATEST"]
const zepmnbIds = DEV_QA_OPERATIONAL_IDENTITIES["RV-26-ZEPMNB"]

function stubDevelopMailLane() {
  const branch = "https://profilerelaunch-admin-git-develop-clientcove.vercel.app"
  vi.stubEnv("VERCEL_ENV", "preview")
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "develop")
  vi.stubEnv("VERCEL_BRANCH_URL", new URL(branch).hostname)
  vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
  vi.stubEnv("CUSTOMER_ORIGIN", "https://profilerelaunch-customer-git-develop-clientcove.vercel.app")
  vi.stubEnv("AWS_EVIDENCE_BUCKET", "profilerelaunch-evidence-dev-01")
  vi.stubEnv("COMMUNICATIONS_SEND_ENABLED", "true")
  vi.stubEnv("JOB_PROVIDER_MODE", "production")
  vi.stubEnv("RESEND_API_KEY", "re_test_key")
  vi.stubEnv("COMMUNICATIONS_FROM_EMAIL", "ops@example.com")
  vi.stubEnv("DEV_QA_OPERATIONAL_RECIPIENT_EMAIL", TEST_OPERATIONAL_RECIPIENT)
  return branch
}

function req(body: unknown, headers: Record<string, string> = {}, url = origin) {
  return new NextRequest(`${url}/api/operations/communications`, {
    method: "POST",
    headers: { origin: url, "content-type": "application/json", "idempotency-key": key, cookie: `${sessionCookie}=${"a".repeat(64)}`, ...headers },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.stubEnv("ADMIN_AUTH_ENABLED", "true")
  vi.stubEnv("ADMIN_ORIGIN", origin)
  vi.stubEnv("CUSTOMER_ORIGIN", "https://customer.profilerelaunch.com")
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co")
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
  vi.stubEnv("COMMUNICATIONS_LINK_SECRET", "communication-link-secret-for-tests-32b")
  mocks.rpc.mockReset()
})
afterEach(() => vi.unstubAllEnvs())

describe("communications admin commands", () => {
  it.each([
    ["a mistyped case reference", { operation: "draft", caseId: "PR-26-ABC123", templateKey: "CASE_UPDATE" }],
    ["an empty case reference", { operation: "draft", caseId: "", templateKey: "CASE_UPDATE" }],
    ["a mistyped evidence request", { operation: "draft", caseId, templateKey: "EVIDENCE_REQUEST", evidenceRequestId: "req-7" }],
    ["a malformed communication", { operation: "review", communicationId: "not-a-uuid", version: 1 }],
  ])("answers %s as a field problem and never reaches the database", async (_label, body) => {
    const response = await communicationsCommand(req(body))
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ message: "Check the fields before saving." })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("drafts through the server command and rejects unknown operations", async () => {
    mocks.rpc.mockResolvedValue({ status: "success" })
    const ok = await communicationsCommand(req({
      operation: "draft", templateKey: "EVIDENCE_REQUEST", caseId, evidenceRequestId: key,
    }))
    expect(ok.status).toBe(200)
    expect(await ok.json()).toMatchObject({ message: expect.stringMatching(/has not been sent/) })
    const expectedActionId = deriveCommunicationActionId(key)
    const expectedHash = prepareCommunicationAccessLink(expectedActionId, process.env, 1)?.tokenHash
    expect(mocks.rpc).toHaveBeenCalledWith("admin_communication_command_v1", expect.objectContaining({
      p_operation: "draft",
      p_request: key,
      p_payload: expect.objectContaining({
        customerOrigin: "https://customer.profilerelaunch.com",
        actionId: expectedActionId,
        secretHash: expectedHash,
        linkKeyVersion: 1,
      }),
    }))
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toMatch(/#t=/)
    const denied = await communicationsCommand(req({ operation: "send_now", html: "<script>alert(1)</script>" }))
    expect(denied.status).toBe(400)
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toMatch(/send_now|<script>/)
  })

  it("accepts both authorised preview hostnames and rejects the others", async () => {
    const branch = "https://profilerelaunch-admin-git-develop-clientcove.vercel.app"
    const deployment = "https://profilerelaunch-admin-kj0yz08w5-clientcove.vercel.app"
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_BRANCH_URL", new URL(branch).hostname)
    vi.stubEnv("VERCEL_URL", new URL(deployment).hostname)
    mocks.rpc.mockResolvedValue({ status: "success" })
    const draft = { operation: "draft", templateKey: "EVIDENCE_REQUEST", caseId, evidenceRequestId: key }
    for (const permitted of [branch, deployment]) {
      expect((await communicationsCommand(req(draft, {}, permitted))).status).toBe(200)
    }
    expect(mocks.rpc).toHaveBeenCalledTimes(2)
    mocks.rpc.mockClear()
    expect((await communicationsCommand(req(draft, { origin: branch }, deployment))).status).toBe(403)
    for (const forbidden of ["https://dev-hooks.profilerelaunch.com", "https://not-a-real-preview.vercel.app", origin]) {
      expect((await communicationsCommand(req(draft, {}, forbidden))).status).toBe(403)
    }
    expect(mocks.rpc).not.toHaveBeenCalled()
    vi.stubEnv("VERCEL_ENV", "production")
    expect((await communicationsCommand(req(draft))).status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })

  it("requires the development customer portal before drafting an evidence request on the DEV lane", async () => {
    const branch = "https://profilerelaunch-admin-git-develop-clientcove.vercel.app"
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "develop")
    vi.stubEnv("VERCEL_BRANCH_URL", new URL(branch).hostname)
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    vi.stubEnv("CUSTOMER_ORIGIN", "https://customer.profilerelaunch.com")
    const response = await communicationsCommand(req({
      operation: "draft", templateKey: "EVIDENCE_REQUEST", caseId, evidenceRequestId: key,
    }, {}, branch))
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ message: "The customer site origin must be the development customer portal." })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("refuses a draft or a review when the preview settings are missing and does not send", async () => {
    vi.stubEnv("CUSTOMER_ORIGIN", "")
    const missingOrigin = await communicationsCommand(req({
      operation: "draft", templateKey: "EVIDENCE_REQUEST", caseId, evidenceRequestId: key,
    }))
    expect(missingOrigin.status).toBe(503)
    expect(await missingOrigin.json()).toEqual({ message: "The customer site origin is not configured." })
    vi.stubEnv("CUSTOMER_ORIGIN", "https://customer.profilerelaunch.com")
    vi.stubEnv("COMMUNICATIONS_LINK_SECRET", "")
    const missingSecret = await communicationsCommand(req({
      operation: "draft", templateKey: "EVIDENCE_REQUEST", caseId, evidenceRequestId: key,
    }))
    expect(missingSecret.status).toBe(503)
    const missingSecretBody = await missingSecret.json()
    expect(missingSecretBody).toEqual({ message: "The secure upload link secret is not configured." })
    expect(JSON.stringify(missingSecretBody)).not.toMatch(/communication-link-secret/)
    vi.stubEnv("COMMUNICATIONS_LINK_SECRET", "communication-link-secret-for-tests-32b")
    const missingSender = await communicationsCommand(req({ operation: "review", communicationId: key, version: 1 }))
    expect(missingSender.status).toBe(503)
    expect(await missingSender.json()).toEqual({ message: "The outbound sender address is not configured." })
    const queued = await communicationsCommand(req({ operation: "queue", communicationId: key, version: 1 }))
    expect(queued.status).toBe(403)
    expect(await queued.json()).toMatchObject({ message: expect.stringMatching(/not enabled yet/) })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("does not forward browser wording on a draft or a review", async () => {
    mocks.rpc.mockResolvedValue({ status: "success" })
    vi.stubEnv("COMMUNICATIONS_FROM_EMAIL", "ops@example.com")
    const drafted = await communicationsCommand(req({
      operation: "draft", templateKey: "EVIDENCE_REQUEST", caseId, evidenceRequestId: key,
      subject: "Attacker subject", bodyText: "Attacker body https://evil.example", recipient: "other@example.com", html: "<b>no</b>",
    }))
    expect(drafted.status).toBe(200)
    expect(mocks.rpc.mock.calls[0][1].p_payload).toEqual(expect.not.objectContaining({
      subject: "Attacker subject", bodyText: expect.any(String), recipient: "other@example.com", html: expect.any(String),
    }))
    expect(mocks.rpc.mock.calls[0][1].p_payload).toEqual(expect.objectContaining({
      customerOrigin: "https://customer.profilerelaunch.com",
      templateKey: "EVIDENCE_REQUEST",
      evidenceRequestId: key,
    }))
    const reviewed = await communicationsCommand(req({
      operation: "review", communicationId: key, version: 1,
      subject: "Changed after review", bodyText: "Changed body", recipient: "other@example.com",
    }))
    expect(reviewed.status).toBe(200)
    expect(mocks.rpc.mock.calls[1][1].p_payload).toEqual(expect.objectContaining({ fromAddress: "ops@example.com" }))
    expect(mocks.rpc.mock.calls[1][1].p_payload).toEqual(expect.not.objectContaining({
      subject: "Changed after review", bodyText: "Changed body", recipient: "other@example.com",
    }))
  })

  it("does not accept a queue payload that tries to change the snapshot", async () => {
    mocks.rpc.mockResolvedValue({ status: "denied" })
    const denied = await communicationsCommand(req({
      operation: "queue", communicationId: key, version: 2, recipient: "other@example.com",
    }))
    expect(denied.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(JSON.stringify(await denied.json())).not.toMatch(/RESEND_API_KEY|otp/i)
  })

  it("replays the same idempotency-key into the same secure action identity", async () => {
    mocks.rpc.mockResolvedValue({ status: "success" })
    const body = { operation: "draft", templateKey: "EVIDENCE_REQUEST", caseId, evidenceRequestId: key }
    const first = await communicationsCommand(req(body))
    const second = await communicationsCommand(req(body))
    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledTimes(2)
    const payload1 = mocks.rpc.mock.calls[0][1].p_payload as { actionId: string; secretHash: string; linkKeyVersion: number }
    const payload2 = mocks.rpc.mock.calls[1][1].p_payload as { actionId: string; secretHash: string; linkKeyVersion: number }
    expect(payload1.actionId).toBe(deriveCommunicationActionId(key))
    expect(payload1.actionId).toBe(payload2.actionId)
    expect(payload1.secretHash).toBe(payload2.secretHash)
    expect(payload1.linkKeyVersion).toBe(1)
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toMatch(/#t=/)
  })

  it("does not let the browser supply a sender address or action identity", async () => {
    mocks.rpc.mockResolvedValue({ status: "success" })
    vi.stubEnv("COMMUNICATIONS_FROM_EMAIL", "ops@example.com")
    const drafted = await communicationsCommand(req({
      operation: "draft", templateKey: "EVIDENCE_REQUEST", caseId, evidenceRequestId: key,
      actionId: "99999999-9999-4999-8999-999999999999", fromAddress: "attacker@example.com",
      replyTo: "attacker@example.com", replyToAddress: "attacker@example.com",
    }))
    expect(drafted.status).toBe(200)
    expect(mocks.rpc.mock.calls[0][1].p_payload).toEqual(expect.objectContaining({
      actionId: deriveCommunicationActionId(key),
    }))
    expect(mocks.rpc.mock.calls[0][1].p_payload).not.toEqual(expect.objectContaining({
      fromAddress: "attacker@example.com",
    }))
    expect(mocks.rpc.mock.calls[0][1].p_payload).not.toHaveProperty("replyTo")
    expect(mocks.rpc.mock.calls[0][1].p_payload).not.toHaveProperty("replyToAddress")
    expect(mocks.rpc.mock.calls[0][1].p_payload).not.toHaveProperty("serverReplyTo")
    mocks.rpc.mockClear()
    vi.stubEnv("COMMUNICATIONS_REPLY_TO_EMAIL", "cases@profilerelaunch.com")
    vi.stubEnv("COMMUNICATIONS_REPLY_TO_CONFIRMED", "monitored")
    const monitored = await communicationsCommand(req({
      operation: "draft", templateKey: "EVIDENCE_REQUEST", caseId, evidenceRequestId: key,
      serverReplyTo: "attacker@example.com", replyTo: "attacker@example.com",
    }))
    expect(monitored.status).toBe(200)
    expect(mocks.rpc.mock.calls[0][1].p_payload).toEqual(expect.objectContaining({
      serverReplyTo: "cases@profilerelaunch.com",
    }))
    expect(mocks.rpc.mock.calls[0][1].p_payload).not.toHaveProperty("replyTo")
    const reviewed = await communicationsCommand(req({
      operation: "review", communicationId: key, version: 1, fromAddress: "attacker@example.com",
    }))
    expect(reviewed.status).toBe(200)
    expect(mocks.rpc.mock.calls[1][1].p_payload).toEqual(expect.objectContaining({
      fromAddress: "ops@example.com",
    }))
  })

  it("records provider acceptance without a control that marks delivery", async () => {
    mocks.rpc.mockResolvedValue({ status: "success", deliveryStatus: "PROVIDER_ACCEPTED" })
    const recorded = await communicationsCommand(req({
      operation: "reconcile_acceptance",
      caseId,
      communicationId: key,
      version: 2,
      providerMessageId: "msg_reconcile",
      reason: "Provider dashboard shows this message id.",
    }))
    expect(recorded.status).toBe(200)
    expect(await recorded.json()).toEqual({
      message: "Provider acceptance was recorded. Delivery is not confirmed, and the message was not sent again.",
    })
    expect(mocks.rpc).toHaveBeenCalledWith("admin_communication_reconcile_acceptance_v1", expect.objectContaining({
      p_case: caseId,
      p_communication: key,
      p_version: 2,
      p_provider_message_id: "msg_reconcile",
      p_reason: "Provider dashboard shows this message id.",
    }))
    mocks.rpc.mockResolvedValue({ status: "success", deliveryStatus: "DELIVERED" })
    const applied = await communicationsCommand(req({
      operation: "reconcile_acceptance",
      caseId,
      communicationId: key,
      version: 3,
      providerMessageId: "msg_delivered",
      reason: "The provider id was confirmed in the dashboard.",
    }))
    expect(applied.status).toBe(200)
    expect(await applied.json()).toEqual({
      message: "Provider delivery evidence already on record was applied. This action did not mark the message delivered.",
    })
    mocks.rpc.mockClear()
    const marked = await communicationsCommand(req({ operation: "mark_delivered", communicationId: key, version: 1 }))
    expect(marked.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("returns after the email is queued while a hanging mail provider is not awaited", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("SUPABASE_URL", "https://cxwwekdzkkjjbiyofrov.supabase.co")
    vi.stubEnv("AWS_EVIDENCE_BUCKET", "profilerelaunch-evidence-prod-euw2-337909767363")
    vi.stubEnv("COMMUNICATIONS_SEND_ENABLED", "true")
    vi.stubEnv("JOB_WORKER_ENABLED", "true")
    vi.stubEnv("JOB_PROVIDER_MODE", "production")
    vi.stubEnv("RESEND_API_KEY", "re_test_key")
    vi.stubEnv("COMMUNICATIONS_FROM_EMAIL", "ops@example.com")
    vi.stubEnv("JOB_WORKER_CADENCE_SECONDS", "300")
    const source = readFileSync(new URL("./command.ts", import.meta.url), "utf8")
    expect(source).not.toContain("wakeDevMailDispatch")
    expect(source).not.toContain("runDevMailDispatchWorker")
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name.startsWith("dev_mail_dispatch_") || name === "communication_begin_provider_attempt_v1") return new Promise(() => {})
      if (name === "admin_communication_list_v1") {
        return { communications: [{ id: key, caseId, recipient: "ops@example.com" }] }
      }
      if (name === "admin_case_flow_facts_v1") {
        return { cases: [{ caseId, communications: [{ id: key, customerActionId: null }] }] }
      }
      return { status: "success" }
    })
    const pending = communicationsCommand(req({ operation: "queue", communicationId: key, version: 1 }))
    const response = await Promise.race([
      pending,
      new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error("queue waited for the mail provider")), 800)),
    ])
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ message: "The communication was queued for the durable email worker." })
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual([
      "admin_communication_list_v1",
      "admin_case_flow_facts_v1",
      "admin_communication_command_v1",
    ])
    expect(mocks.rpc.mock.calls[2][1]).toEqual(expect.objectContaining({
      p_operation: "queue",
      p_payload: expect.objectContaining({
        sendEnabled: true,
        customerOrigin: "https://customer.profilerelaunch.com",
      }),
    }))
  })

  it("drafts branded authorization mail from the issued action, not browser wording", async () => {
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const versionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    vi.stubEnv("COMMUNICATIONS_FROM_EMAIL", "ops@example.com")
    vi.stubEnv("COMMUNICATIONS_REPLY_TO_EMAIL", "support@profilerelaunch.com")
    vi.stubEnv("COMMUNICATIONS_REPLY_TO_CONFIRMED", "monitored")
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_case_authorization_v1") {
        return {
          reference: "RV-26-QATEST",
          actions: [{
            id: actionId,
            status: "OPEN",
            agreementVersionId: versionId,
            expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
          }],
          agreements: [{ id: versionId, kind: "SERVICE_AGREEMENT" }],
        }
      }
      if (name === "admin_case_detail_v1") return { business: "North Harbour Clinic" }
      if (name === "admin_draft_authorization_request_v1") {
        return { status: "success", id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", version: 1 }
      }
      throw new Error(`unexpected rpc ${name}`)
    })
    const response = await communicationsCommand(req({
      operation: "draft_authorization",
      caseId,
      actionId,
      subject: "Attacker subject",
      bodyText: "Attacker body for this case",
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      version: 1,
      message: expect.stringMatching(/drafted for review/),
    })
    const payload = mocks.rpc.mock.calls.find(call => call[0] === "admin_draft_authorization_request_v1")?.[1] as {
      p_payload: { subject: string; bodyText: string; bodyHtml: string; customerOrigin: string }
    }
    expect(payload.p_payload.subject).toContain("Your service agreement is ready")
    expect(payload.p_payload.subject).toContain("RV-26-QATEST")
    expect(payload.p_payload.bodyText).not.toContain("Attacker body")
    expect(payload.p_payload.bodyText).toContain("https://customer.profilerelaunch.com/portal/cases/RV-26-QATEST/service")
    expect(payload.p_payload.bodyHtml).not.toContain("#t=")
    expect(payload.p_payload.bodyHtml).not.toContain("/action/")
    expect(payload.p_payload.customerOrigin).toBe("https://customer.profilerelaunch.com")
  })

  it("refuses to draft an isolated authorization request for a verified non-QA recipient", async () => {
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const versionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    vi.stubEnv("DEV_QA_OPERATIONAL_RECIPIENT_EMAIL", TEST_OPERATIONAL_RECIPIENT)
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_case_authorization_v1") {
        return {
          caseId: qatestIds.caseId,
          reference: "RV-26-QATEST",
          customerId: qatestIds.customerId,
          businessId: qatestIds.businessId,
          locationId: qatestIds.locationId,
          track: "MANAGED",
          membershipStatus: "verified",
          actions: [{
            id: actionId,
            status: "OPEN",
            agreementVersionId: versionId,
            expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
          }],
          agreements: [{
            id: versionId,
            kind: "SERVICE_AGREEMENT",
            title: "ProfileRelaunch operational service agreement (DEV isolated fixture)",
            body: "This wording is a DEV-only fictional agreement for the designated isolated fixture.",
          }],
        }
      }
      if (name === "admin_case_communications_v1") {
        return { status: "success", verifiedEmail: "alex@example.com", verifiedEmailSuppressed: false }
      }
      if (name === "admin_case_detail_v1") return { business: "North Harbour Clinic" }
      if (name === "admin_record_detail_v1") return { record: { name: "High Street" } }
      throw new Error(`unexpected rpc ${name}`)
    })
    const response = await communicationsCommand(req({
      operation: "draft_authorization",
      caseId: qatestIds.caseId,
      actionId,
    }))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ message: expect.stringMatching(/cannot be drafted for this recipient/) })
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("admin_draft_authorization_request_v1")
  })

  it("refuses to queue an isolated authorization request from the persisted action, not browser wording", async () => {
    const communicationId = key
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const versionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    const branch = stubDevelopMailLane()
    mocks.rpc.mockImplementation(async (name: string) => {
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
    const response = await communicationsCommand(req({
      operation: "queue",
      communicationId,
      version: 1,
      recipient: TEST_OPERATIONAL_RECIPIENT,
      subject: "ProfileRelaunch operational service agreement (DEV isolated fixture)",
      bodyText: "This wording is a DEV-only fictional agreement for the designated isolated fixture.",
    }, {}, branch))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ message: expect.stringMatching(/cannot be dispatched to this recipient/) })
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("admin_communication_command_v1")
  })

  it("queues a branded authorization request on ZEPMNB when the persisted fixture and recipient match", async () => {
    const communicationId = key
    const actionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const versionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    const branch = stubDevelopMailLane()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_communication_list_v1") {
        return {
          communications: [{
            id: communicationId,
            caseId: zepmnbIds.caseId,
            recipient: TEST_OPERATIONAL_RECIPIENT,
            subject: "Your service agreement is ready",
            bodyText: "Please review the agreement in your portal.",
          }],
        }
      }
      if (name === "admin_case_flow_facts_v1") {
        return {
          cases: [{
            caseId: zepmnbIds.caseId,
            communications: [{ id: communicationId, customerActionId: actionId }],
          }],
        }
      }
      if (name === "admin_case_authorization_v1") {
        return {
          caseId: zepmnbIds.caseId,
          reference: "RV-26-ZEPMNB",
          customerId: zepmnbIds.customerId,
          businessId: zepmnbIds.businessId,
          locationId: zepmnbIds.locationId,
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
      if (name === "admin_case_communications_v1") {
        return { status: "success", verifiedEmail: TEST_OPERATIONAL_RECIPIENT, verifiedEmailSuppressed: false }
      }
      if (name === "admin_case_detail_v1") return { business: "Harbour QA Two — DEV Fictional" }
      if (name === "admin_record_detail_v1") return { record: { name: null } }
      if (name === "admin_communication_command_v1") return { status: "success" }
      throw new Error(`unexpected rpc ${name}`)
    })
    const response = await communicationsCommand(req({
      operation: "queue",
      communicationId,
      caseId: zepmnbIds.caseId,
      version: 1,
      subject: "Your service agreement is ready",
      bodyText: "Please review the agreement in your portal.",
    }, {}, branch))
    expect(response.status).toBe(200)
    expect(mocks.rpc.mock.calls.map(call => call[0])).toContain("admin_communication_command_v1")
    expect(JSON.stringify(mocks.rpc.mock.calls.find(call => call[0] === "admin_communication_command_v1"))).not.toContain(TEST_OPERATIONAL_RECIPIENT)
  })

  it("refuses to queue when the persisted communication cannot be confirmed", async () => {
    const branch = stubDevelopMailLane()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_communication_list_v1") return { communications: [] }
      throw new Error(`unexpected rpc ${name}`)
    })
    const response = await communicationsCommand(req({
      operation: "queue",
      communicationId: key,
      version: 1,
    }, {}, branch))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ message: expect.stringMatching(/records can be confirmed/) })
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("admin_communication_command_v1")
  })

  it("refuses to queue when the requested case does not match the persisted communication", async () => {
    const branch = stubDevelopMailLane()
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_communication_list_v1") {
        return { communications: [{ id: key, caseId: qatestIds.caseId, recipient: TEST_OPERATIONAL_RECIPIENT }] }
      }
      throw new Error(`unexpected rpc ${name}`)
    })
    const response = await communicationsCommand(req({
      operation: "queue",
      communicationId: key,
      caseId: zepmnbIds.caseId,
      version: 1,
    }, {}, branch))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ message: expect.stringMatching(/records can be confirmed/) })
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("admin_communication_command_v1")
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { sessionCookie } from "../auth/config"
import { APPROVED_TELLOYA_BODY_SHA256, HOSTED_TELLOYA_AGREEMENT } from "./approved-catalogue-package"
import { CLEAN_DEV_SUPABASE_URL, ROLLBACK_DEV_SUPABASE_URL } from "./dev-clean-r2-restore-gate"

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("../auth/backend", async original => ({
  ...await original<typeof import("../auth/backend")>(),
  backend: () => mocks,
  tokenHash: (value: string) => `hash:${value}`,
}))
import { cleanDevCatalogueRestoreCommand, RESTORE_RPC } from "./dev-clean-r2-restore-command"

const origin = "https://profilerelaunch-admin-git-preview-clientcove.vercel.app"
const key = "44444444-4444-4444-8444-444444444444"
const branch = "ops/clean-dev-admin-auth-preview"
const token = "a".repeat(64)

function req(body: unknown, options: {
  origin?: string
  requestOrigin?: string
  token?: string
  idempotency?: string
  contentType?: string
} = {}) {
  return new NextRequest(`${options.requestOrigin ?? origin}/api/operations/clean-dev-catalogue-restore`, {
    method: "POST",
    headers: {
      origin: options.origin ?? origin,
      "content-type": options.contentType ?? "application/json",
      "idempotency-key": options.idempotency ?? key,
      cookie: `${sessionCookie}=${options.token ?? token}`,
    },
    body: JSON.stringify(body),
  })
}

const validBody = { confirm: true, targetProjectRef: "zxrpyhqjlkkyjphctiam" }

function stubCleanDevPreview() {
  vi.stubEnv("VERCEL_ENV", "preview")
  vi.stubEnv("VERCEL_BRANCH_URL", "profilerelaunch-admin-git-preview-clientcove.vercel.app")
  vi.stubEnv("VERCEL_URL", "profilerelaunch-admin-random-clientcove.vercel.app")
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", branch)
  vi.stubEnv("ADMIN_AUTH_ENABLED", "true")
  vi.stubEnv("ADMIN_CLEAN_DEV_PREVIEW_AUTH", "true")
  vi.stubEnv("ADMIN_CLEAN_DEV_PREVIEW_BRANCH", branch)
  vi.stubEnv("ADMIN_CLEAN_DEV_CATALOGUE_RESTORE", "true")
  vi.stubEnv("SUPABASE_URL", CLEAN_DEV_SUPABASE_URL)
  vi.stubEnv("SUPABASE_SECRET_KEY", "test")
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test")
}

beforeEach(() => {
  mocks.rpc.mockReset()
  stubCleanDevPreview()
})
afterEach(() => vi.unstubAllEnvs())

describe("authenticated clean DEV catalogue restore command", () => {
  it("restores through the audited RPC with the bound Admin session hash", async () => {
    mocks.rpc.mockResolvedValue({
      status: "restored",
      contentHash: HOSTED_TELLOYA_AGREEMENT.contentHash,
      bodySha: APPROVED_TELLOYA_BODY_SHA256,
      statuses: ["confirmed", "confirmed", "confirmed", "confirmed", "confirmed", "confirmed"],
      snapshot: { telloyaPlans: 3, sharedApproved: 6 },
    })
    const response = await cleanDevCatalogueRestoreCommand(req(validBody))
    expect(response.status).toBe(200)
    const payload = await response.json()
    expect(payload.status).toBe("restored")
    expect(payload.contentHash).toBe(HOSTED_TELLOYA_AGREEMENT.contentHash)
    expect(mocks.rpc).toHaveBeenCalledWith(RESTORE_RPC, expect.objectContaining({
      p_token: `hash:${token}`,
      p_request: key,
    }))
    const args = mocks.rpc.mock.calls[0][1] as Record<string, unknown>
    expect(args).not.toHaveProperty("p_expected_body_sha")
    expect(args).not.toHaveProperty("p_expected_content_hash")
    expect(Buffer.byteLength(args.p_body as string, "utf8")).toBe(9986)
    expect(args.p_cancellation as string).toHaveLength(888)
    expect(args.p_body as string).not.toContain("TELLOYA-OPS-DEV-R1-DISPOSABLE")
  })

  it("treats repeated execution as already restored or replay", async () => {
    mocks.rpc.mockResolvedValue({
      status: "already_restored",
      contentHash: HOSTED_TELLOYA_AGREEMENT.contentHash,
      bodySha: APPROVED_TELLOYA_BODY_SHA256,
    })
    expect((await cleanDevCatalogueRestoreCommand(req(validBody))).status).toBe(200)
    mocks.rpc.mockResolvedValue({
      status: "replay",
      contentHash: HOSTED_TELLOYA_AGREEMENT.contentHash,
      bodySha: APPROVED_TELLOYA_BODY_SHA256,
    })
    expect((await cleanDevCatalogueRestoreCommand(req(validBody))).status).toBe(200)
  })

  it("rejects unauthorised callers and incorrect environment targeting", async () => {
    expect((await cleanDevCatalogueRestoreCommand(req(validBody, { token: "bad" }))).status).toBe(401)
    expect((await cleanDevCatalogueRestoreCommand(req(validBody, { origin: "https://evil.example" }))).status).toBe(403)
    vi.stubEnv("SUPABASE_URL", ROLLBACK_DEV_SUPABASE_URL)
    expect((await cleanDevCatalogueRestoreCommand(req(validBody))).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("rejects Production targeting and live external capability flags", async () => {
    vi.stubEnv("SUPABASE_URL", "https://cxwwekdzkkjjbiyofrov.supabase.co")
    expect((await cleanDevCatalogueRestoreCommand(req(validBody))).status).toBe(403)
    stubCleanDevPreview()
    vi.stubEnv("COMMUNICATIONS_SEND_ENABLED", "true")
    expect((await cleanDevCatalogueRestoreCommand(req(validBody))).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it("rejects missing confirmation and missing restore RPC outcomes", async () => {
    expect((await cleanDevCatalogueRestoreCommand(req({ confirm: false, targetProjectRef: "zxrpyhqjlkkyjphctiam" }))).status).toBe(400)
    mocks.rpc.mockResolvedValue({ status: "unknown_function" })
    expect((await cleanDevCatalogueRestoreCommand(req(validBody))).status).toBe(503)
    mocks.rpc.mockRejectedValue(new Error("rpc missing"))
    expect((await cleanDevCatalogueRestoreCommand(req(validBody))).status).toBe(503)
  })

  it("fails closed on partial/hash mismatch responses", async () => {
    mocks.rpc.mockResolvedValue({ status: "hash_mismatch", field: "body" })
    expect((await cleanDevCatalogueRestoreCommand(req(validBody))).status).toBe(409)
    mocks.rpc.mockResolvedValue({ status: "partial_state", field: "telloya_agreement" })
    expect((await cleanDevCatalogueRestoreCommand(req(validBody))).status).toBe(409)
    mocks.rpc.mockResolvedValue({ status: "stale_config", field: "telloya_plans" })
    expect((await cleanDevCatalogueRestoreCommand(req(validBody))).status).toBe(409)
    mocks.rpc.mockResolvedValue({ status: "busy" })
    expect((await cleanDevCatalogueRestoreCommand(req(validBody))).status).toBe(409)
    mocks.rpc.mockResolvedValue({ status: "ledger_mismatch" })
    expect((await cleanDevCatalogueRestoreCommand(req(validBody))).status).toBe(409)
    mocks.rpc.mockResolvedValue({
      status: "restored",
      contentHash: "0".repeat(64),
      bodySha: APPROVED_TELLOYA_BODY_SHA256,
    })
    expect((await cleanDevCatalogueRestoreCommand(req(validBody))).status).toBe(503)
  })
})

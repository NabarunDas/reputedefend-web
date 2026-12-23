import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("../auth/backend", () => ({ backend: () => ({ rpc: mocks.rpc }) }))

import {
  attachBrandedReceptionistReviewMail,
  TELLOYA_RECEPTIONIST_REVIEW_ATTACH_FAILED,
} from "./receptionist-review-mail"

const communicationId = "1ddf51c9-6a21-438d-b161-cc2d3473a6fc"
const origin = "https://profilerelaunch-customer-git-develop-acme.vercel.app"

beforeEach(() => {
  mocks.rpc.mockReset()
  vi.stubEnv("VERCEL_BRANCH_URL", "profilerelaunch-admin-git-develop-acme.vercel.app")
})
afterEach(() => vi.unstubAllEnvs())

describe("receptionist review branded attach", () => {
  it("attaches branded HTML with an absolute Setup Centre button", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_receptionist_review_mail_context_v1") {
        return {
          status: "ready",
          locked: false,
          customerName: "Alex Willowbrook",
          businessName: "Willowbrook Plumbing",
          locationName: "Workshop",
          publicRef: "VC-26-W6WUPJ",
        }
      }
      if (name === "admin_receptionist_review_mail_attach_v1") return { status: "attached" }
      throw new Error(name)
    })
    expect(await attachBrandedReceptionistReviewMail(communicationId)).toBe("attached")
    const attach = mocks.rpc.mock.calls.find(call => call[0] === "admin_receptionist_review_mail_attach_v1")
    const payload = (attach?.[1] ?? {}) as Record<string, string>
    expect(payload).toMatchObject({
      p_communication: communicationId,
      p_origin: origin,
    })
    expect(payload.p_html).toContain("Hello Alex Willowbrook,")
    expect(payload.p_html).toContain("Review your receptionist")
    expect(payload.p_html).toContain(`${origin}/portal/onboarding/setup/VC-26-W6WUPJ/receptionist`)
    expect(payload.p_text).toContain("Your telephone service is not live yet")
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("admin_receptionist_review_mail_mark_attach_failed_v1")
  })

  it("records an attach failure on the same communication when the portal origin is missing", async () => {
    vi.stubEnv("VERCEL_BRANCH_URL", "")
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_receptionist_review_mail_context_v1") {
        return { status: "ready", locked: false, businessName: "Willowbrook Plumbing", publicRef: "VC-26-W6WUPJ" }
      }
      if (name === "admin_receptionist_review_mail_mark_attach_failed_v1") return { status: "recorded" }
      throw new Error(name)
    })
    expect(await attachBrandedReceptionistReviewMail(communicationId)).toBe("failed")
    expect(mocks.rpc).toHaveBeenCalledWith("admin_receptionist_review_mail_mark_attach_failed_v1", {
      p_communication: communicationId,
    })
    expect(TELLOYA_RECEPTIONIST_REVIEW_ATTACH_FAILED).toContain("mail provider was not called")
  })

  it("does not rewrite a locked snapshot", async () => {
    mocks.rpc.mockResolvedValue({ status: "ready", locked: true, businessName: "Willowbrook Plumbing", publicRef: "VC-26-W6WUPJ" })
    expect(await attachBrandedReceptionistReviewMail(communicationId)).toBe("locked")
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["admin_receptionist_review_mail_context_v1"])
  })

  it("skips communications that are not the unlocked review notice", async () => {
    mocks.rpc.mockResolvedValue({ status: "missing" })
    expect(await attachBrandedReceptionistReviewMail(communicationId)).toBe("skipped")
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["admin_receptionist_review_mail_context_v1"])
  })

  it("skips unknown context statuses so Process queued email still claims other templates", async () => {
    mocks.rpc.mockResolvedValue({ status: "denied", reason: "acceptance_unknown" })
    expect(await attachBrandedReceptionistReviewMail(communicationId)).toBe("skipped")
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["admin_receptionist_review_mail_context_v1"])
  })

  it("records attach failure when the review notice context is invalid", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_receptionist_review_mail_context_v1") return { status: "invalid" }
      if (name === "admin_receptionist_review_mail_mark_attach_failed_v1") return { status: "recorded" }
      throw new Error(name)
    })
    expect(await attachBrandedReceptionistReviewMail(communicationId)).toBe("failed")
    expect(mocks.rpc).toHaveBeenCalledWith("admin_receptionist_review_mail_mark_attach_failed_v1", {
      p_communication: communicationId,
    })
  })

  it("skips when the review-mail context cannot be read so other queued emails can still be processed", async () => {
    mocks.rpc.mockRejectedValue(new Error("unavailable"))
    expect(await attachBrandedReceptionistReviewMail(communicationId)).toBe("skipped")
    expect(mocks.rpc.mock.calls.map(call => call[0])).toEqual(["admin_receptionist_review_mail_context_v1"])
  })

  it("does not attach after the customer has already reviewed that receptionist", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "admin_receptionist_review_mail_context_v1") {
        return { status: "ready", locked: false, businessName: "Willowbrook Plumbing", publicRef: "VC-26-W6WUPJ" }
      }
      if (name === "admin_receptionist_review_mail_attach_v1") return { status: "already_decided" }
      throw new Error(name)
    })
    expect(await attachBrandedReceptionistReviewMail(communicationId)).toBe("already_decided")
    expect(mocks.rpc.mock.calls.map(call => call[0])).not.toContain("admin_receptionist_review_mail_mark_attach_failed_v1")
  })
})

import { beforeEach, describe, expect, it, vi } from "vitest"
import { sessionCookie } from "../auth/config"
import { offerEmailControlsApproved } from "./telloya-offer-mail-readiness"

const rpc = vi.fn()
const mailEnv = vi.hoisted(() => ({
  sendEnabled: false,
  from: null as string | null,
  reply: null as string | null,
}))

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => name === sessionCookie ? { value: "a".repeat(64) } : undefined }),
}))
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("NEXT_REDIRECT") } }))
vi.mock("../require-staff", () => ({ requireStaff: vi.fn() }))
vi.mock("../auth/backend", async original => ({
  ...await original<typeof import("../auth/backend")>(),
  backend: () => ({ rpc }),
  tokenHash: (value: string) => `hash:${value}`,
}))
vi.mock("../communications/gate", () => ({
  communicationsSendEnabled: () => mailEnv.sendEnabled,
}))
vi.mock("../communications/mail", async original => ({
  ...await original<typeof import("../communications/mail")>(),
  mailFromAddress: () => mailEnv.from,
}))
vi.mock("../communications/brand-email", () => ({
  confirmedReplyMailbox: () => mailEnv.reply,
}))

import { loadTelloyaOfferMailFacts } from "./telloya-offer-mail-readiness-command"

const customerId = "11111111-1111-4111-8111-111111111111"

describe("loadTelloyaOfferMailFacts", () => {
  beforeEach(() => {
    rpc.mockReset()
    mailEnv.sendEnabled = false
    mailEnv.from = null
    mailEnv.reply = null
  })

  it("keeps application mail configuration distinct from database offer-email controls", async () => {
    mailEnv.sendEnabled = true
    mailEnv.from = "hello@example.test"
    mailEnv.reply = "hello@example.test"
    rpc.mockImplementation(async (name: string) => {
      if (name === "telloya_offer_mail_readiness_v1") {
        return {
          status: "success",
          mailEnabled: false,
          templateApproved: false,
          recipientAuthorised: false,
        }
      }
      return null
    })
    const facts = await loadTelloyaOfferMailFacts(customerId)
    expect(facts.applicationMailConfigured).toBe(true)
    expect(facts.unavailable).toBe(false)
    expect(facts.mailEnabled).toBe(false)
    expect(facts.templateApproved).toBe(false)
    expect(facts.recipientAuthorised).toBe(false)
    expect(offerEmailControlsApproved(facts)).toBe(false)
    expect(rpc).toHaveBeenCalledWith("telloya_offer_mail_readiness_v1", {
      p_token: `hash:${"a".repeat(64)}`,
      p_customer: customerId,
    })
    expect(rpc).not.toHaveBeenCalledWith("telloya_offer_mail_v1", expect.anything())
    expect(rpc).not.toHaveBeenCalledWith("admin_template_list_v1", expect.anything())
  })

  it("marks offer email controls approved only when readiness confirms mail and the approved template", async () => {
    rpc.mockImplementation(async (name: string) => {
      if (name === "telloya_offer_mail_readiness_v1") {
        return {
          status: "success",
          mailEnabled: true,
          templateApproved: true,
          recipientAuthorised: false,
        }
      }
      return null
    })
    const facts = await loadTelloyaOfferMailFacts(customerId)
    expect(facts.applicationMailConfigured).toBe(false)
    expect(facts.unavailable).toBe(false)
    expect(facts.mailEnabled).toBe(true)
    expect(facts.templateApproved).toBe(true)
    expect(facts.recipientAuthorised).toBe(false)
    expect(offerEmailControlsApproved(facts)).toBe(true)
    expect(rpc).not.toHaveBeenCalledWith("telloya_offer_mail_v1", expect.anything())
  })

  it("returns an explicit unavailable state when readiness cannot be confirmed", async () => {
    rpc.mockImplementation(async (name: string) => {
      if (name === "telloya_offer_mail_readiness_v1") {
        return {
          status: "unavailable",
          mailEnabled: true,
          templateApproved: true,
          recipientAuthorised: true,
        }
      }
      return null
    })
    const facts = await loadTelloyaOfferMailFacts(customerId)
    expect(facts.unavailable).toBe(true)
    expect(facts.mailEnabled).toBe(false)
    expect(facts.templateApproved).toBe(false)
    expect(facts.recipientAuthorised).toBe(false)
    expect(offerEmailControlsApproved(facts)).toBe(false)
  })

  it("passes a null customer through to the read-only RPC and never queues mail", async () => {
    rpc.mockResolvedValue({
      status: "success",
      mailEnabled: true,
      templateApproved: true,
      recipientAuthorised: false,
    })
    const facts = await loadTelloyaOfferMailFacts(null)
    expect(facts.unavailable).toBe(false)
    expect(facts.recipientAuthorised).toBe(false)
    expect(offerEmailControlsApproved(facts)).toBe(true)
    expect(rpc).toHaveBeenCalledWith("telloya_offer_mail_readiness_v1", {
      p_token: `hash:${"a".repeat(64)}`,
      p_customer: null,
    })
    expect(rpc.mock.calls.every(call => call[0] !== "telloya_offer_mail_v1")).toBe(true)
  })
})

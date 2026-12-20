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
      if (name === "admin_template_list_v1") return { approved: [] }
      if (name === "telloya_offer_mail_v1") return { status: "mail_disabled" }
      return null
    })
    const facts = await loadTelloyaOfferMailFacts()
    expect(facts.applicationMailConfigured).toBe(true)
    expect(facts.mailEnabled).toBe(false)
    expect(facts.templateApproved).toBe(false)
    expect(facts.recipientAuthorised).toBe(false)
    expect(offerEmailControlsApproved(facts)).toBe(false)
    expect(rpc).toHaveBeenCalledWith("admin_template_list_v1", { p_token: `hash:${"a".repeat(64)}` })
    expect(rpc).toHaveBeenCalledWith("telloya_offer_mail_v1", expect.objectContaining({
      p_token: `hash:${"a".repeat(64)}`,
      p_subscription: "00000000-0000-4000-8000-00000000f001",
      p_origin: "https://localhost",
    }))
  })

  it("marks offer email controls approved only when mail is enabled and TELLOYA_OFFER is approved", async () => {
    rpc.mockImplementation(async (name: string) => {
      if (name === "admin_template_list_v1") {
        return { approved: [{ key: "TELLOYA_OFFER", status: "APPROVED" }] }
      }
      if (name === "telloya_offer_mail_v1") return { status: "denied", reason: "test_recipient_not_allowed" }
      return null
    })
    const facts = await loadTelloyaOfferMailFacts()
    expect(facts.applicationMailConfigured).toBe(false)
    expect(facts.mailEnabled).toBe(true)
    expect(facts.templateApproved).toBe(true)
    expect(facts.recipientAuthorised).toBe(false)
    expect(offerEmailControlsApproved(facts)).toBe(true)
  })
})

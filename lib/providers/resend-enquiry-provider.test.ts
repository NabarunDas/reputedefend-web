import { describe, expect, it, vi } from "vitest"
import { telloyaEmailLogoCid } from "../../apps/telloya/lib/brand"
import { createResendEnquiryProvider } from "@/lib/providers/resend-enquiry-provider"
import type { EnquiryEmailMessage } from "@/lib/enquiry-provider"
import { telloyaEmailLogoAttachment } from "@/lib/email/telloya-inline-logo"

const message: EnquiryEmailMessage = {
  kind: "internal",
  from: "ProfileRelaunch <enquiries@reputedefend.com>",
  to: "owner@example.com",
  replyTo: "alex@example.com",
  subject: "[ProfileRelaunch] New Profile Recovery case — Harbour Bakery",
  text: "Name: Alex Morgan",
  html: "<p>Name: Alex Morgan</p>",
}

describe("createResendEnquiryProvider", () => {
  it("confirms success only when Resend returns an id and no error", async () => {
    const send = vi.fn(async () => ({ data: { id: "email_123" }, error: null }))
    const provider = createResendEnquiryProvider("re_test_key", { emails: { send } })
    await expect(provider.send(message)).resolves.toEqual({ ok: true, id: "email_123" })
    expect(send).toHaveBeenCalledWith({
      from: message.from,
      to: message.to,
      replyTo: message.replyTo,
      subject: message.subject,
      text: message.text,
      html: message.html,
    })
  })

  it("passes a stable idempotency key when the message has one", async () => {
    const send = vi.fn(async () => ({ data: { id: "email_123" }, error: null }))
    const provider = createResendEnquiryProvider("re_test_key", { emails: { send } })
    await provider.send({ ...message, idempotencyKey: "case-intake:55555555-5555-4555-8555-555555555555" })
    expect(send).toHaveBeenCalledWith({
      from: message.from,
      to: message.to,
      replyTo: message.replyTo,
      subject: message.subject,
      text: message.text,
      html: message.html,
    }, { idempotencyKey: "case-intake:55555555-5555-4555-8555-555555555555" })
  })

  it("treats a Resend error payload as rejection", async () => {
    const send = vi.fn(async () => ({ data: null, error: { message: "invalid from" } }))
    const provider = createResendEnquiryProvider("re_test_key", { emails: { send } })
    await expect(provider.send(message)).resolves.toEqual({ ok: false, reason: "rejected" })
  })

  it("inlines the Telloya logo as a CID attachment and leaves ProfileRelaunch mail untouched", async () => {
    const send = vi.fn(async () => ({ data: { id: "email_logo" }, error: null }))
    const provider = createResendEnquiryProvider("re_test_key", { emails: { send } })
    const ack: EnquiryEmailMessage = {
      ...message,
      kind: "customer-ack",
      from: "Telloya <from@example.com>",
      html: `<img src="https://telloya.com/brand/telloya-connected-t-lockup-email.png" alt="Telloya" /><p>Telloya</p>`,
    }
    await expect(provider.send(ack)).resolves.toEqual({ ok: true, id: "email_logo" })
    expect(send).toHaveBeenCalledWith({
      from: ack.from,
      to: ack.to,
      replyTo: ack.replyTo,
      subject: ack.subject,
      text: ack.text,
      html: `<img src="${telloyaEmailLogoCid}" alt="Telloya" /><p>Telloya</p>`,
      attachments: [telloyaEmailLogoAttachment()],
    })
    send.mockClear()
    await provider.send(message)
    expect(send).toHaveBeenCalledWith({
      from: message.from,
      to: message.to,
      replyTo: message.replyTo,
      subject: message.subject,
      text: message.text,
      html: message.html,
    })
  })

  it("treats a thrown client error as failure without leaking the exception", async () => {
    const send = vi.fn(async () => {
      throw new Error("RESEND_API_KEY leaked?")
    })
    const provider = createResendEnquiryProvider("re_test_key", { emails: { send } })
    await expect(provider.send(message)).resolves.toEqual({ ok: false, reason: "error" })
  })
})

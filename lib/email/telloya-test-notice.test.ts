import { describe, expect, it } from "vitest"
import {
  TELLOYA_TEST_NOTICE_CLOSING,
  TELLOYA_TEST_NOTICE_CTA,
  TELLOYA_TEST_SUCCESS_SUBJECT,
  renderTelloyaControlledTestNotice,
  telloyaTestNoticeLink,
} from "./telloya-test-notice"

const origin = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
const link = telloyaTestNoticeLink(origin, "VC-26-W6WUPJ")

describe("Telloya controlled test notice", () => {
  it("renders the branded success notice and escapes captured text", () => {
    expect(link).toBe(`${origin}/portal/onboarding/setup/VC-26-W6WUPJ/connection`)
    const rendered = renderTelloyaControlledTestNotice({
      customerName: "Alex Begin",
      receptionistName: "ABC Plumbing",
      summary: "Caller asked about a leak. <script>alert(1)</script>",
      callerName: "Sam Rivera",
      callbackNumber: "+447700900111",
      serviceRequested: "Fix a leak",
      jobLocation: "12 High Street",
      callbackWindow: "Tomorrow morning",
      link: link as string,
    })
    expect(rendered?.subject).toBe(TELLOYA_TEST_SUCCESS_SUBJECT)
    expect(rendered?.text).toContain("Hello Alex Begin,")
    expect(rendered?.text).toContain("We've successfully tested your AI receptionist, ABC Plumbing.")
    expect(rendered?.text).toContain("Caller: Sam Rivera")
    expect(rendered?.text).toContain("Confirmed callback number: +447700900111")
    expect(rendered?.text).toContain(TELLOYA_TEST_NOTICE_CTA)
    expect(rendered?.text).toContain(link)
    expect(rendered?.text).toContain(TELLOYA_TEST_NOTICE_CLOSING)
    expect(rendered?.text).toContain("Kind regards,")
    expect(rendered?.text).toContain("The Telloya Team")
    expect(rendered?.text).toContain("ProfileRelaunch Ltd")
    expect(rendered?.html).toContain("#0A6E3C")
    expect(rendered?.html).toContain("telloya-connected-t-lockup-email.png")
    expect(rendered?.html).toContain("View your test summary")
    expect(rendered?.html).toContain("&lt;script&gt;")
    expect(rendered?.html).not.toContain("<script")
    expect(rendered?.html).not.toContain("javascript:")
    expect(rendered?.text).not.toMatch(/\?|#/)
  })

  it("omits fields that were not captured and refuses another origin", () => {
    const rendered = renderTelloyaControlledTestNotice({
      customerName: null,
      receptionistName: "ABC Plumbing",
      summary: "Controlled test summary.",
      link: link as string,
    })
    expect(rendered?.text).toContain("Hello,")
    expect(rendered?.text).not.toContain("Confirmed callback number")
    expect(rendered?.text).not.toContain("Follow-up")
    expect(telloyaTestNoticeLink("https://customer.profilerelaunch.com", "VC-26-W6WUPJ")).toBeNull()
    expect(renderTelloyaControlledTestNotice({
      customerName: "Alex",
      receptionistName: "ABC Plumbing",
      summary: "Controlled test summary.",
      link: "https://evil.example/portal/onboarding/setup/VC-26-W6WUPJ/connection",
    })).toBeNull()
  })
})

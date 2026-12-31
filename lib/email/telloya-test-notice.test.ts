import { describe, expect, it } from "vitest"
import { composeSummary } from "../../apps/telloya/lib/voice/lead"
import {
  TELLOYA_TEST_NOTICE_CLOSING,
  TELLOYA_TEST_NOTICE_CTA,
  TELLOYA_TEST_SUCCESS_SUBJECT,
  renderTelloyaControlledTestNotice,
  telloyaTestNoticeFingerprint,
  telloyaTestNoticeHtmlOk,
  telloyaTestNoticeLink,
} from "./telloya-test-notice"

const origin = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
const link = telloyaTestNoticeLink(origin, "VC-26-W6WUPJ")

const labelledSummary = composeSummary({
  callerName: "Sam Rivera",
  callbackNumber: "+447700900111",
  serviceRequested: "Fix a leak",
  jobLocation: "12 High Street",
  callbackWindow: "Tomorrow morning",
  summary: null,
  enquiryKind: "actionable_enquiry",
  followUpRequested: true,
  captureComplete: true,
  capturedAnswers: [],
}, "Controlled test summary.")

const scriptedSummary = "Caller asked about a leak. <script>alert(1)</script>"

function notice(summary: string) {
  return renderTelloyaControlledTestNotice({
    customerName: "Alex Begin",
    receptionistName: "ABC Plumbing",
    summary,
    callerName: "Sam Rivera",
    callbackNumber: "+447700900111",
    serviceRequested: "Fix a leak",
    jobLocation: "12 High Street",
    callbackWindow: "Tomorrow morning",
    link: link as string,
  })
}

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1
}

describe("Telloya controlled test notice", () => {
  it("renders the branded success notice once from the stored summary and escapes captured text", () => {
    expect(link).toBe(`${origin}/portal/onboarding/setup/VC-26-W6WUPJ/connection`)
    const rendered = notice(scriptedSummary)
    expect(rendered?.subject).toBe(TELLOYA_TEST_SUCCESS_SUBJECT)
    expect(rendered?.text).toContain("Hello Alex Begin,")
    expect(rendered?.text).toContain("Good news! We've successfully tested your AI receptionist, ABC Plumbing.")
    expect(rendered?.text).toContain("Here's what was captured during the controlled test.")
    expect(rendered?.text).toContain(scriptedSummary)
    expect(rendered?.text).toContain("Captured during the test")
    expect(rendered?.text).toContain(TELLOYA_TEST_NOTICE_CTA)
    expect(rendered?.text).toContain(link)
    expect(rendered?.text).toContain(TELLOYA_TEST_NOTICE_CLOSING)
    expect(rendered?.text).toContain("Kind regards,")
    expect(rendered?.text).toContain("The Telloya Team")
    expect(rendered?.text).toContain("ProfileRelaunch Ltd")
    expect(rendered?.html).toContain("#0A6E3C")
    expect(rendered?.html).toContain('src="cid:telloya-logo"')
    expect(rendered?.html).toContain('alt="Telloya"')
    expect(rendered?.html).not.toContain("telloya.com/brand/telloya-connected-t-lockup-email.png")
    expect(rendered?.html).toContain("View your test summary")
    expect(rendered?.html).toContain("white-space:pre-line")
    expect(rendered?.html).toContain("&lt;script&gt;")
    expect(rendered?.html).not.toContain("<script")
    expect(rendered?.html).not.toContain("javascript:")
    expect(rendered?.text).not.toMatch(/\?|#/)
    expect(telloyaTestNoticeHtmlOk(rendered!.html, rendered!.text, link as string, scriptedSummary)).toBe(true)
  })

  it("keeps the labelled multiline summary, follow-up, and validator identity without duplicate field rows", () => {
    expect(labelledSummary).toContain("Follow-up requested.")
    const rendered = notice(labelledSummary)
    expect(rendered?.text).toContain(labelledSummary)
    expect(rendered?.html).toContain("Caller: Sam Rivera")
    expect(rendered?.html).toContain("Callback number: +447700900111")
    expect(rendered?.html).toContain("Follow-up requested.")
    expect(rendered?.text).not.toContain("Confirmed callback number")
    expect(occurrences(rendered!.text, "Caller: Sam Rivera")).toBe(1)
    expect(occurrences(rendered!.text, "Sam Rivera")).toBe(1)
    expect(occurrences(rendered!.html, "Caller: Sam Rivera")).toBe(1)
    expect(telloyaTestNoticeHtmlOk(rendered!.html, rendered!.text, link as string, labelledSummary)).toBe(true)
    const fingerprint = telloyaTestNoticeFingerprint({
      templateVersion: 2,
      summaryId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      locationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      subscriptionId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      recipient: "ada.ops@example.com",
      html: rendered!.html,
      text: rendered!.text,
    })
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/)
    expect(telloyaTestNoticeFingerprint({
      templateVersion: 2,
      summaryId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      locationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      subscriptionId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      recipient: "ada.ops@example.com",
      html: rendered!.html,
      text: rendered!.text,
    })).toBe(fingerprint)
  })

  it("omits fields that were not captured and refuses another origin", () => {
    const rendered = renderTelloyaControlledTestNotice({
      customerName: null,
      receptionistName: "ABC Plumbing",
      summary: "Controlled test summary.",
      link: link as string,
    })
    expect(rendered?.text).toContain("Hello,")
    expect(rendered?.text).toContain("Controlled test summary.")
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

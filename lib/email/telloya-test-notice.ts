import { createHash } from "node:crypto"
import { renderCustomerEmail } from "./customer-message"
import { telloyaEmailLogoDisplay, telloyaEmailLogoUrl } from "../../apps/telloya/lib/brand"

/** Success subject. Used only for a verified successful controlled direct test. */
export const TELLOYA_TEST_SUCCESS_SUBJECT = "Your Telloya receptionist test was successful"

export const TELLOYA_TEST_NOTICE_CLOSING =
  "This was a controlled test. Your receptionist is not yet answering live business calls."

export const TELLOYA_TEST_NOTICE_CTA = "View your test summary"

const CONNECTION_LINK = /^https:\/\/profilerelaunch-customer-git-develop-[a-z0-9-]+\.vercel\.app\/portal\/onboarding\/setup\/VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6}\/connection$/

export type TelloyaTestNoticeFields = {
  customerName: string | null
  receptionistName: string
  summary: string
  /** Stored captured fields stay on the record. The notice renders the labelled summary once. */
  callerName?: string | null
  callbackNumber?: string | null
  serviceRequested?: string | null
  jobLocation?: string | null
  callbackWindow?: string | null
  link: string
}

function present(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > 600) return null
  return trimmed
}

/** Exact stored summary for the SQL html/text substring checks. Do not trim. */
function storedSummary(value: string | null | undefined): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 600) return null
  if (value.trim().length === 0) return null
  return value
}

/** Mirrors admin_private.telloya_test_notice_html_ok_v1 without a new migration. */
export function telloyaTestNoticeHtmlOk(html: string, text: string, link: string, summary: string): boolean {
  const escape = (value: string) => value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
  return html.length >= 400 && html.length <= 30000
    && text.length >= 40 && text.length <= 8000
    && !html.toLowerCase().includes("<script")
    && !html.toLowerCase().includes("javascript:")
    && !html.toLowerCase().includes("<iframe")
    && html.includes(escape(link))
    && html.includes("View your test summary")
    && html.includes("This was a controlled test.")
    && html.includes(escape(summary))
    && text.includes(link)
    && text.includes(summary)
    && text.includes("View your test summary")
    && text.includes("This was a controlled test. Your receptionist is not yet answering live business calls.")
    && !link.includes("?")
    && !link.includes("#")
}

/** Version 1 stores this paragraph. The escape matches admin_private.escape_html_v1. */
export function renderTelloyaVersionOneNotice(summary: string, link: string): { html: string; text: string } {
  const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  return {
    html: `<p>${escape(summary)}</p><p><a href="${escape(link)}">Open the controlled test record</a></p>`,
    text: `${summary}\n${link}`,
  }
}

/** Binds a preview to the body prepare will store. The browser does not choose this value. */
export function telloyaTestNoticeFingerprint(input: {
  templateVersion: number
  summaryId: string
  locationId: string
  subscriptionId: string
  recipient: string
  html: string
  text: string
}): string {
  const canonical = [
    String(input.templateVersion),
    input.summaryId,
    input.locationId,
    input.subscriptionId,
    input.recipient,
    input.html,
    input.text,
  ].join("\n")
  return createHash("sha256").update(canonical, "utf8").digest("hex")
}

export function telloyaTestNoticeLink(origin: string, reference: string): string | null {
  const link = `${origin}/portal/onboarding/setup/${reference}/connection`
  return CONNECTION_LINK.test(link) ? link : null
}

/**
 * The branded controlled-test notice. Preview and the queued snapshot both
 * use this function. Dynamic values are escaped by the shared email renderer.
 * Images are optional: the wordmark text remains in the header.
 */
export function renderTelloyaControlledTestNotice(fields: TelloyaTestNoticeFields): { html: string; text: string; subject: string } | null {
  const receptionistName = present(fields.receptionistName)
  const summary = storedSummary(fields.summary)
  if (!receptionistName || !summary || !CONNECTION_LINK.test(fields.link)) return null
  const customerName = present(fields.customerName)
  const rendered = renderCustomerEmail({
    title: TELLOYA_TEST_SUCCESS_SUBJECT,
    caseRef: null,
    brand: {
      name: "Telloya",
      tagline: "AI Receptionist — operated by ProfileRelaunch Ltd",
      siteUrl: "https://telloya.com",
      logoUrl: telloyaEmailLogoUrl,
      logoWidth: telloyaEmailLogoDisplay.width,
      logoHeight: telloyaEmailLogoDisplay.height,
      headerTone: "dark",
      colors: {
        forest: "#10261F",
        green: "#0A6E3C",
        paper: "#F7F8F3",
        muted: "#5D6D66",
        mist: "#A8B8B0",
        headerBackground: "#0A6E3C",
        headerForeground: "#FFFFFF",
      },
      legalLines: [
        "Telloya is operated by ProfileRelaunch Ltd.",
        "This message is about a controlled test. It is not a bill, and it does not mean your receptionist is answering live business calls.",
      ],
      htmlComment: "TELLOYA_TEST_SUMMARY",
    },
    blocks: [
      {
        type: "paragraph",
        text: customerName ? `Hello ${customerName},` : "Hello,",
      },
      {
        type: "paragraph",
        text: `We've successfully tested your AI receptionist, ${receptionistName}. Here's an example of the information captured during the test call.`,
      },
      { type: "preformatted", title: "Captured during the test", text: summary },
      { type: "button", label: TELLOYA_TEST_NOTICE_CTA, url: fields.link },
      { type: "paragraph", text: TELLOYA_TEST_NOTICE_CLOSING },
      { type: "paragraph", text: "Kind regards," },
      { type: "paragraph", text: "The Telloya Team" },
    ],
  })
  if (!rendered) return null
  return { ...rendered, subject: TELLOYA_TEST_SUCCESS_SUBJECT }
}

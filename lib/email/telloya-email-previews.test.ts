import { mkdirSync, writeFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  telloyaCustomerAcknowledgementHtml,
  telloyaCustomerAcknowledgementText,
} from "../../apps/telloya/lib/telloya-enquiry-email"
import { composeTelloyaEnquiryEmail } from "./telloya-enquiry"
import { composeTelloyaOfferEmail } from "./telloya-offer"
import { composeTelloyaPaymentConfirmationEmail } from "./telloya-payment"
import { composeTelloyaReceptionistReviewEmail } from "./telloya-receptionist-review"
import { renderTelloyaActivationConfirmation, renderTelloyaActivationProductionWelcomeDraftPreview } from "./telloya-activation"
import { renderTelloyaControlledTestNotice } from "./telloya-test-notice"
import {
  composeSetupAssistanceAcknowledgement,
  composeSetupConsultationArranged,
  composeSetupConsultationCancelled,
  composeSetupConsultationRescheduled,
  composeSetupPreferencesConfirmed,
  composeSetupPreferencesReady,
  composeTelloyaConnectionReadyPreview,
} from "./telloya-setup-notices"
import { telloyaEmailHtmlForBrowserPreview } from "./telloya-inline-logo"
import { TELLOYA_CTA_GREEN, TELLOYA_HEADER_FOREST } from "./telloya-brand"

const OUT = "/opt/cursor/artifacts/telloya-email-previews"
const portal = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
const enquiryHref = `${portal}/portal/telloya/enquiries/te-${"ab".repeat(32)}`
const offerHref = `${portal}/portal/onboarding/offer/VC-26-W6WUPJ`
const reviewHref = `${portal}/portal/onboarding/setup/VC-26-W6WUPJ/receptionist`
const testHref = `${portal}/portal/onboarding/setup/VC-26-W6WUPJ/connection`

function wrap(title: string, html: string, width: 600 | 390) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — ${width}px</title>
<style>
  body { margin: 0; background: #d9ddd6; font-family: Arial, sans-serif; }
  .frame { width: ${width}px; margin: 24px auto; background: #fff; box-shadow: 0 8px 24px rgba(16,38,31,.18); }
</style>
</head>
<body>
<div class="frame">${html}</div>
</body>
</html>`
}

function assertTelloyaBrand(html: string, text: string) {
  expect(html).toContain(TELLOYA_HEADER_FOREST)
  expect(html).toContain(TELLOYA_CTA_GREEN)
  expect(html).toContain('alt="Telloya"')
  expect(html).not.toContain("#0A6E3C;padding:20px")
  expect(html).not.toContain("telloya.com/brand/")
  expect(text.startsWith("Telloya")).toBe(true)
  expect(html).toMatch(/bgcolor="#10261F"[^>]*>\s*<img[^>]+alt="Telloya"[^>]*>\s*<\/td>/)
}

describe("Telloya customer email previews", () => {
  it("writes branded desktop and mobile previews without sending mail", () => {
    mkdirSync(OUT, { recursive: true })
    const samples: Array<{ slug: string; html: string; text: string }> = [
      {
        slug: "enquiry-acknowledgement",
        html: telloyaCustomerAcknowledgementHtml("TY-26-PU72QR", "general", "Alex Owner") ?? "",
        text: telloyaCustomerAcknowledgementText("TY-26-PU72QR", "general", "Alex Owner"),
      },
      {
        slug: "enquiry-acknowledgement-missing-name",
        html: telloyaCustomerAcknowledgementHtml("TY-26-PU72QR", "general", "<>") ?? "",
        text: telloyaCustomerAcknowledgementText("TY-26-PU72QR", "general", "<>"),
      },
      {
        slug: "enquiry-acknowledgement-long-name",
        html: telloyaCustomerAcknowledgementHtml(
          "TY-26-PU72QR",
          "general",
          "Alexandrina-Charlotte Willowbrook-Harrington",
        ) ?? "",
        text: telloyaCustomerAcknowledgementText(
          "TY-26-PU72QR",
          "general",
          "Alexandrina-Charlotte Willowbrook-Harrington",
        ),
      },
      {
        slug: "demo-acknowledgement",
        html: telloyaCustomerAcknowledgementHtml("TY-26-PU72QR", "personalised-demo", "Alex Owner") ?? "",
        text: telloyaCustomerAcknowledgementText("TY-26-PU72QR", "personalised-demo", "Alex Owner"),
      },
      {
        slug: "offer",
        ...(() => {
          const rendered = composeTelloyaOfferEmail({
            enquiryRef: "TY-26-PU72QR",
            customerName: "Alex Owner",
            planLabel: "Basic",
            minutesText: "120 minutes",
            basePrice: "£49.00",
            guardText: "Not included",
            totalPrice: "£49.00",
            reviewHref: offerHref,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "payment-confirmation",
        ...(() => {
          const rendered = composeTelloyaPaymentConfirmationEmail({
            customerName: "Alex Owner",
            planLabel: "Basic",
            planAmount: "£49.00",
            totalAmount: "£49.00",
            receiptRef: "pi_dev_preview",
            setupHref: `${portal}/portal/onboarding/setup`,
            receiptHref: `${portal}/portal/payments`,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "receptionist-review",
        ...(() => {
          const rendered = composeTelloyaReceptionistReviewEmail({
            customerName: "Alex Owner",
            businessName: "ABC Plumbing",
            locationName: "Workshop",
            reviewHref,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "controlled-test",
        ...(() => {
          const rendered = renderTelloyaControlledTestNotice({
            customerName: "Alex Owner",
            receptionistName: "Maya",
            summary: "Caller: Jamie\nRequest: Leaking pipe",
            link: testHref,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "activation-live",
        ...(() => {
          const rendered = renderTelloyaActivationConfirmation({
            customerName: "Alex Owner",
            businessName: "ABC Plumbing",
            locationName: "Workshop",
            receptionistName: "Maya",
            recipient: "alex@example.test",
            templateSubject: "Your Telloya receptionist is now answering",
            templateBody: "Your Telloya receptionist is now answering calls for this location.",
            templateVersion: 2,
            lane: "production",
            activationState: "production",
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "activation-production-welcome-draft",
        ...(() => {
          const rendered = renderTelloyaActivationProductionWelcomeDraftPreview({
            customerName: "Alex Owner",
            businessName: "ABC Plumbing",
            locationName: "Workshop",
            receptionistName: "Maya",
            recipient: "alex@example.test",
            templateSubject: "Your Telloya receptionist is now answering",
            templateBody: "Your Telloya receptionist is now answering calls for this location.",
            templateVersion: 2,
            lane: "production",
            activationState: "production",
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "activation-dev",
        ...(() => {
          const rendered = renderTelloyaActivationConfirmation({
            customerName: "Alex Owner",
            businessName: "ABC Plumbing",
            locationName: "ABC Plumbing",
            recipient: "alex@example.test",
            templateSubject: "Your Telloya DEV operational testing note",
            templateBody: "Authorised DEV operational testing is in place for this location. This is not a live business telephone service, and forwarding has not been verified.",
            templateVersion: 3,
            lane: "dev",
            activationState: "dev_testing",
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "setup-assistance",
        ...(() => {
          const rendered = composeSetupAssistanceAcknowledgement({ customerName: "Alex Owner" })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "setup-consultation-arranged",
        ...(() => {
          const rendered = composeSetupConsultationArranged({
            customerName: "Alex Owner",
            consultationDetails: "Thursday 10:00 Europe/London, telephone.",
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "setup-consultation-rescheduled",
        ...(() => {
          const rendered = composeSetupConsultationRescheduled({ customerName: "Alex Owner" })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "setup-consultation-cancelled",
        ...(() => {
          const rendered = composeSetupConsultationCancelled({ customerName: "Alex Owner" })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "setup-preferences-ready",
        ...(() => {
          const rendered = composeSetupPreferencesReady({ customerName: "Alex Owner" })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "setup-preferences-confirmed",
        ...(() => {
          const rendered = composeSetupPreferencesConfirmed({ customerName: "Alex Owner" })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "connection-ready-preview-only",
        ...(() => {
          const rendered = composeTelloyaConnectionReadyPreview({ customerName: "Alex Owner" })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "operational-enquiry",
        ...(() => {
          const rendered = composeTelloyaEnquiryEmail({
            customerName: "Alex Owner",
            businessName: "ABC Plumbing",
            locationName: "Workshop",
            callTimeLabel: "23 December 2026, 10:04",
            callerName: "Jamie Caller",
            callbackNumber: "+447700900123",
            serviceRequested: "Boiler service",
            jobLocation: "Kitchen",
            callbackWindow: "Morning",
            summary: "Caller asked about a boiler service and left a morning callback window.",
            followUpRequested: true,
            incomplete: false,
            enquiryHref,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
    ]

    for (const sample of samples) {
      expect(sample.html.length, sample.slug).toBeGreaterThan(400)
      expect(sample.html, sample.slug).not.toMatch(/\{[a-z_]+\}/)
      const preview = telloyaEmailHtmlForBrowserPreview(sample.html)
      assertTelloyaBrand(preview, sample.text.includes("Telloya") ? sample.text : `Telloya\n\n${sample.text}`)
      writeFileSync(`${OUT}/${sample.slug}-desktop.html`, wrap(sample.slug, preview, 600))
      writeFileSync(`${OUT}/${sample.slug}-mobile.html`, wrap(sample.slug, preview, 390))
    }
    const missingName = samples.find(sample => sample.slug === "enquiry-acknowledgement-missing-name")
    expect(missingName?.text).toContain("Hello,")
    expect(missingName?.html).not.toContain("Hello &lt;")
    const longName = samples.find(sample => sample.slug === "enquiry-acknowledgement-long-name")
    expect(longName?.text).toContain("Hello Alexandrina-Charlotte,")
    expect(longName?.html).toContain("Hello Alexandrina-Charlotte,")
  }, 20_000)
})

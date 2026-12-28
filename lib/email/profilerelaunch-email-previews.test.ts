import { mkdirSync, writeFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"
import { brandAssets, brandName, brandSiteUrl } from "../brand"
import { caseReceivedCustomerHtml } from "../cases/received-email"
import { emailConfirmationResendContent } from "../cases/email-confirmation"
import { composeCustomerInvitationEmail } from "./customer-invitation"
import { composeEvidenceRequestEmail } from "./evidence-request"
import { renderGuidedCompletion, renderPackReady, renderPaymentConfirmation } from "./fulfilment"
import { renderManagedNotice } from "./managed-journey"
import { renderPaymentRequest } from "./payment-request"
import { renderAuthorizationRequest } from "./authorization-request"
import { supabaseAuthOtpTemplate } from "./auth-otp-template"
import { renderQuotationOffer } from "./quotation-offer"
import {
  PROFILERELAUNCH_CTA_GREEN,
  PROFILERELAUNCH_HEADER_FOREST,
  profilerelaunchEmailLogoUrl,
} from "./profilerelaunch-brand"
import type { EnquiryInput } from "../enquiry"

const OUT = "/opt/cursor/artifacts/profilerelaunch-email-previews"
const origin = "https://customer.profilerelaunch.com"
const replyTo = "cases@profilerelaunch.com"
const actionUrl = `${origin}/action/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`
const portalServiceUrl = `${origin}/portal/cases/RV-26-QATEST/service`
const enquiry: EnquiryInput = {
  fullName: "Alex Morgan",
  email: "alex@example.com",
  businessName: "Harbour Bakery",
  country: "United Kingdom",
  phone: "+44 7700 900123",
  service: "profile-recovery",
  websiteUrl: "https://harbourbakery.example",
  businessProfileUrl: "https://maps.google.com/?cid=123",
  reviewUrl: "",
  details: "The profile was suspended on Monday.",
  informationAccurate: true,
  privacyAccepted: true,
  source: "get-help",
  subject: "",
}

function wrap(title: string, html: string, width: 600 | 375) {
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

function assertProfileRelaunchBrand(html: string, text: string) {
  expect(html).toContain(PROFILERELAUNCH_HEADER_FOREST)
  expect(html.toLowerCase()).toContain(PROFILERELAUNCH_CTA_GREEN.toLowerCase())
  expect(html).toContain(`alt="${brandName}"`)
  expect(html).toContain(profilerelaunchEmailLogoUrl)
  expect(html).toContain('bgcolor="#10261F"')
  expect(html).not.toContain(`${brandSiteUrl}${brandAssets.horizontal.dark}`)
  expect(text).toContain(brandName)
}

describe("ProfileRelaunch customer email previews", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("writes branded desktop and mobile previews without sending mail", () => {
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "develop")
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    vi.stubEnv("VERCEL_URL", "reputedefend-web-git-develop.example.com")
    mkdirSync(OUT, { recursive: true })
    const samples: Array<{ slug: string; html: string; text: string }> = [
      {
        slug: "enquiry-acknowledgement",
        html: caseReceivedCustomerHtml(enquiry, "PROFILE_RECOVERY", "PR-26-ABCDEF"),
        text: "ProfileRelaunch\n\nWe've received your Profile Recovery assessment",
      },
      {
        slug: "email-confirmation",
        ...(() => {
          const rendered = emailConfirmationResendContent({
            publicRef: "PR-26-ABCDEF",
            caseType: "PROFILE_RECOVERY",
            url: `https://reputedefend-web-git-develop.example.com/confirm-email/11111111-1111-4111-8111-111111111111#t=${"ab".repeat(32)}`,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "evidence-request",
        ...(() => {
          const rendered = composeEvidenceRequestEmail({
            caseRef: "PR-26-ABCDEF",
            documents: [
              "Shop licence — Current premises licence for the listed location.",
              "Proof of operating location — Utility bill or lease showing the trading address.",
            ],
            uploadUrl: actionUrl,
            replyTo,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "quotation",
        ...(() => {
          const rendered = renderQuotationOffer({
            publicRef: "QT-26-ABCDEF",
            caseRef: "PR-26-ABCDEF",
            serviceName: "Guided Relaunch",
            amountMinor: 9900,
            currency: "GBP",
            paymentModel: "UPFRONT",
            taxBehaviour: "NOT_APPLICABLE",
            scope: "Recover the suspended profile for this location.",
            exclusions: "Google decisions stay outside this quotation.",
            validUntil: "2026-11-03T12:00:00.000Z",
            actionUrl,
            replyTo,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "quotation-managed-review",
        ...(() => {
          const rendered = renderQuotationOffer({
            publicRef: "QT-26-CJURDT",
            caseRef: "RV-26-KVCR8E",
            serviceName: "Managed Review",
            amountMinor: 14900,
            currency: "GBP",
            paymentModel: "SUCCESS_FEE",
            taxBehaviour: "NOT_APPLICABLE",
            scope: "We prepare and manage your review case.\nWe carry out authorised case work on your behalf.\nWe verify the agreed outcome.",
            exclusions: "Guaranteed removal — Google makes the final decision.\nGuided service or Relaunch Guard monitoring.",
            validUntil: "2027-01-25T12:00:00.000Z",
            actionUrl,
            replyTo,
            introduction: "Hi Alex,\n\nWe've prepared your Managed Review quotation.",
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "quotation-managed-relaunch-discounted",
        ...(() => {
          const rendered = renderQuotationOffer({
            publicRef: "QT-26-DISC01",
            caseRef: "PR-26-ABCDEF",
            serviceName: "Managed Relaunch",
            amountMinor: 19900,
            currency: "GBP",
            paymentModel: "SUCCESS_FEE",
            taxBehaviour: "NOT_APPLICABLE",
            scope: "Restore this listing after a verified outcome.\nCustom evidence pack for this location.",
            exclusions: "Google decisions stay outside this quotation.",
            validUntil: "2027-01-25T12:00:00.000Z",
            actionUrl,
            replyTo,
            introduction: "Hi Alex,\n\nWe've prepared your Managed Relaunch quotation with a customised fee.",
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "payment-request",
        ...(() => {
          const rendered = renderPaymentRequest({
            serviceCode: "GUIDED_RELAUNCH",
            serviceName: "Guided Relaunch",
            orderRef: "SO-26-ABCDEF",
            caseRef: "PR-26-ABCDEF",
            amountMinor: 9900,
            currency: "GBP",
            origin,
            replyTo,
            businessName: "Harbour Bakery",
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "payment-confirmation",
        ...(() => {
          const rendered = renderPaymentConfirmation({
            serviceCode: "GUIDED_RELAUNCH",
            serviceName: "Guided Relaunch",
            orderRef: "SO-26-ABCDEF",
            caseRef: "PR-26-ABCDEF",
            receiptRef: "RC-26-ABCDEF",
            amountMinor: 9900,
            currency: "GBP",
            origin,
            replyTo,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "invitation",
        ...(() => {
          const rendered = composeCustomerInvitationEmail({ origin, reference: "PR-26-ABCDEF" })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "pack-ready",
        ...(() => {
          const rendered = renderPackReady({
            serviceCode: "GUIDED_RELAUNCH",
            serviceName: "Guided Relaunch",
            caseRef: "PR-26-ABCDEF",
            amountMinor: 9900,
            currency: "GBP",
            origin,
            replyTo,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "guided-completion",
        ...(() => {
          const rendered = renderGuidedCompletion({
            serviceCode: "GUIDED_RELAUNCH",
            serviceName: "Guided Relaunch",
            caseRef: "PR-26-ABCDEF",
            amountMinor: 9900,
            currency: "GBP",
            origin,
            replyTo,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "managed-submitted",
        ...(() => {
          const rendered = renderManagedNotice({
            variant: "submitted",
            serviceCode: "MANAGED_RELAUNCH",
            serviceName: "Managed Profile Recovery",
            caseRef: "PR-26-MANAGE",
            origin,
            replyTo,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "managed-invoice",
        ...(() => {
          const rendered = renderManagedNotice({
            variant: "invoice",
            serviceCode: "MANAGED_RELAUNCH",
            serviceName: "Managed Profile Recovery",
            caseRef: "PR-26-MANAGE",
            amountMinor: 29900,
            currency: "GBP",
            origin,
            replyTo,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "service-agreement-request",
        ...(() => {
          const rendered = renderAuthorizationRequest({
            kind: "SERVICE_AGREEMENT",
            caseRef: "RV-26-QATEST",
            businessName: "North Harbour Clinic",
            locationName: "High Street",
            portalUrl: portalServiceUrl,
            replyTo,
            expiresLabel: "28 December 2026",
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "case-permission-request",
        ...(() => {
          const rendered = renderAuthorizationRequest({
            kind: "CASE_MANAGEMENT_PERMISSION",
            caseRef: "RV-26-QATEST",
            businessName: "North Harbour Clinic",
            portalUrl: portalServiceUrl,
            replyTo,
            expiresLabel: "28 December 2026",
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "service-agreement-request-isolated",
        ...(() => {
          const rendered = renderAuthorizationRequest({
            kind: "SERVICE_AGREEMENT",
            caseRef: "RV-26-QATEST",
            businessName: "North Harbour Clinic",
            portalUrl: portalServiceUrl,
            replyTo,
            expiresLabel: "28 December 2026",
            isolated: true,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "auth-otp-customer",
        ...(() => {
          const rendered = supabaseAuthOtpTemplate("customer")
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "auth-otp-admin",
        ...(() => {
          const rendered = supabaseAuthOtpTemplate("admin")
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
      {
        slug: "managed-complete",
        ...(() => {
          const rendered = renderManagedNotice({
            variant: "complete_paid",
            serviceCode: "MANAGED_RELAUNCH",
            serviceName: "Managed Profile Recovery",
            caseRef: "PR-26-MANAGE",
            amountMinor: 29900,
            currency: "GBP",
            origin,
            replyTo,
          })
          return { html: rendered?.html ?? "", text: rendered?.text ?? "" }
        })(),
      },
    ]

    for (const sample of samples) {
      expect(sample.html.length, sample.slug).toBeGreaterThan(400)
      assertProfileRelaunchBrand(sample.html, sample.text)
      if (sample.slug === "email-confirmation") {
        expect(sample.html).toContain("Confirm my email address")
        expect(sample.text).toContain("Google password")
        expect(sample.html).toContain("#t=")
        expect(sample.html).not.toContain("?t=")
        expect(sample.html).toContain(profilerelaunchEmailLogoUrl)
        expect(sample.html).not.toContain(`${brandSiteUrl}${brandAssets.horizontal.dark}`)
      }
      if (sample.slug === "evidence-request") {
        expect(sample.html).toContain("Current premises licence for the listed location.")
        expect(sample.html).toContain("Utility bill or lease showing the trading address.")
      }
      if (sample.slug === "service-agreement-request-isolated") {
        expect(sample.html).toContain("DEV isolated test email")
        expect(sample.text).toContain("not production terms")
        expect(sample.html).toContain("Review service agreement")
      }
      if (sample.slug.startsWith("auth-otp")) {
        expect(sample.html).toContain("{{ .Token }}")
        expect(sample.html).toContain(profilerelaunchEmailLogoUrl)
        expect(sample.html.match(/For your security/g)).toHaveLength(1)
        expect(sample.text).toContain("Google password")
      }
      if (sample.slug.startsWith("quotation-managed")) {
        expect(sample.text).toContain("Payable today: £0.00")
        expect(sample.text).toContain("Conditional success fee:")
        expect(sample.text).toContain("Evidence assessment.")
        expect(sample.html).toContain("Review your quotation")
        expect(sample.text).not.toContain("Thank you for contacting")
        expect(sample.text).not.toContain("This quotation is valid until")
        expect(sample.text).toContain("We've prepared your Managed")
        expect(sample.text).not.toContain("You authorise us. We manage the case.")
        expect(sample.html).not.toContain("Review and accept quotation")
      }
      expect(sample.html).not.toMatch(/<script|javascript:/i)
      writeFileSync(`${OUT}/${sample.slug}-desktop.html`, wrap(sample.slug, sample.html, 600))
      writeFileSync(`${OUT}/${sample.slug}-mobile.html`, wrap(sample.slug, sample.html, 375))
    }
  }, 20_000)
})

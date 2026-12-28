import { describe, expect, it } from "vitest"
import {
  agreementRequestButton,
  authorizationGoogleSentence,
  authorizationPortalSentence,
  authorizationSeparateSentence,
  permissionRequestButton,
} from "../../../../../lib/email/authorization-request"
import {
  evidenceButtonLabel,
  evidenceButtonSentence,
} from "../../../../../lib/email/evidence-request"
import {
  quotationButtonLabel,
  quotationFullTermsSentence,
  quotationLinkExpirySentence,
} from "../../../../../lib/email/quotation-offer"
import type { CustomerMessageThread } from "./parse"
import {
  groupCustomerMessages,
  messageActionKind,
  messageCountLabel,
  messageListItems,
  messageParagraphs,
  messageTextParts,
  messageTitle,
  messagesArePartial,
  messagesReturnHref,
  messagesReturnStorageKey,
  messageActionNotice,
  presentPortalMessage,
} from "./present"

const at = "2026-09-04T12:00:00Z"
const selector = `mc-${"ab".repeat(32)}`

function thread(overrides: Partial<CustomerMessageThread> = {}): CustomerMessageThread {
  return {
    selector,
    subject: "About your case",
    caseReference: "PR-26-ABCDEF",
    businessName: "Harbour Bakery",
    locationName: "High Street",
    activityAt: at,
    state: "Open conversation",
    preview: "Plain update for you.",
    actionStatus: null,
    ...overrides,
  }
}

describe("message presentation", () => {
  it("uses a customer title and leaves an unmatched subject readable", () => {
    expect(messageTitle("Payment received for your ProfileRelaunch Guided Relaunch — PR-26-GHNLB9 — SO-26-GHHRGY"))
      .toBe("Payment received")
    expect(messageTitle("Payment received — Case PR-26-GHNLB9")).toBe("Payment received")
    expect(messageTitle("ProfileRelaunch — Payment received · PR-26-GHNLB9")).toBe("Payment received")
    expect(messageTitle("Your quotation is ready — Case RV-26-REVW2K")).toBe("Your quotation is ready")
    expect(messageTitle("ProfileRelaunch — Your quotation is ready · RV-26-REVW2K")).toBe("Your quotation is ready")
    expect(messageTitle("Relaunch Guard update for High Street — Service order SO-26-GHHRGY"))
      .toBe("Relaunch Guard update for High Street")
    expect(messageTitle("Payment requested for your ProfileRelaunch Guided Relaunch — PR-26-GHNLB9 — SO-26-GHHRGY"))
      .toBe("Your payment link")
    expect(messageTitle("Pay for your ProfileRelaunch Guided Relaunch — SO-26-GHHRGY"))
      .toBe("Your payment link")
    expect(messageTitle("Your Guided Relaunch submission pack is ready — PR-26-GHNLB9"))
      .toBe("Your submission pack is ready")
    expect(messageTitle("Your ProfileRelaunch quotation QT-26-ABCDEF — Case PR-26-GHNLB9"))
      .toBe("Your quotation is ready")
    expect(messageTitle("Supporting documents for your ProfileRelaunch enquiry — PR-26-GHNLB9"))
      .toBe("Supporting documents requested")
    expect(messageTitle("Supporting information for your enquiry — PR-1042"))
      .toBe("Supporting documents requested")
    expect(messageTitle("ProfileRelaunch — Documents needed · Case RV-26-ZEPMNB"))
      .toBe("Supporting documents requested")
    expect(messageTitle("Documents needed · Case RV-26-QATEST"))
      .toBe("Supporting documents requested")
    expect(messageTitle("ProfileRelaunch — Your service agreement is ready · Case RV-26-QATEST"))
      .toBe("Your service agreement is ready")
    expect(messageTitle("ProfileRelaunch — Your case-management permission is ready · Case RV-26-QATEST"))
      .toBe("Your case-management permission is ready")
    expect(messageTitle(`Subject${"A".repeat(80)}`)).toBe(`Subject${"A".repeat(80)}`)
  })

  it("keeps paragraph breaks and does not treat markup as HTML", () => {
    expect(messageParagraphs("Hello\n\nThis is a second paragraph.\nStill the second.")).toEqual([
      "Hello",
      "This is a second paragraph.\nStill the second.",
    ])
    expect(messageParagraphs("Hello <strong>there</strong>")).toEqual(["Hello <strong>there</strong>"])
    expect(messageParagraphs("Hello\n\n- Shop licence\n- Suspension notice")).toEqual([
      "Hello",
      "- Shop licence\n- Suspension notice",
    ])
    expect(messageListItems("- Shop licence\n- Suspension notice")).toEqual([
      "Shop licence",
      "Suspension notice",
    ])
    expect(messageListItems("This is a second paragraph.\nStill the second.")).toBeNull()
  })

  it("links only an approved Production or DEV customer action or portal URL", () => {
    const action = "https://customer.profilerelaunch.com/action/550e8400-e29b-41d4-a716-446655440000"
    const payments = "https://customer.profilerelaunch.com/portal/cases/PR-26-ABCDEF/payments"
    const documents = "https://customer.profilerelaunch.com/portal/cases/PR-26-ABCDEF/documents"
    const service = "https://customer.profilerelaunch.com/portal/cases/RV-26-QATEST/service"
    const quotation = "https://customer.profilerelaunch.com/portal/cases/RV-26-ZEPMNB/quotation"
    const casePage = "https://customer.profilerelaunch.com/portal/cases/RV-26-ZYXWVU"
    const devAction = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app/action/550e8400-e29b-41d4-a716-446655440000"
    const devPayments = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app/portal/cases/PR-26-ABCDEF/payments"
    const lookalike = "https://customer.profilerelaunch.com.evil.example/action/550e8400-e29b-41d4-a716-446655440000"
    const subdomain = "https://evil.customer.profilerelaunch.com/portal/cases/PR-26-ABCDEF"
    const otherHost = "https://example.com/portal/cases/PR-26-ABCDEF/payments"
    const featurePreview = "https://profilerelaunch-customer-git-feature-clientcove.vercel.app/portal/cases/PR-26-ABCDEF"
    const attacker = "https://profilerelaunch-customer-git-develop-attacker.vercel.app/action/550e8400-e29b-41d4-a716-446655440000"
    const attackerPayments = "https://profilerelaunch-customer-git-develop-attacker.vercel.app/portal/cases/PR-26-ABCDEF/payments"
    const attackerDocuments = "https://profilerelaunch-customer-git-develop-attacker.vercel.app/portal/cases/PR-26-ABCDEF/documents"
    const nearTeam = "https://profilerelaunch-customer-git-develop-clientcove-attacker.vercel.app/portal/cases/PR-26-ABCDEF"
    const devSuffix = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app.evil.example/action/550e8400-e29b-41d4-a716-446655440000"
    const redirect = `${payments}?next=https://evil.example`
    const userinfo = "https://user:secret@customer.profilerelaunch.com/action/550e8400-e29b-41d4-a716-446655440000"
    const atHost = "https://customer.profilerelaunch.com@evil.example/action/550e8400-e29b-41d4-a716-446655440000"
    const malformed = "https://customer.profilerelaunch.com/action/not-a-uuid"
    const http = "http://customer.profilerelaunch.com/portal/cases/PR-26-ABCDEF"
    const text = [
      "Review and accept quotation",
      action,
      "<script>alert(1)</script>",
      redirect,
      lookalike,
      attacker,
      devAction,
    ].join("\n")
    const parts = messageTextParts(text)
    expect(parts.filter(part => part.type === "link")).toEqual([
      { type: "link", href: action, label: "Open this secure action" },
      { type: "link", href: devAction, label: "Open this secure action" },
    ])
    const plain = parts.filter(part => part.type === "text").map(part => part.type === "text" ? part.value : "").join("")
    expect(plain).toContain("<script>alert(1)</script>")
    expect(plain).toContain(redirect)
    expect(plain).toContain(lookalike)
    expect(plain).toContain(attacker)
    const devDocuments = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app/portal/cases/RV-26-ZYXWVU/documents"
    const devService = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app/portal/cases/RV-26-QATEST/service"
    const devQuotation = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app/portal/cases/RV-26-ZEPMNB/quotation"
    const devCase = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app/portal/cases/PR-26-ABCDEF"
    for (const href of [payments, documents, service, quotation, casePage, devPayments, devDocuments, devService, devQuotation, devCase]) {
      expect(messageTextParts(href)).toEqual([{
        type: "link",
        href,
        label: href.endsWith("/payments")
          ? "Open payments for this case"
          : href.endsWith("/documents")
            ? "Open documents for this case"
            : href.endsWith("/service")
              ? "Open service and permissions"
              : href.endsWith("/quotation")
                ? "Open this quotation"
                : href.includes("/action/")
                  ? "Open this secure action"
                  : "Open this case",
      }])
    }
    for (const href of [subdomain, otherHost, featurePreview, attacker, attackerPayments, attackerDocuments, nearTeam, devSuffix, userinfo, atHost, malformed, http, "javascript:alert(1)", "https://", "https://customer.profilerelaunch.com/login"]) {
      expect(messageTextParts(href)).toEqual([{ type: "text", value: href }])
    }
    expect(messageTextParts(action, { linkSecureActions: false })).toEqual([{ type: "text", value: action }])
    expect(messageTextParts(quotation, { linkSecureActions: false })).toEqual([{
      type: "link",
      href: quotation,
      label: "Open this quotation",
    }])
  })

  it("binds a return path to one message and one portal session", () => {
    const context = "a".repeat(32)
    const other = "b".repeat(32)
    const group = "case-PR-26-ABCDEF"
    const href = messagesReturnHref(`?before=${at}&selector=${selector}`, group)
    expect(messagesReturnStorageKey(context, selector)).toBe(`pr-messages-return:${context}:${selector}`)
    expect(messagesReturnStorageKey(context, selector)).not.toBe(messagesReturnStorageKey(other, selector))
    expect(messagesReturnStorageKey(context, `mc-${"cd".repeat(32)}`)).not.toBe(messagesReturnStorageKey(context, selector))
    expect(messagesReturnStorageKey("", selector)).toBeNull()
    expect(messagesReturnStorageKey(context, "not-a-message")).toBeNull()
    expect(messagesReturnStorageKey("A".repeat(32), selector)).toBeNull()
    expect(href).toBe(`/portal/messages?before=${at}&selector=${selector}#${group}`)
  })

  it("groups by case, keeps other messages separate, and orders by latest activity", () => {
    const older = "2026-09-01T12:00:00Z"
    const newer = "2026-09-06T12:00:00Z"
    const groups = groupCustomerMessages([
      thread({ selector: `mm-${"cd".repeat(32)}`, activityAt: newer, caseReference: null, businessName: null, subject: "A note" }),
      thread({ activityAt: at, caseReference: "PR-26-ABCDEF", businessName: null }),
      thread({
        selector: `mc-${"ef".repeat(32)}`,
        activityAt: older,
        caseReference: "PR-26-ABCDEF",
        businessName: "Harbour Bakery",
        subject: "Earlier note",
      }),
      thread({
        selector: `mc-${"11".repeat(32)}`,
        activityAt: "2026-09-02T12:00:00Z",
        caseReference: "RV-26-ZYXWVU",
        businessName: "North Cafe",
        subject: "Another case",
      }),
    ])
    expect(groups.map(group => group.label)).toEqual(["Other messages", "Case PR-26-ABCDEF", "Case RV-26-ZYXWVU"])
    expect(groups[0].id).toBe("other-messages")
    expect(groups[0].businessName).toBeNull()
    expect(groups[1].id).toBe("case-PR-26-ABCDEF")
    expect(groups[1].businessName).toBe("Harbour Bakery")
    expect(groups[1].threads.map(item => item.activityAt)).toEqual([at, older])
    expect(groups[1].latestActivityAt).toBe(at)
  })

  it("labels a partial page without calling that count the whole case", () => {
    expect(messageCountLabel(1, false)).toBe("1 message")
    expect(messageCountLabel(2, false)).toBe("2 messages")
    expect(messageCountLabel(2, true)).toBe("2 messages on this page")
    expect(messagesArePartial({ earlier: false, complete: true })).toBe(false)
    expect(messagesArePartial({ earlier: true, complete: true })).toBe(true)
    expect(messagesArePartial({ earlier: false, complete: false })).toBe(true)
  })

  it("accepts only a messages return path for the current list page", () => {
    const group = "case-PR-26-ABCDEF"
    expect(messagesReturnHref("", group)).toBe(`/portal/messages#${group}`)
    expect(messagesReturnHref(`?before=${at}&selector=${selector}`, group))
      .toBe(`/portal/messages?before=${at}&selector=${selector}#${group}`)
    expect(messagesReturnHref("?token=secret", group)).toBeNull()
    expect(messagesReturnHref("", "case-PR-26-ABCDEF/../account")).toBeNull()
    expect(messagesReturnHref("", "other-messages")).toBe("/portal/messages#other-messages")
  })

  it("turns an approved /service URL into a portal action and keeps the original email", () => {
    const service = "https://customer.profilerelaunch.com/portal/cases/RV-26-QATEST/service"
    const body = [
      "Please review and accept the case-management permission for this case.",
      "Review case-management permission",
      service,
      "For your security, please never share passwords, verification codes or sign-in credentials.",
      "https://profilerelaunch.com",
    ].join("\n\n")
    const presented = presentPortalMessage(body)
    expect(presented.action).toEqual({ href: service, label: "Open service and permissions" })
    expect(presented.reading).toContain("Please review and accept")
    expect(presented.reading).not.toContain(service)
    expect(presented.reading).not.toContain("For your security")
    expect(presented.showOriginal).toBe(true)
    expect(presented.original).toBe(body)
    expect(presentPortalMessage(body, {
      actionStatus: "complete",
      caseReference: "RV-26-QATEST",
      subject: "Your case-management permission is ready",
    }).action).toEqual({ href: "/portal/cases/RV-26-QATEST/service", label: "View details" })
    expect(presentPortalMessage(body, { actionStatus: "pending" }).action?.label).toBe("Open service and permissions")
    expect(presentPortalMessage(body, { actionStatus: "pending" }).action?.href).toBe(service)
    expect(presentPortalMessage(body, {
      actionStatus: "declined",
      caseReference: "RV-26-QATEST",
      subject: "Your service agreement is ready",
    }).action).toEqual({ href: "/portal/cases/RV-26-QATEST/service", label: "View details" })
    expect(presentPortalMessage(body, {
      actionStatus: "expired",
      caseReference: "RV-26-QATEST",
      subject: "Your case-management permission is ready",
    }).action?.href).toBe("/portal/cases/RV-26-QATEST/service")
    expect(presentPortalMessage(body, {
      actionStatus: "cancelled",
      caseReference: "RV-26-QATEST",
      subject: "Your service agreement is ready",
    }).action?.href).toBe("/portal/cases/RV-26-QATEST/service")
    const hostile = "Visit https://evil.example/portal/cases/RV-26-QATEST/service"
    expect(presentPortalMessage(hostile).action).toBeNull()
    expect(presentPortalMessage(hostile).reading).toContain("https://evil.example")
    expect(messageActionNotice("complete")).toBe("This action is complete.")
    expect(messageActionNotice("declined")).toBe("You declined this action.")
    expect(messageActionNotice("expired")).toBe("This action has expired.")
    expect(messageActionNotice("cancelled")).toBe("This action was cancelled.")
    expect(messageActionNotice("pending")).toBeNull()
    expect(messageActionNotice(null)).toBeNull()
  })

  it("routes a completed quotation to the authenticated case quotation page instead of the retired action URL", () => {
    const action = "https://customer.profilerelaunch.com/action/550e8400-e29b-41d4-a716-446655440000"
    const body = [
      "Open the secure link below to review your quotation.",
      "Open this secure action",
      action,
      "For your security, please never share passwords, verification codes or sign-in credentials.",
    ].join("\n\n")
    const pending = presentPortalMessage(body, {
      actionStatus: "pending",
      caseReference: "RV-26-ZEPMNB",
      subject: "Your quotation is ready — Case RV-26-ZEPMNB",
    })
    expect(pending.action).toEqual({ href: action, label: "Open this secure action" })
    expect(pending.reading).not.toContain(action)
    const complete = presentPortalMessage(body, {
      actionStatus: "complete",
      caseReference: "RV-26-ZEPMNB",
      subject: "Your quotation is ready — Case RV-26-ZEPMNB",
    })
    expect(complete.action).toEqual({ href: "/portal/cases/RV-26-ZEPMNB/quotation", label: "View details" })
    expect(complete.reading).not.toContain(action)
    expect(complete.reading).not.toContain("/action/")
    expect(complete.reading).not.toMatch(/open the secure link/i)
    expect(complete.reading).not.toMatch(/open this secure action/i)
    expect(complete.original).toBe(body)
    expect(complete.original).toContain(action)
    expect(complete.original).toContain("Open the secure link below to review your quotation.")
    expect(pending.reading).toContain("Open the secure link below to review your quotation.")
    const expired = presentPortalMessage(body, {
      actionStatus: "expired",
      caseReference: "RV-26-ZEPMNB",
      subject: "Your quotation is ready",
    })
    expect(expired.action?.href).toBe("/portal/cases/RV-26-ZEPMNB/quotation")
    const missingCase = presentPortalMessage(body, {
      actionStatus: "complete",
      subject: "Your quotation is ready",
    })
    expect(missingCase.action).toBeNull()
    expect(missingCase.reading).not.toContain(action)
    expect(presentPortalMessage(body, { actionStatus: "complete", caseReference: "RV-26-ZYXWVU", subject: "Your quotation is ready" }).action?.href)
      .toBe("/portal/cases/RV-26-ZYXWVU/quotation")
    expect(presentPortalMessage(body, { actionStatus: "complete", caseReference: "../evil", subject: "Your quotation is ready" }).action).toBeNull()
  })

  it("does not treat incidental quotation wording in agreement or permission emails as a quotation action", () => {
    const service = "https://customer.profilerelaunch.com/portal/cases/RV-26-ZEPMNB/service"
    const action = "https://customer.profilerelaunch.com/action/550e8400-e29b-41d4-a716-446655440000"
    const agreementBody = [
      "Hello,",
      "Please review and accept the operational service agreement for this case.",
      "What you need to know",
      `- ${authorizationSeparateSentence}`,
      `- ${authorizationGoogleSentence}`,
      `- ${authorizationPortalSentence}`,
      "Open the signed-in Customer Portal, read the wording, and accept or decline. Acceptance records your decision. It does not take a payment.",
      agreementRequestButton,
      service,
    ].join("\n\n")
    const permissionBody = [
      "Hello,",
      "Please review and accept the case-management permission for this case.",
      "What you need to know",
      `- ${authorizationSeparateSentence}`,
      `- ${authorizationGoogleSentence}`,
      `- ${authorizationPortalSentence}`,
      "Open the signed-in Customer Portal, read the wording, and accept or decline. Acceptance records your decision. It does not take a payment.",
      permissionRequestButton,
      service,
    ].join("\n\n")
    const quotationBody = [
      "Hello,",
      "Your Managed Review quotation is ready to review.",
      "Open the secure link below to review your quotation.",
      quotationButtonLabel,
      action,
      `Payment: The £59 fee is payable upfront through a separate payment step after you accept this quotation and the service agreement. Acceptance does not charge your card.`,
      quotationFullTermsSentence,
      quotationLinkExpirySentence,
    ].join("\n\n")

    expect(messageActionKind(
      "ProfileRelaunch — Your service agreement is ready · Case RV-26-ZEPMNB",
      agreementBody,
    )).toBe("service")
    expect(messageActionKind(
      "ProfileRelaunch — Your case-management permission is ready · Case RV-26-ZEPMNB",
      permissionBody,
    )).toBe("service")
    expect(messageActionKind("Your quotation is ready — Case RV-26-ZEPMNB", quotationBody)).toBe("quotation")
    expect(messageActionKind(null, agreementBody)).toBe("service")
    expect(messageActionKind(null, permissionBody)).toBe("service")
    expect(messageActionKind(null, quotationBody)).toBe("quotation")
    expect(messageActionKind(null, authorizationSeparateSentence)).toBeNull()

    const completeAgreement = presentPortalMessage(agreementBody, {
      actionStatus: "complete",
      caseReference: "RV-26-ZEPMNB",
      subject: "ProfileRelaunch — Your service agreement is ready · Case RV-26-ZEPMNB",
    })
    expect(completeAgreement.action).toEqual({ href: "/portal/cases/RV-26-ZEPMNB/service", label: "View details" })
    expect(completeAgreement.reading).toContain(authorizationSeparateSentence)
    expect(completeAgreement.reading).not.toMatch(/open (?:the |this )?secure (?:link|action)/i)
    expect(completeAgreement.original).toBe(agreementBody)

    const completePermission = presentPortalMessage(permissionBody, {
      actionStatus: "complete",
      caseReference: "RV-26-ZEPMNB",
      subject: "ProfileRelaunch — Your case-management permission is ready · Case RV-26-ZEPMNB",
    })
    expect(completePermission.action).toEqual({ href: "/portal/cases/RV-26-ZEPMNB/service", label: "View details" })
    expect(completePermission.original).toBe(permissionBody)

    const completeQuotation = presentPortalMessage(quotationBody, {
      actionStatus: "complete",
      caseReference: "RV-26-ZEPMNB",
      subject: "Your quotation is ready — Case RV-26-ZEPMNB",
    })
    expect(completeQuotation.action).toEqual({ href: "/portal/cases/RV-26-ZEPMNB/quotation", label: "View details" })
    expect(completeQuotation.reading).not.toMatch(/open the secure link/i)
    expect(completeQuotation.reading).not.toContain(quotationFullTermsSentence)
    expect(completeQuotation.reading).not.toContain(quotationLinkExpirySentence)
    expect(completeQuotation.original).toBe(quotationBody)
    expect(completeQuotation.original).toContain("Open the secure link below to review your quotation.")
    expect(completeQuotation.original).toContain(quotationFullTermsSentence)

    const pendingQuotation = presentPortalMessage(quotationBody, {
      actionStatus: "pending",
      caseReference: "RV-26-ZEPMNB",
      subject: "Your quotation is ready — Case RV-26-ZEPMNB",
    })
    expect(pendingQuotation.action).toEqual({ href: action, label: "Open this secure action" })
    expect(pendingQuotation.reading).toContain("Open the secure link below to review your quotation.")
  })

  it("keeps quotation details when a completed paragraph also has a retired secure-link sentence", () => {
    const action = "https://customer.profilerelaunch.com/action/550e8400-e29b-41d4-a716-446655440000"
    const mixed = `Quotation number QT-26-ZEPM01. Valid until 12 January 2026. ${quotationFullTermsSentence}`
    const payment = "Payment: The £59.00 fee is payable upfront through a separate payment step after you accept this quotation and the service agreement. Acceptance does not charge your card."
    const body = [
      "Hello,",
      "Your Managed Review quotation is ready to review.",
      "Open the secure link below to review your quotation.",
      mixed,
      quotationLinkExpirySentence,
      payment,
      action,
    ].join("\n\n")
    const complete = presentPortalMessage(body, {
      actionStatus: "complete",
      caseReference: "RV-26-ZEPMNB",
      subject: "Your quotation is ready — Case RV-26-ZEPMNB",
    })
    expect(complete.action).toEqual({ href: "/portal/cases/RV-26-ZEPMNB/quotation", label: "View details" })
    expect(complete.reading).toContain("Quotation number QT-26-ZEPM01")
    expect(complete.reading).toContain("Valid until 12 January 2026")
    expect(complete.reading).toContain(payment)
    expect(complete.reading).not.toContain(quotationFullTermsSentence)
    expect(complete.reading).not.toContain("through the secure link")
    expect(complete.reading).not.toContain(quotationLinkExpirySentence)
    expect(complete.reading).not.toMatch(/open the secure link/i)
    expect(complete.original).toBe(body)
    expect(complete.original).toContain(mixed)
    expect(presentPortalMessage(body, {
      actionStatus: "pending",
      caseReference: "RV-26-ZEPMNB",
      subject: "Your quotation is ready — Case RV-26-ZEPMNB",
    }).reading).toContain(mixed)
  })

  it("routes a fulfilled evidence request to the authenticated case documents page", () => {
    const action = "https://customer.profilerelaunch.com/action/550e8400-e29b-41d4-a716-446655440000"
    const documents = "Documents requested\n- Shop licence\n- Suspension notice"
    const body = [
      "Hello,",
      "We're reviewing your Google Business Profile enquiry. To help us understand the issue and advise you on the next steps, could you please provide the following information?",
      documents,
      evidenceButtonSentence,
      evidenceButtonLabel,
      action,
    ].join("\n\n")
    expect(messageActionKind("ProfileRelaunch — Documents needed · Case RV-26-ZEPMNB", body)).toBe("documents")
    expect(messageActionKind(null, body)).toBe("documents")
    const pending = presentPortalMessage(body, {
      actionStatus: "pending",
      caseReference: "RV-26-ZEPMNB",
      subject: "ProfileRelaunch — Documents needed · Case RV-26-ZEPMNB",
    })
    expect(pending.action).toEqual({ href: action, label: "Open this secure action" })
    expect(pending.reading).toContain(evidenceButtonSentence)
    expect(pending.reading).toContain("- Shop licence")
    expect(pending.reading).toContain("- Suspension notice")
    const complete = presentPortalMessage(body, {
      actionStatus: "complete",
      caseReference: "RV-26-ZEPMNB",
      subject: "ProfileRelaunch — Documents needed · Case RV-26-ZEPMNB",
    })
    expect(complete.action).toEqual({ href: "/portal/cases/RV-26-ZEPMNB/documents", label: "View details" })
    expect(complete.reading).toContain("- Shop licence")
    expect(complete.reading).toContain("- Suspension notice")
    expect(complete.reading).not.toContain(evidenceButtonSentence)
    expect(complete.reading).not.toContain(evidenceButtonLabel)
    expect(complete.reading).not.toContain(action)
    expect(complete.original).toBe(body)
    expect(complete.original).toContain(evidenceButtonSentence)
    expect(complete.original).toContain(action)
    for (const actionStatus of ["expired", "cancelled"] as const) {
      const presented = presentPortalMessage(body, {
        actionStatus,
        caseReference: actionStatus === "expired" ? "RV-26-QATEST" : "RV-26-ZEPMNB",
        subject: actionStatus === "expired" ? "Documents needed · Case RV-26-QATEST" : "Documents needed",
      })
      expect(presented.action?.href).toBe(
        actionStatus === "expired"
          ? "/portal/cases/RV-26-QATEST/documents"
          : "/portal/cases/RV-26-ZEPMNB/documents",
      )
      expect(presented.reading).toContain("- Shop licence")
      expect(presented.reading).not.toContain(evidenceButtonSentence)
      expect(presented.original).toBe(body)
    }
  })

  it("keeps the evidence document list when a completed paragraph also has the retired upload sentence", () => {
    const action = "https://customer.profilerelaunch.com/action/550e8400-e29b-41d4-a716-446655440000"
    const mixed = `Documents requested remain Shop licence and Suspension notice. ${evidenceButtonSentence}`
    const body = [
      "Hello,",
      mixed,
      evidenceButtonLabel,
      action,
    ].join("\n\n")
    const complete = presentPortalMessage(body, {
      actionStatus: "complete",
      caseReference: "RV-26-ZEPMNB",
      subject: "ProfileRelaunch — Documents needed · Case RV-26-ZEPMNB",
    })
    expect(complete.reading).toContain("Documents requested remain Shop licence and Suspension notice.")
    expect(complete.reading).not.toContain(evidenceButtonSentence)
    expect(complete.original).toBe(body)
    expect(complete.original).toContain(mixed)
    expect(presentPortalMessage(body, {
      actionStatus: "pending",
      caseReference: "RV-26-ZEPMNB",
      subject: "ProfileRelaunch — Documents needed · Case RV-26-ZEPMNB",
    }).reading).toContain(mixed)
  })

  it("does not reuse a retired action URL when status is missing or the destination cannot be derived", () => {
    const action = "https://customer.profilerelaunch.com/action/550e8400-e29b-41d4-a716-446655440000"
    const body = `A later case update.\n\n${action}`
    expect(presentPortalMessage(body).action).toEqual({ href: action, label: "Open this secure action" })
    expect(presentPortalMessage(body, { actionStatus: null }).action?.href).toBe(action)
    expect(presentPortalMessage(body, { actionStatus: "declined" }).action).toBeNull()
    expect(presentPortalMessage(body, { actionStatus: "declined" }).reading).not.toContain(action)
  })
})

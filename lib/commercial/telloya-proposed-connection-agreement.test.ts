import { describe, expect, it } from "vitest"
import {
  telloyaHostedApprovedAgreementBody,
  telloyaHostedApprovedAgreementCancellation,
  telloyaHostedApprovedAgreementConfirmations,
  telloyaHostedApprovedAgreementVersionRef,
} from "./telloya-hosted-approved-agreement"
import {
  telloyaProposedAgreementBody,
  telloyaProposedAgreementConfirmations,
  telloyaProposedAgreementReplacements,
  telloyaProposedAgreementStatus,
  telloyaProposedAgreementVersionRef,
} from "./telloya-proposed-connection-agreement"

function section(source: string, heading: string, nextHeading?: string): string {
  const start = source.indexOf(heading)
  expect(start).toBeGreaterThanOrEqual(0)
  const end = nextHeading ? source.indexOf(nextHeading, start + heading.length) : source.length
  expect(end).toBeGreaterThan(start)
  return source.slice(start, end)
}

describe("proposed Telloya connection agreement", () => {
  it("does not replace the live approved agreement or weaken its consent keys", () => {
    expect(telloyaHostedApprovedAgreementVersionRef).toBe("TELLOYA-REVIEW-2026-11-28-B")
    expect(telloyaHostedApprovedAgreementConfirmations.map(item => item.key)).toEqual([
      "business_authority",
      "recurring_payment",
      "forwarding_duty",
    ])
    expect(telloyaProposedAgreementStatus).toBe("PROPOSED_FOR_OWNER_APPROVAL")
    expect(telloyaProposedAgreementVersionRef).not.toBe(telloyaHostedApprovedAgreementVersionRef)
    expect(telloyaProposedAgreementConfirmations.map(item => item.key)).toEqual([
      "business_authority",
      "recurring_payment",
      "connection_duty",
    ])
  })

  it("redlines only sections 2, 3, 4, 5 and 8 of the hosted agreement", () => {
    expect(section(telloyaProposedAgreementBody, "**1. When the agreement begins**", "**2. What Telloya provides**"))
      .toBe(section(telloyaHostedApprovedAgreementBody, "**1. When the agreement begins**", "**2. What Telloya provides**"))
    expect(section(telloyaProposedAgreementBody, "**6. Cancellation, service failure and refunds**", "**7. Availability and support**"))
      .toBe(telloyaHostedApprovedAgreementCancellation + "\n\n")
    expect(section(telloyaProposedAgreementBody, "**7. Availability and support**", "**8. Responsibilities**"))
      .toBe(section(telloyaHostedApprovedAgreementBody, "**7. Availability and support**", "**8. Responsibilities**"))
    expect(section(telloyaProposedAgreementBody, "**9. Personal data and AI calls**", "**10. Confidentiality and intellectual property**"))
      .toBe(section(telloyaHostedApprovedAgreementBody, "**9. Personal data and AI calls**", "**10. Confidentiality and intellectual property**"))
    expect(section(telloyaProposedAgreementBody, "**10. Confidentiality and intellectual property**", "**11. Liability**"))
      .toBe(section(telloyaHostedApprovedAgreementBody, "**10. Confidentiality and intellectual property**", "**11. Liability**"))
    expect(section(telloyaProposedAgreementBody, "**11. Liability**", "**12. Law, changes and remaining terms**"))
      .toBe(section(telloyaHostedApprovedAgreementBody, "**11. Liability**", "**12. Law, changes and remaining terms**"))
    expect(section(telloyaProposedAgreementBody, "**12. Law, changes and remaining terms**"))
      .toBe(section(telloyaHostedApprovedAgreementBody, "**12. Law, changes and remaining terms**"))
    expect(telloyaProposedAgreementBody).toContain(telloyaHostedApprovedAgreementCancellation)
  })

  it("covers both connection methods, separate minute allowances, and the £9.99 Managed Business Number add-on", () => {
    expect(telloyaProposedAgreementBody).toContain("either your existing number using call forwarding, or a Telloya Managed Business Number")
    expect(telloyaProposedAgreementBody).toContain("If the accepted offer keeps your existing number, you are responsible for enabling or disabling call forwarding")
    expect(telloyaProposedAgreementBody).toContain("you do not configure call forwarding with your telephone provider for that connection method")
    expect(telloyaProposedAgreementBody).toContain("Optional Managed Business Number is charged at £9.99 each month")
    expect(telloyaProposedAgreementBody).toContain("1,000 mobile routing minutes")
    expect(telloyaProposedAgreementBody).toContain("AI receptionist minutes are not mobile routing minutes")
    expect(telloyaProposedAgreementBody).toContain("ring your existing mobile first")
    expect(telloyaProposedAgreementBody).toContain("If you cannot answer, Telloya answers")
    expect(telloyaProposedAgreementBody).toContain("calls route directly to the AI receptionist, subject to that same AI receptionist allowance")
    expect(telloyaProposedAgreementBody).toContain("do not purchase additional mobile routing minutes and do not increase the mobile routing allowance")
    expect(telloyaProposedAgreementBody).toContain("add or remove Managed Business Number")
    expect(telloyaProposedAgreementReplacements).toHaveLength(9)
  })
})

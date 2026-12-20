import { createHash } from "node:crypto"
import { describe, expect, it } from "vitest"
import {
  telloyaHostedApprovedAgreementBody,
  telloyaHostedApprovedAgreementBodySha256,
  telloyaHostedApprovedAgreementCancellation,
  telloyaHostedApprovedAgreementConfirmations,
  telloyaHostedApprovedAgreementContentHash,
  telloyaHostedApprovedAgreementStatus,
  telloyaHostedApprovedAgreementTitle,
  telloyaHostedApprovedAgreementVersionRef,
} from "./telloya-hosted-approved-agreement"

describe("hosted Telloya approved agreement snapshot", () => {
  it("is the captured DEV TELLOYA-REVIEW-2026-11-28-B row, not the structural fixture", () => {
    expect(telloyaHostedApprovedAgreementVersionRef).toBe("TELLOYA-REVIEW-2026-11-28-B")
    expect(telloyaHostedApprovedAgreementTitle).toBe("Telloya — Paid Service Agreement")
    expect(telloyaHostedApprovedAgreementStatus).toBe("APPROVED")
    expect(telloyaHostedApprovedAgreementContentHash).toBe(
      "3594efd8dea748f4dd311daccd294c3040ee98d468eb6681353173a3e4b9dfd4",
    )
    expect(createHash("sha256").update(telloyaHostedApprovedAgreementBody, "utf8").digest("hex"))
      .toBe(telloyaHostedApprovedAgreementBodySha256)
    expect(telloyaHostedApprovedAgreementBody).toContain(telloyaHostedApprovedAgreementCancellation)
    expect(telloyaHostedApprovedAgreementBody).toContain("**6. Cancellation, service failure and refunds**")
    expect(telloyaHostedApprovedAgreementBody).toContain("**9. Personal data and AI calls**")
    expect(telloyaHostedApprovedAgreementBody).toContain("**11. Liability**")
    expect(telloyaHostedApprovedAgreementConfirmations.map(item => item.key)).toEqual([
      "business_authority",
      "recurring_payment",
      "forwarding_duty",
    ])
  })
})

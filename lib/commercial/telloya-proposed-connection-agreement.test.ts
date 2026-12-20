import { describe, expect, it } from "vitest"
import {
  telloyaApprovedAgreementConfirmations,
  telloyaApprovedAgreementVersionRef,
} from "./telloya-approved-agreement-fixture"
import {
  telloyaProposedAgreementStatus,
  telloyaProposedExistingNumberBody,
  telloyaProposedExistingNumberConfirmations,
  telloyaProposedExistingNumberVersionRef,
  telloyaProposedManagedNumberBody,
  telloyaProposedManagedNumberConfirmations,
  telloyaProposedManagedNumberVersionRef,
} from "./telloya-proposed-connection-agreement"

describe("proposed Telloya connection agreements", () => {
  it("does not replace the live approved agreement or weaken its consent keys", () => {
    expect(telloyaApprovedAgreementVersionRef).toBe("TELLOYA-REVIEW-2026-11-28-B")
    expect(telloyaApprovedAgreementConfirmations.map(item => item.key)).toEqual([
      "business_authority",
      "recurring_payment",
      "forwarding_duty",
    ])
    expect(telloyaProposedAgreementStatus).toBe("PROPOSED_FOR_OWNER_APPROVAL")
    expect(telloyaProposedExistingNumberVersionRef).not.toBe(telloyaApprovedAgreementVersionRef)
    expect(telloyaProposedManagedNumberVersionRef).not.toBe(telloyaApprovedAgreementVersionRef)
  })

  it("keeps existing-number forwarding duty and does not ask a Managed Business Number customer to configure call forwarding", () => {
    expect(telloyaProposedExistingNumberConfirmations.map(item => item.key)).toEqual([
      "business_authority",
      "recurring_payment",
      "forwarding_duty",
    ])
    expect(telloyaProposedExistingNumberBody).toMatch(/forwarding at the customer's own telephone provider only when Telloya asks/)
    expect(telloyaProposedManagedNumberConfirmations.map(item => item.key)).toEqual([
      "business_authority",
      "recurring_payment",
      "managed_number_duty",
    ])
    expect(telloyaProposedManagedNumberConfirmations.some(item => item.key === "forwarding_duty")).toBe(false)
    expect(telloyaProposedManagedNumberBody).toMatch(/customer does not configure call forwarding/)
    expect(telloyaProposedManagedNumberBody).toMatch(/£9\.99 per month/)
    expect(telloyaProposedManagedNumberBody).toMatch(/1,000 mobile routing minutes/)
    expect(telloyaProposedManagedNumberBody).toMatch(/route directly to the AI receptionist/)
    expect(telloyaProposedManagedNumberBody).toMatch(/do not add mobile routing minutes/)
    expect(telloyaProposedExistingNumberBody).toMatch(/Basic is £49, Growth is £79, and Pro is £120/)
  })
})

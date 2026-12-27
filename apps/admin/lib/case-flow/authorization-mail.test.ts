import { describe, expect, it } from "vitest"
import { authorizationDispatchAction, authorizationMailState } from "./authorization-mail"
import type { CaseFlowCommunicationFact, CaseFlowCustomerActionFact, CaseFlowFacts } from "./model"

const ACTION: CaseFlowCustomerActionFact = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  kind: "AGREEMENT_ACCEPTANCE",
  agreementKind: "SERVICE_AGREEMENT",
  status: "OPEN",
  expiresAt: "2026-07-01T12:00:00.000Z",
}

function message(overrides: Partial<CaseFlowCommunicationFact> = {}): CaseFlowCommunicationFact {
  return {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    templateKey: "CASE_UPDATE",
    lifecycle: "DRAFT",
    deliveryStatus: "NONE",
    legacyStatus: null,
    draftedAt: "2026-06-01T12:00:00.000Z",
    customerActionId: ACTION.id,
    ...overrides,
  }
}

function facts(communications: CaseFlowCommunicationFact[]): CaseFlowFacts {
  return {
    caseId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    reference: "RV-26-QATEST",
    caseType: "REVIEW_PROTECTION",
    technicalStage: "AUTHORIZATION_REQUIRED",
    caseStatus: "UNDER_REVIEW",
    serviceTrack: "MANAGED",
    outcome: null,
    outcomeSummary: "",
    customerId: "11111111-1111-4111-8111-111111111111",
    businessId: "22222222-2222-4222-8222-222222222222",
    locationId: "33333333-3333-4333-8333-333333333333",
    plannedNextAction: "",
    plannedNextActionDueAt: null,
    allowedTransitions: ["PREPARATION"],
    reopened: false,
    tasks: [],
    submissions: [],
    authorization: {
      membershipStatus: "verified",
      customerEmailVerified: true,
      businessAuthorityVerified: true,
      serviceAgreementAccepted: false,
      caseManagementPermissionActive: false,
      managerAccessVerified: false,
      authorizationReady: false,
      reviewRequired: [],
      agreementKinds: ["SERVICE_AGREEMENT"],
      hasLocation: true,
    },
    customerActions: [ACTION],
    evidence: { requests: [], versions: [] },
    packs: { packs: [], eligibleCount: 0 },
    commercial: { complete: true, quotes: [] },
    payment: { complete: true, orders: [] },
    communications,
    complaints: { complete: true, open: [] },
    capabilities: { liveMailEnabled: true, paymentsEnabled: true, googleSubmissionLive: false },
  }
}

describe("authorization mail", () => {
  it("does not wait on the customer when the request is unsent", () => {
    expect(authorizationDispatchAction(facts([]), "SERVICE_AGREEMENT").id).toBe("REVIEW_AUTHORIZATION_REQUEST")
    expect(authorizationDispatchAction(facts([message()]), "SERVICE_AGREEMENT").id).toBe("REVIEW_AUTHORIZATION_REQUEST")
  })

  it("asks Admin to send a reviewed draft", () => {
    expect(authorizationDispatchAction(facts([message({ lifecycle: "REVIEWED" })]), "SERVICE_AGREEMENT").id)
      .toBe("SEND_AUTHORIZATION_REQUEST")
  })

  it("waits on the customer only after delivery", () => {
    const delivered = message({ lifecycle: "QUEUED", deliveryStatus: "DELIVERED" })
    expect(authorizationMailState(facts([delivered]), ACTION)).toBe("DELIVERED")
    expect(authorizationDispatchAction(facts([delivered]), "SERVICE_AGREEMENT").id).toBe("WAIT_FOR_SERVICE_AGREEMENT")
  })

  it("does not copy an unrelated evidence email's delivery onto a new request", () => {
    const evidence = message({
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      templateKey: "EVIDENCE_REQUEST",
      customerActionId: null,
      lifecycle: "QUEUED",
      deliveryStatus: "DELIVERED",
      draftedAt: "2026-05-01T12:00:00.000Z",
    })
    expect(authorizationDispatchAction(facts([evidence]), "SERVICE_AGREEMENT").id).toBe("REVIEW_AUTHORIZATION_REQUEST")
  })

  it("never infers delivery from an unscoped or earlier CASE_UPDATE", () => {
    const earlier = message({
      id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      customerActionId: null,
      lifecycle: "QUEUED",
      deliveryStatus: "DELIVERED",
      draftedAt: "2026-05-01T12:00:00.000Z",
    })
    const otherAction = message({
      id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      customerActionId: "99999999-9999-4999-8999-999999999999",
      lifecycle: "QUEUED",
      deliveryStatus: "DELIVERED",
      draftedAt: "2026-05-15T12:00:00.000Z",
    })
    expect(authorizationMailState(facts([earlier, otherAction]), ACTION)).toBe("NOT_DRAFTED")
    expect(authorizationDispatchAction(facts([earlier, otherAction]), "SERVICE_AGREEMENT").id)
      .toBe("REVIEW_AUTHORIZATION_REQUEST")
  })

  it("keeps agreement and permission requests on their own customerActionId", () => {
    const permission: CaseFlowCustomerActionFact = {
      id: "12121212-1212-4121-8121-121212121212",
      kind: "AGREEMENT_ACCEPTANCE",
      agreementKind: "CASE_MANAGEMENT_PERMISSION",
      status: "OPEN",
      expiresAt: "2026-07-01T12:00:00.000Z",
    }
    const agreementDelivered = message({
      lifecycle: "QUEUED",
      deliveryStatus: "DELIVERED",
    })
    const permissionDraft = message({
      id: "34343434-3434-4343-8343-343434343434",
      customerActionId: permission.id,
      lifecycle: "DRAFT",
      deliveryStatus: "NONE",
      draftedAt: "2026-06-02T12:00:00.000Z",
    })
    const both: CaseFlowFacts = {
      ...facts([agreementDelivered, permissionDraft]),
      customerActions: [ACTION, permission],
    }
    expect(authorizationDispatchAction(both, "SERVICE_AGREEMENT").id).toBe("WAIT_FOR_SERVICE_AGREEMENT")
    expect(authorizationDispatchAction(both, "CASE_MANAGEMENT_PERMISSION").id).toBe("REVIEW_AUTHORIZATION_REQUEST")
    expect(authorizationMailState(both, permission)).toBe("DRAFTED")
  })

  it("walks review, send, reconcile, failure and replacement without inheriting another message", () => {
    expect(authorizationDispatchAction(facts([message({ lifecycle: "REVIEWED" })]), "SERVICE_AGREEMENT").id)
      .toBe("SEND_AUTHORIZATION_REQUEST")
    expect(authorizationDispatchAction(facts([message({
      lifecycle: "QUEUED",
      deliveryStatus: "ACCEPTANCE_UNKNOWN",
    })]), "SERVICE_AGREEMENT").id).toBe("RECONCILE_EMAIL_DELIVERY")
    expect(authorizationDispatchAction(facts([message({
      lifecycle: "QUEUED",
      deliveryStatus: "BOUNCED",
    })]), "SERVICE_AGREEMENT").id).toBe("RECOVER_CUSTOMER_CONTACT")
    const replacement = message({
      id: "56565656-5656-4565-8565-565656565656",
      lifecycle: "DRAFT",
      deliveryStatus: "NONE",
      draftedAt: "2026-06-03T12:00:00.000Z",
    })
    expect(authorizationDispatchAction(facts([message({
      lifecycle: "QUEUED",
      deliveryStatus: "FAILED",
      draftedAt: "2026-06-01T12:00:00.000Z",
    }), replacement]), "SERVICE_AGREEMENT").id).toBe("REVIEW_AUTHORIZATION_REQUEST")
  })
})

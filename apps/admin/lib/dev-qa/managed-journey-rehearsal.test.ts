/**
 * Remaining Managed journey rehearsal without hosted Google or live payment.
 *
 * The disposable PGlite walk in `managed-acceptance-walk.database.test.ts`
 * exercises the real commands. This suite exercises CaseFlow preparation,
 * submission tracking, outcome verification, conditional fee presentation and
 * closure denials from stored facts.
 */
import { describe, expect, it } from "vitest"
import { resolveCaseFlow } from "../case-flow/resolve"
import type {
  CaseFlowAuthorizationFact,
  CaseFlowEvidenceRequestFact,
  CaseFlowEvidenceVersionFact,
  CaseFlowFacts,
  CaseFlowOrderFact,
  CaseFlowQuoteFact,
  CaseNextActionId,
} from "../case-flow/model"
import {
  MANAGED_JOURNEY_NEGATIVE_SCENARIOS,
  MANAGED_JOURNEY_REHEARSAL_STEPS,
} from "./managed-journey"

const CASE_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
const NOW = "2026-06-01T12:00:00.000Z"
const PAST = "2026-05-01T12:00:00.000Z"
const FUTURE = "2026-07-01T12:00:00.000Z"

const transitionMatrix: Record<string, string[]> = {
  AUTHORIZATION_REQUIRED: ["PREPARATION"],
  PREPARATION: ["EVIDENCE_COLLECTION", "READY_TO_SUBMIT"],
  READY_TO_SUBMIT: [],
  SUBMITTED: ["OUTCOME_REVIEW", "WAITING_GOOGLE"],
  WAITING_GOOGLE: ["FURTHER_REVIEW", "OUTCOME_REVIEW", "OWNER_ACTION"],
  OWNER_ACTION: ["FURTHER_REVIEW", "WAITING_GOOGLE"],
  FURTHER_REVIEW: ["OUTCOME_REVIEW", "PREPARATION"],
  OUTCOME_REVIEW: ["FURTHER_REVIEW"],
  FINISHED: [],
}

function authorization(overrides: Partial<CaseFlowAuthorizationFact> = {}): CaseFlowAuthorizationFact {
  return {
    membershipStatus: "verified",
    customerEmailVerified: true,
    businessAuthorityVerified: true,
    serviceAgreementAccepted: true,
    caseManagementPermissionActive: true,
    managerAccessVerified: true,
    authorizationReady: true,
    reviewRequired: [],
    agreementKinds: ["SERVICE_AGREEMENT", "CASE_MANAGEMENT_PERMISSION"],
    hasLocation: true,
    ...overrides,
  }
}

function quote(overrides: Partial<CaseFlowQuoteFact> = {}): CaseFlowQuoteFact {
  return {
    id: "quote-1",
    status: "ACCEPTED",
    taxBehaviour: "INCLUSIVE",
    validUntil: FUTURE,
    actionStatus: null,
    actionExpiresAt: null,
    orderId: "order-1",
    ...overrides,
  }
}

function order(overrides: Partial<CaseFlowOrderFact> = {}): CaseFlowOrderFact {
  return {
    orderId: "order-1",
    paymentModel: "SUCCESS_FEE",
    orderState: "ACCEPTED_SUCCESS_FEE",
    obligationKind: null,
    obligationState: null,
    setupReady: true,
    consentRecorded: true,
    receiptRecorded: false,
    ...overrides,
  }
}

function request(overrides: Partial<CaseFlowEvidenceRequestFact> = {}): CaseFlowEvidenceRequestFact {
  return { id: "request-1", status: "FULFILLED", dueAt: null, createdAt: PAST, ...overrides }
}

function upload(overrides: Partial<CaseFlowEvidenceVersionFact> = {}): CaseFlowEvidenceVersionFact {
  return {
    documentId: "document-1",
    versionId: "version-1",
    evidenceRequestId: "request-1",
    uploadStatus: "UPLOADED",
    scanStatus: "NO_THREATS_FOUND",
    validationStatus: "VALID",
    reviewStatus: "ACCEPTED",
    ...overrides,
  }
}

function facts(overrides: Partial<CaseFlowFacts> = {}): CaseFlowFacts {
  const stage = overrides.technicalStage ?? "PREPARATION"
  return {
    caseId: CASE_ID,
    reference: "RV-26-MRVWQ2",
    caseType: "REVIEW_PROTECTION",
    technicalStage: stage,
    caseStatus: "UNDER_REVIEW",
    serviceTrack: "MANAGED",
    outcome: null,
    outcomeSummary: "",
    customerId: "11111111-1111-4111-8111-111111111111",
    businessId: "22222222-2222-4222-8222-222222222222",
    locationId: "33333333-3333-4333-8333-333333333333",
    plannedNextAction: "",
    plannedNextActionDueAt: null,
    allowedTransitions: transitionMatrix[stage] ?? [],
    reopened: false,
    tasks: [],
    submissions: [],
    authorization: authorization(),
    customerActions: [],
    evidence: { requests: [request()], versions: [upload()] },
    packs: { packs: [], eligibleCount: 1 },
    commercial: { complete: true, quotes: [quote()] },
    payment: { complete: true, orders: [order()] },
    communications: [{
      id: "communication-1",
      templateKey: "EVIDENCE_REQUEST",
      lifecycle: "QUEUED",
      deliveryStatus: "DELIVERED",
      legacyStatus: null,
      draftedAt: PAST,
    }],
    complaints: { complete: true, open: [] },
    capabilities: { liveMailEnabled: false, paymentsEnabled: true, googleSubmissionLive: false },
    ...overrides,
  }
}

function pack(overrides: Partial<CaseFlowFacts["packs"]["packs"][number]> = {}) {
  return { id: "pack-1", packNumber: 1, status: "DRAFT", published: false, everPublished: false, itemCount: 1, ...overrides }
}

function primary(input: Partial<CaseFlowFacts>): CaseNextActionId | null {
  return resolveCaseFlow(facts(input), NOW).primaryAction?.id ?? null
}

describe("Managed remaining-journey rehearsal", () => {
  it("exercises preparation, submission tracking, outcome, fee and closure without Google or live payment", () => {
    expect(MANAGED_JOURNEY_REHEARSAL_STEPS).toContain("case_preparation")
    expect(primary({ technicalStage: "PREPARATION" })).toBe("CREATE_PREPARED_PACK")
    expect(primary({
      technicalStage: "PREPARATION",
      packs: { packs: [pack({ itemCount: 0 })], eligibleCount: 1 },
    })).toBe("ADD_PREPARED_PACK_ITEMS")
    expect(primary({
      technicalStage: "PREPARATION",
      packs: { packs: [pack({ status: "APPROVED", itemCount: 1 })], eligibleCount: 1 },
    })).toBe("PUBLISH_PREPARED_PACK")
    expect(primary({
      technicalStage: "PREPARATION",
      packs: { packs: [pack({ status: "APPROVED", published: true, everPublished: true })], eligibleCount: 1 },
    })).toBe("ADVANCE_TO_READY_TO_SUBMIT")
    expect(primary({
      technicalStage: "READY_TO_SUBMIT",
      packs: { packs: [pack({ status: "APPROVED", published: true, everPublished: true })], eligibleCount: 1 },
    })).toBe("RECORD_EXTERNAL_SUBMISSION")
    expect(primary({
      technicalStage: "SUBMITTED",
      packs: { packs: [pack({ status: "APPROVED", published: true, everPublished: true })], eligibleCount: 1 },
      submissions: [{ id: "submission-1", actor: "ADMIN", submittedAt: PAST, result: null }],
    })).toBe("MOVE_TO_WAITING_GOOGLE")
    expect(primary({
      technicalStage: "WAITING_GOOGLE",
      submissions: [{ id: "submission-1", actor: "ADMIN", submittedAt: PAST, result: null }],
    })).toBe("WAIT_FOR_GOOGLE")
    expect(primary({
      technicalStage: "OUTCOME_REVIEW",
      submissions: [{ id: "submission-1", actor: "ADMIN", submittedAt: PAST, result: "DECIDED" }],
      outcome: "RESTORED",
      outcomeSummary: "The profile was reinstated.",
    })).toBe("CLOSE_CASE")
    const unpaidFacts = facts({
      technicalStage: "OUTCOME_REVIEW",
      submissions: [{ id: "submission-1", actor: "ADMIN", submittedAt: PAST, result: "DECIDED" }],
      outcome: "RESTORED",
      outcomeSummary: "The profile was reinstated.",
      payment: { complete: true, orders: [order({ obligationKind: "success_fee", obligationState: "DUE", receiptRecorded: false })] },
    })
    expect(unpaidFacts.payment.orders[0]?.obligationState).toBe("DUE")
    expect(unpaidFacts.capabilities.googleSubmissionLive).toBe(false)
    expect(resolveCaseFlow(unpaidFacts, NOW).primaryAction?.id).toBe("CLOSE_CASE")
  })

  it("maps each negative rehearsal to an actual CaseFlow denial, not a name list", () => {
    const negatives: Record<(typeof MANAGED_JOURNEY_NEGATIVE_SCENARIOS)[number], CaseNextActionId | null> = {
      missing_agreement: primary({
        technicalStage: "AUTHORIZATION_REQUIRED",
        authorization: authorization({ serviceAgreementAccepted: false, authorizationReady: false }),
      }),
      missing_case_permission: primary({
        technicalStage: "AUTHORIZATION_REQUIRED",
        authorization: authorization({ caseManagementPermissionActive: false, authorizationReady: false }),
      }),
      revoked_permission: primary({
        technicalStage: "PREPARATION",
        authorization: authorization({
          caseManagementPermissionActive: false,
          authorizationReady: false,
          reviewRequired: ["CASE_MANAGEMENT_PERMISSION"],
        }),
        packs: { packs: [pack({ status: "APPROVED", published: true, everPublished: true })], eligibleCount: 1 },
      }),
      missing_or_revoked_google_access: primary({
        technicalStage: "AUTHORIZATION_REQUIRED",
        authorization: authorization({ managerAccessVerified: false, authorizationReady: false }),
      }),
      stale_preparation_or_approval: primary({
        technicalStage: "READY_TO_SUBMIT",
        packs: { packs: [pack({ status: "STALE", everPublished: true })], eligibleCount: 1 },
      }),
      duplicate_submission: primary({
        technicalStage: "READY_TO_SUBMIT",
        packs: { packs: [pack({ status: "APPROVED", published: true, everPublished: true })], eligibleCount: 1 },
        submissions: [{ id: "submission-1", actor: "ADMIN", submittedAt: PAST, result: null }],
      }),
      pending_outcome: primary({
        technicalStage: "WAITING_GOOGLE",
        submissions: [{ id: "submission-1", actor: "ADMIN", submittedAt: PAST, result: null }],
      }),
      unsuccessful_outcome: primary({
        technicalStage: "OUTCOME_REVIEW",
        submissions: [{ id: "submission-1", actor: "ADMIN", submittedAt: PAST, result: "DECIDED" }],
        outcome: "NOT_RESTORED",
        outcomeSummary: "The profile was not reinstated.",
      }),
      review_returning: primary({
        technicalStage: "FURTHER_REVIEW",
        submissions: [{ id: "submission-1", actor: "ADMIN", submittedAt: PAST, result: "NEEDS_INFO" }],
      }),
      verification_period_not_satisfied: primary({
        technicalStage: "WAITING_GOOGLE",
        submissions: [{ id: "submission-1", actor: "ADMIN", submittedAt: PAST, result: null }],
        tasks: [{ id: "task-1", title: "Follow up", owner: "ADMIN", kind: "FOLLOW_UP", status: "OPEN", dueAt: FUTURE }],
      }),
      premature_fee_approval: primary({
        technicalStage: "PREPARATION",
        packs: { packs: [pack({ status: "APPROVED", published: true, everPublished: true })], eligibleCount: 1 },
        payment: { complete: true, orders: [order({ obligationKind: "success_fee", obligationState: null })] },
      }),
      duplicate_fee_invoice: primary({
        technicalStage: "OUTCOME_REVIEW",
        submissions: [{ id: "submission-1", actor: "ADMIN", submittedAt: PAST, result: "DECIDED" }],
        outcome: "RESTORED",
        outcomeSummary: "The profile was reinstated.",
        payment: { complete: true, orders: [order({ obligationKind: "success_fee", obligationState: "DUE", receiptRecorded: false })] },
      }),
      unsettled_payment_state: primary({
        technicalStage: "OUTCOME_REVIEW",
        submissions: [{ id: "submission-1", actor: "ADMIN", submittedAt: PAST, result: "DECIDED" }],
        outcome: "RESTORED",
        outcomeSummary: "The profile was reinstated.",
        payment: { complete: true, orders: [order({ obligationKind: "success_fee", obligationState: "FAILED" })] },
      }),
      cancellation_or_withdrawal: primary({
        technicalStage: "FINISHED",
        caseStatus: "CANCELLED",
        outcome: "WITHDRAWN",
        outcomeSummary: "The customer withdrew the case.",
      }),
      premature_closure: primary({
        technicalStage: "OUTCOME_REVIEW",
        submissions: [{ id: "submission-1", actor: "ADMIN", submittedAt: PAST, result: null }],
      }),
    }
    expect(negatives.missing_agreement).toBe("ISSUE_SERVICE_AGREEMENT")
    expect(negatives.missing_case_permission).toBe("ISSUE_CASE_PERMISSION")
    expect(negatives.revoked_permission).toBe("RESOLVE_AUTHORISATION_REVIEW")
    expect(negatives.missing_or_revoked_google_access).toBe("VERIFY_MANAGER_ACCESS")
    expect(negatives.stale_preparation_or_approval).toBe("FIX_PREPARED_PACK")
    expect(negatives.duplicate_submission).toBe("REVIEW_SUBMISSION_DECISION")
    expect(negatives.pending_outcome).toBe("WAIT_FOR_GOOGLE")
    expect(negatives.unsuccessful_outcome).toBe("CLOSE_CASE")
    expect(negatives.review_returning).toBe("PERFORM_FURTHER_REVIEW")
    expect(negatives.verification_period_not_satisfied).toBe("WAIT_FOR_GOOGLE")
    expect(negatives.premature_fee_approval).toBe("ADVANCE_TO_READY_TO_SUBMIT")
    expect(negatives.duplicate_fee_invoice).toBe("CLOSE_CASE")
    expect(negatives.unsettled_payment_state).toBe("CLOSE_CASE")
    expect(negatives.cancellation_or_withdrawal).toBeNull()
    expect(negatives.premature_closure).toBe("REVIEW_SUBMISSION_DECISION")
    expect(Object.keys(negatives).sort()).toEqual([...MANAGED_JOURNEY_NEGATIVE_SCENARIOS].sort())
  })
})

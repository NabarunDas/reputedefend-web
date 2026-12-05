import { describe, expect, it } from "vitest"
import { emptyQuestionnaireAnswers } from "./questionnaire-types"
import {
  parsePreferenceReviewRead,
  parsePreferenceReviewSnapshot,
  preferenceReviewHref,
} from "./preference-review-types"

const answers = emptyQuestionnaireAnswers()
answers.business.tradingName = "ABC Plumbing"

describe("preference review customer parsers", () => {
  it("hides unpublished draft snapshots from customers", () => {
    expect(parsePreferenceReviewSnapshot({
      status: "preparing",
      reviewVersion: 1,
      recordVersion: 2,
    })).toMatchObject({ status: "preparing", answers: null })
    expect(parsePreferenceReviewSnapshot({
      status: "draft",
      reviewVersion: 1,
      recordVersion: 2,
      answers,
    })).toBeNull()
  })

  it("parses ready, confirmed and none customer states", () => {
    expect(parsePreferenceReviewRead({
      status: "ready",
      reference: "VC-26-W6WUPJ",
      businessName: "ABC Plumbing",
      product: "Telloya",
      customerState: "none",
      review: null,
      openChangeRequest: null,
      confirmedAt: null,
    })).toMatchObject({ customerState: "none", review: null })

    expect(parsePreferenceReviewRead({
      status: "ready",
      reference: "VC-26-W6WUPJ",
      businessName: "ABC Plumbing",
      product: "Telloya",
      customerState: "ready_for_review",
      review: {
        status: "ready_for_review",
        reviewVersion: 1,
        recordVersion: 2,
        answers,
        uncertainty: {},
        locationOverrides: [],
        outstandingInformation: null,
        agreedNextActions: null,
        publishedAt: "2026-12-04T10:00:00.000Z",
        confirmedAt: null,
      },
      openChangeRequest: null,
      confirmedAt: null,
    }, "VC-26-W6WUPJ")).toMatchObject({
      customerState: "ready_for_review",
      review: { status: "ready_for_review", reviewVersion: 1 },
    })
  })

  it("rejects mismatched references and internal-note leakage is not a field", () => {
    expect(parsePreferenceReviewRead({
      status: "ready",
      reference: "VC-26-AAAAAA",
      businessName: "ABC Plumbing",
      product: "Telloya",
      customerState: "ready_for_review",
      review: null,
    }, "VC-26-W6WUPJ")).toBeNull()
    const parsed = parsePreferenceReviewRead({
      status: "ready",
      reference: "VC-26-W6WUPJ",
      businessName: "ABC Plumbing",
      product: "Complete",
      customerState: "preparing_receptionist",
      review: {
        status: "confirmed",
        reviewVersion: 2,
        recordVersion: 4,
        answers,
        uncertainty: {},
        locationOverrides: [],
        outstandingInformation: null,
        agreedNextActions: null,
        publishedAt: "2026-12-04T10:00:00.000Z",
        confirmedAt: "2026-12-04T12:00:00.000Z",
      },
      openChangeRequest: null,
      confirmedAt: "2026-12-04T12:00:00.000Z",
      internalNotes: "staff only",
    })
    expect(parsed && "internalNotes" in parsed).toBe(false)
    expect(preferenceReviewHref("VC-26-W6WUPJ")).toBe("/portal/onboarding/setup/VC-26-W6WUPJ/preferences")
  })
})

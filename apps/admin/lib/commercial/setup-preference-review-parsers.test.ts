import { describe, expect, it } from "vitest"
import { emptyQuestionnaireAnswers } from "./setup-questionnaire-types"
import {
  expectedPreferenceReviewVersion,
  parseAdminPreferenceReview,
  parsePreferenceReviewCommandPayload,
} from "./setup-preference-review-parsers"

const answers = emptyQuestionnaireAnswers()
answers.business.tradingName = "Harbour Bakery"

const completeness = {
  blocking: [],
  incomplete: [],
  optional: [{ path: "business.website", label: "Website", reason: "optional_empty" }],
  publishable: true,
}

describe("expectedPreferenceReviewVersion", () => {
  it("uses 0 when preparing a new working review after confirmation", () => {
    expect(expectedPreferenceReviewVersion("prepare", null)).toBe(0)
    expect(expectedPreferenceReviewVersion("prepare", { status: "confirmed", recordVersion: 2 })).toBe(0)
    expect(expectedPreferenceReviewVersion("prepare", { status: "superseded", recordVersion: 3 })).toBe(0)
    expect(expectedPreferenceReviewVersion("prepare", { status: "draft", recordVersion: 4 })).toBe(4)
    expect(expectedPreferenceReviewVersion("publish", { status: "confirmed", recordVersion: 2 })).toBe(2)
  })
})

describe("parsePreferenceReviewCommandPayload", () => {
  it("accepts prepare, publish and revise without answer payloads", () => {
    expect(parsePreferenceReviewCommandPayload({
      subscriptionId: "a033a000-0000-4000-8000-000000000031",
      operation: "prepare",
      expectedVersion: 0,
    })).toEqual({
      subscriptionId: "a033a000-0000-4000-8000-000000000031",
      operation: "prepare",
      expectedVersion: 0,
    })
    expect(parsePreferenceReviewCommandPayload({
      subscriptionId: "a033a000-0000-4000-8000-000000000031",
      operation: "publish",
      expectedVersion: 2,
    })?.operation).toBe("publish")
    expect(parsePreferenceReviewCommandPayload({
      subscriptionId: "a033a000-0000-4000-8000-000000000031",
      operation: "revise",
      expectedVersion: 3,
    })?.operation).toBe("revise")
  })

  it("requires valid snapshot answers for save_draft", () => {
    expect(parsePreferenceReviewCommandPayload({
      subscriptionId: "a033a000-0000-4000-8000-000000000031",
      operation: "save_draft",
      expectedVersion: 1,
      answers,
      uncertainty: {},
      locationOverrides: [],
      outstandingInformation: "Need holiday hours",
    })).toMatchObject({
      operation: "save_draft",
      outstandingInformation: "Need holiday hours",
    })
    expect(parsePreferenceReviewCommandPayload({
      subscriptionId: "a033a000-0000-4000-8000-000000000031",
      operation: "save_draft",
      expectedVersion: 1,
      answers: { unexpected: true },
    })).toBeNull()
    expect(parsePreferenceReviewCommandPayload({
      subscriptionId: "not-a-uuid-needed-here",
      operation: "confirm",
      expectedVersion: 1,
    })).toBeNull()
  })
})

describe("parseAdminPreferenceReview", () => {
  it("parses a draft workspace and keeps internal completeness labels", () => {
    const parsed = parseAdminPreferenceReview({
      status: "ready",
      subscriptionId: "a033a000-0000-4000-8000-000000000031",
      reference: "VC-26-HND2AB",
      consultationStatus: "completed",
      consultationRecordVersion: 6,
      reviewedQuestionnaireVersion: 3,
      outstandingInformation: "Need holiday hours",
      agreedNextActions: "Publish after hours",
      questionnaireRecordVersion: 3,
      questionnaireStatus: "submitted",
      currentQuestionnaireAnswers: answers,
      currentQuestionnaireUncertainty: {},
      currentLocationOverrides: [],
      review: {
        id: "a033a000-0000-4000-8000-000000000099",
        reviewVersion: 1,
        recordVersion: 2,
        status: "draft",
        questionnaireRecordVersion: 3,
        consultationRecordVersion: 6,
        reviewedQuestionnaireVersion: 3,
        answers,
        uncertainty: {},
        locationOverrides: [],
        completeness,
        outstandingInformation: "Need holiday hours",
        agreedNextActions: "Publish after hours",
        publishedAt: null,
        confirmedAt: null,
        updatedAt: "2026-12-04T10:00:00.000Z",
      },
      versions: [{
        reviewVersion: 1,
        recordVersion: 2,
        status: "draft",
        publishedAt: null,
        confirmedAt: null,
        supersededByReviewVersion: null,
      }],
      changeRequests: [],
      configurationReadiness: null,
    })
    expect(parsed).toMatchObject({
      status: "ready",
      consultationStatus: "completed",
      review: { status: "draft", reviewVersion: 1, completeness: { publishable: true } },
    })
  })

  it("rejects unknown review statuses", () => {
    expect(parseAdminPreferenceReview({
      status: "ready",
      subscriptionId: "a033a000-0000-4000-8000-000000000031",
      reference: "VC-26-HND2AB",
      review: { status: "live", reviewVersion: 1, recordVersion: 1, answers, completeness },
    })).toBeNull()
  })
})

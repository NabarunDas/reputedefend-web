import { describe, expect, it } from "vitest"
import { DEV_QA_MANAGED_REVIEW_FIXTURE, MEADOW_PRESERVED_CASE } from "./managed-journey"
import {
  remainingJourneyAllowed,
  remainingJourneyBlocksRealEffects,
  remainingJourneyCanRecord,
  remainingJourneyCoversCatalogue,
  remainingJourneyEventsFromNotes,
  remainingJourneyGate,
  remainingJourneyHistory,
  remainingJourneyNext,
  remainingJourneyNote,
  remainingJourneyAuditWithNote,
  type RemainingJourneyEvent,
} from "./remaining-journey"

function event(step: RemainingJourneyEvent["step"]): RemainingJourneyEvent {
  return { step, at: "2026-06-01T12:00:00.000Z", note: "Isolated rehearsal.", simulated: true }
}

describe("remaining journey harness", () => {
  it("stays closed on Meadow, QATEST and Harbour QA Two, and open only on the designated Managed Review fixture", () => {
    expect(remainingJourneyAllowed(MEADOW_PRESERVED_CASE).allowed).toBe(false)
    expect(remainingJourneyAllowed("RV-26-QATEST").allowed).toBe(false)
    expect(remainingJourneyAllowed("RV-26-ZEPMNB").allowed).toBe(false)
    expect(remainingJourneyAllowed(DEV_QA_MANAGED_REVIEW_FIXTURE).allowed).toBe(true)
    expect(remainingJourneyAllowed("RV-26-ABCDEF").allowed).toBe(false)
  })

  it("walks manager access through sandbox payment, receipt and closure without live effects", () => {
    expect(remainingJourneyCoversCatalogue()).toBe(true)
    expect(remainingJourneyNext([])).toBe("manager_access_prerequisite")
    expect(remainingJourneyCanRecord([], "case_preparation").allowed).toBe(false)
    expect(remainingJourneyCanRecord([], "manager_access_prerequisite").allowed).toBe(true)
    expect(remainingJourneyCanRecord([], "manager_access_prerequisite").reason).toMatch(/does not write a VERIFIED/)
    const throughSubmission = [
      event("manager_access_prerequisite"),
      event("case_preparation"),
      event("internal_review_and_approval"),
      event("simulated_submission"),
    ]
    const pending = [...throughSubmission, event("pending_outcome")]
    const invoiced = [
      ...pending,
      event("successful_outcome"),
      event("success_verification"),
      event("conditional_fee_eligibility"),
      event("simulated_invoicing_and_payment"),
    ]
    expect(remainingJourneyNext(throughSubmission)).toBe("pending_outcome")
    expect(remainingJourneyCanRecord(throughSubmission, "successful_outcome").allowed).toBe(false)
    expect(remainingJourneyCanRecord(throughSubmission, "unsuccessful_outcome").reason).toMatch(/pending stage/)
    expect(remainingJourneyCanRecord(pending, "successful_outcome").allowed).toBe(true)
    expect(remainingJourneyCanRecord(pending, "case_closure").allowed).toBe(false)
    expect(remainingJourneyNext(invoiced)).toBe("customer_receipt")
    expect(remainingJourneyNext([...invoiced, event("customer_receipt")])).toBe("case_closure")
    expect(remainingJourneyNext([...invoiced, event("customer_receipt"), event("case_closure")])).toBe("complete")
    expect(remainingJourneyBlocksRealEffects("simulated_invoicing_and_payment")).toEqual(expect.arrayContaining([
      "No live Google submission.",
      "No live payment collection.",
      "Stripe sandbox or test-mode events only. Not a live charge.",
    ]))
    expect(remainingJourneyBlocksRealEffects("customer_receipt")).toEqual(expect.arrayContaining([
      "A sandbox receipt is not a live customer charge.",
    ]))
  })

  it("allows an unsuccessful outcome without creating a collectible fee", () => {
    const pending = [
      event("manager_access_prerequisite"),
      event("case_preparation"),
      event("internal_review_and_approval"),
      event("simulated_submission"),
      event("pending_outcome"),
    ]
    expect(remainingJourneyCanRecord(pending, "unsuccessful_outcome").allowed).toBe(true)
    const unsuccessful = [...pending, event("unsuccessful_outcome")]
    expect(remainingJourneyNext(unsuccessful)).toBe("case_closure")
    expect(remainingJourneyCanRecord(unsuccessful, "simulated_invoicing_and_payment").allowed).toBe(false)
    expect(remainingJourneyCanRecord(unsuccessful, "customer_receipt").allowed).toBe(false)
  })

  it("stays closed outside canonical DEV and persists labelled notes", () => {
    expect(remainingJourneyGate({
      projectRef: "prod-ref",
      vercelEnv: "preview",
      nodeEnv: "production",
      supabaseUrl: "https://prod-ref.supabase.co",
      caseRef: DEV_QA_MANAGED_REVIEW_FIXTURE,
    }).allowed).toBe(false)
    expect(remainingJourneyGate({
      projectRef: "zxrpyhqjlkkyjphctiam",
      vercelEnv: "preview",
      nodeEnv: "production",
      supabaseUrl: "https://zxrpyhqjlkkyjphctiam.supabase.co",
      caseRef: DEV_QA_MANAGED_REVIEW_FIXTURE,
    }).allowed).toBe(true)
    expect(remainingJourneyGate({
      projectRef: "zxrpyhqjlkkyjphctiam",
      vercelEnv: "preview",
      nodeEnv: "production",
      supabaseUrl: "https://zxrpyhqjlkkyjphctiam.supabase.co",
      caseRef: "RV-26-QATEST",
    }).allowed).toBe(false)
    const note = remainingJourneyNote("pending_outcome", "Waiting on the simulated Google decision.")
    expect(note).toContain("SIMULATED / DEV QA ONLY remaining-journey")
    expect(note).toContain("step=pending_outcome")
    expect(note).toContain("does not submit to Google")
    expect(remainingJourneyEventsFromNotes([
      { note, createdAt: "2026-06-01T12:00:00.000Z" },
      { note: "Ordinary internal note.", createdAt: "2026-06-01T12:01:00.000Z" },
    ])).toEqual([{
      step: "pending_outcome",
      at: "2026-06-01T12:00:00.000Z",
      note,
      simulated: true,
    }])
    expect(remainingJourneyHistory("case-1", [])).toEqual([])
    const audit = remainingJourneyAuditWithNote([], note, "2026-06-01T12:00:00.000Z")
    expect(remainingJourneyHistory("case-1", audit)[0]?.step).toBe("pending_outcome")
    expect(remainingJourneyHistory("case-1", audit)).toEqual(remainingJourneyHistory("case-2", audit))
    expect(remainingJourneyHistory("case-1", [])).toEqual([])
  })
})

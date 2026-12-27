import { describe, expect, it } from "vitest"
import { MEADOW_PRESERVED_CASE } from "./managed-journey"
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
  it("stays closed on Meadow and open only on the designated fixture", () => {
    expect(remainingJourneyAllowed(MEADOW_PRESERVED_CASE).allowed).toBe(false)
    expect(remainingJourneyAllowed("RV-26-QATEST").allowed).toBe(true)
    expect(remainingJourneyAllowed("RV-26-ABCDEF").allowed).toBe(false)
  })

  it("walks preparation through simulated invoice states without live effects", () => {
    expect(remainingJourneyCoversCatalogue()).toBe(true)
    expect(remainingJourneyNext([])).toBe("case_preparation")
    const recorded = [
      event("case_preparation"),
      event("internal_review_and_approval"),
      event("simulated_submission"),
      event("pending_outcome"),
      event("successful_outcome"),
      event("success_verification"),
      event("conditional_fee_eligibility"),
      event("simulated_invoicing_and_payment"),
      event("case_closure"),
    ]
    expect(remainingJourneyNext(recorded.slice(0, 3))).toBe("pending_outcome")
    expect(remainingJourneyCanRecord(recorded.slice(0, 3), "successful_outcome").allowed).toBe(false)
    expect(remainingJourneyCanRecord(recorded.slice(0, 3), "unsuccessful_outcome").reason).toMatch(/pending stage/)
    expect(remainingJourneyCanRecord(recorded.slice(0, 4), "successful_outcome").allowed).toBe(true)
    expect(remainingJourneyCanRecord(recorded.slice(0, 4), "case_closure").allowed).toBe(false)
    expect(remainingJourneyNext(recorded)).toBe("complete")
    expect(remainingJourneyBlocksRealEffects("simulated_invoicing_and_payment")).toEqual(expect.arrayContaining([
      "No live Google submission.",
      "No live payment collection.",
      "Simulated invoice states are not collectible debt.",
    ]))
  })

  it("allows an unsuccessful outcome without creating a collectible fee", () => {
    const pending = [
      event("case_preparation"),
      event("internal_review_and_approval"),
      event("simulated_submission"),
      event("pending_outcome"),
    ]
    expect(remainingJourneyCanRecord(pending, "unsuccessful_outcome").allowed).toBe(true)
    expect(remainingJourneyNext([...pending, event("unsuccessful_outcome")])).toBe("case_closure")
  })

  it("stays closed outside canonical DEV and persists labelled notes", () => {
    expect(remainingJourneyGate({
      projectRef: "prod-ref",
      vercelEnv: "preview",
      nodeEnv: "production",
      supabaseUrl: "https://prod-ref.supabase.co",
      caseRef: "RV-26-QATEST",
    }).allowed).toBe(false)
    expect(remainingJourneyGate({
      projectRef: "zxrpyhqjlkkyjphctiam",
      vercelEnv: "preview",
      nodeEnv: "production",
      supabaseUrl: "https://zxrpyhqjlkkyjphctiam.supabase.co",
      caseRef: "RV-26-QATEST",
    }).allowed).toBe(true)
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

// @vitest-environment jsdom
import React from "react"
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import type { CaseDetail } from "@/lib/cases/model"
import type { CaseFlowFacts, CaseFlowModel } from "@/lib/case-flow/model"

const getCase = vi.fn()
const getCaseAuthorization = vi.fn()
const loadCaseFlow = vi.fn()
vi.mock("@/lib/cases/queries", () => ({ getCase: (...args: unknown[]) => getCase(...args) }))
vi.mock("@/lib/authorization/queries", () => ({ getCaseAuthorization: (...args: unknown[]) => getCaseAuthorization(...args) }))
vi.mock("@/lib/case-flow/load", () => ({ loadCaseFlow: (...args: unknown[]) => loadCaseFlow(...args) }))
vi.mock("next/link", () => ({
  default({ href, children, ...props }: { href: string; children: React.ReactNode } & Record<string, unknown>) {
    return <a href={href} {...props}>{children}</a>
  },
}))
vi.mock("../forms", () => ({
  PlanForm: () => null, TransitionForm: () => null, NoteForm: () => null, TaskForm: () => null,
  ResolveTask: () => null, SubmissionForm: () => <p>submission form</p>, ResolveSubmission: () => null, CloseForm: () => null,
}))
vi.mock("./authorization-forms", () => ({
  AuthorizationPanel: () => <section><h3>Agreements &amp; permissions</h3></section>,
}))
vi.mock("./remaining-journey-panel", () => ({
  RemainingJourneyPanel: () => null,
}))
const redirectTo = vi.hoisted(() => vi.fn())
const requireStaff = vi.hoisted(() => vi.fn())
const loadIntakeMailRetryOffer = vi.hoisted(() => vi.fn(async (): Promise<{
  destinations: [
    { role: "Customer acknowledgement" | "Internal notification"; recipient: string; willSend: boolean },
    { role: "Customer acknowledgement" | "Internal notification"; recipient: string; willSend: boolean },
  ]
} | null> => null))
vi.mock("@/lib/case-intake-mail/load", () => ({
  loadIntakeMailRetryOffer: () => loadIntakeMailRetryOffer(),
}))
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND") },
  redirect: (url: string) => {
    redirectTo(url)
    throw new Error(`REDIRECT ${url}`)
  },
  useRouter: () => ({ refresh: () => undefined }),
}))
vi.mock("@/lib/require-staff", () => ({ requireStaff: () => requireStaff() }))
vi.mock("@/lib/dev-qa/operational-isolated-staff", () => ({
  staffOperationalIsolatedAllowed: vi.fn(async () => false),
}))

import CasePage from "./page"
import { CASE_ID, caseDetail, cockpitScenarios, componentScenarios, facts, flowFrom, type CockpitScenarioName } from "./cockpit/fixtures"

afterEach(() => cleanup())
beforeEach(() => {
  getCase.mockReset()
  loadCaseFlow.mockReset()
  getCaseAuthorization.mockReset().mockResolvedValue({ caseId: CASE_ID, readiness: { authorizationReady: false } })
})

/** The legacy case and the projection, lined up on the same facts. */
function arrange(facts: CaseFlowFacts, overrides: Partial<CaseDetail> = {}) {
  const c = caseDetail({
    stage: facts.technicalStage as CaseDetail["stage"],
    track: facts.serviceTrack as CaseDetail["track"],
    status: facts.caseStatus,
    outcome: facts.outcome as CaseDetail["outcome"],
    summary: facts.outcomeSummary,
    transitions: facts.allowedTransitions as CaseDetail["transitions"],
    ...overrides,
  })
  getCase.mockResolvedValue(c)
  loadCaseFlow.mockResolvedValue(flowFrom(facts))
  return c
}

async function showFacts(facts: CaseFlowFacts, overrides: Partial<CaseDetail> = {}) {
  const c = arrange(facts, overrides)
  render(await CasePage({ params: Promise.resolve({ id: CASE_ID }), searchParams: Promise.resolve({}) }))
  return { c, flow: flowFrom(facts) }
}

async function show(name: CockpitScenarioName, overrides: Partial<CaseDetail> = {}) {
  return showFacts(cockpitScenarios[name], overrides)
}

describe("the case cockpit, across the states operators see", () => {
  const expected: Array<[CockpitScenarioName, string]> = [
    ["newCase", "Review the new case"],
    ["evidenceNothingAskedFor", "Raise an evidence request"],
    ["evidenceWaitingForCustomer", "Waiting for the customer to upload evidence"],
    ["evidenceScanProblem", "Refresh the evidence security check"],
    ["serviceNeedsQuote", "Create the quote"],
    ["managedWaitingForAgreement", "Review the agreement or permission email"],
    ["managedPermissionInReview", "Re-establish an invalidated permission"],
    ["guidedWaitingForPayment", "Waiting for the upfront payment"],
    ["preparationApprovePack", "Approve the completed pack"],
    ["readyToSubmitNeedsPublish", "Send the completed pack"],
    ["readyToSubmitRecordSubmission", "Close the Guided preparation"],
    ["waitingForGoogle", "Close the Guided preparation"],
    ["furtherReview", "Close the Guided preparation"],
    ["outcomeReview", "Close the Guided preparation"],
  ]

  it.each(expected)("%s leads with the one thing to do next", async (name, label) => {
    await show(name)
    const card = document.getElementById("case-next-action")!
    expect(within(card).getByRole("heading", { level: 2 })).toHaveTextContent(label)
  })

  it.each(expected)("%s puts the case journey above the workspace", async name => {
    await show(name)
    const journey = screen.getByRole("heading", { name: "Case journey" })
    expect(journey.compareDocumentPosition(screen.getByRole("heading", { name: "Work on this case" })))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(within(journey.closest("section")!).getAllByRole("listitem")).toHaveLength(9)
  })

  it.each(expected)("%s has exactly one page heading, and it is the reference", async name => {
    const { c } = await show(name)
    const headings = screen.getAllByRole("heading", { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0]).toHaveTextContent(c.reference)
  })

  it("names the client, the business, the service track and the priority in the header", async () => {
    await show("managedWaitingForAgreement")
    const header = screen.getByRole("heading", { level: 1 }).closest("header")!
    expect(within(header).getByText("Alex Mercer — Mercer Bakery")).toBeInTheDocument()
    expect(within(header).getByText("Service: Managed")).toBeInTheDocument()
    expect(within(header).getByText("Normal priority")).toBeInTheDocument()
    expect(within(header).getByText("Open")).toBeInTheDocument()
    expect(within(header).getByRole("link", { name: "Client record" })).toHaveAttribute("href", `/records/client/${cockpitScenarios.newCase.customerId}`)
  })

  it("keeps the technical stage out of the headline but available lower down", async () => {
    await show("readyToSubmitRecordSubmission")
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("PR-1042")
    expect(screen.getByRole("heading", { level: 1 }).textContent).not.toMatch(/READY_TO_SUBMIT/)
    expect(screen.getByText("Ready to submit (READY_TO_SUBMIT)")).toBeInTheDocument()
  })

  it("renders the record links safely when the case has no location", async () => {
    await show("newCase", { locationId: "" as unknown as string })
    expect(screen.getAllByText("No location recorded").length).toBeGreaterThan(0)
    expect(document.body.innerHTML).not.toMatch(/href="\/records\/location\/"/)
  })
})

const checklist = () => screen.queryByRole("heading", { name: "Case prerequisites" })
const prerequisitePhase = (flow: CaseFlowModel) => flow.phases.find(phase => phase.id === "PREREQUISITES")!.state

describe("blockers, attention and prerequisites", () => {
  it("shows what is blocking immediately after the recommendation", async () => {
    await show("guidedWaitingForPayment")
    const blockers = screen.getByRole("heading", { name: "Blocking progress" })
    expect(within(blockers.closest("section")!).getByRole("heading", { name: "The upfront payment has not been collected" })).toBeInTheDocument()
    expect(document.getElementById("case-next-action")!.compareDocumentPosition(blockers))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it("omits the blockers section entirely when nothing is blocking", async () => {
    await show("newCase")
    expect(screen.queryByRole("heading", { name: "Blocking progress" })).toBeNull()
  })

  it("keeps supporting attention below the one dominant recommendation", async () => {
    await show("evidenceScanProblem")
    const attention = screen.getByRole("heading", { name: "Other things needing attention" })
    expect(within(attention.closest("section")!).getByRole("heading", { name: "A security scan result is missing" })).toBeInTheDocument()
    expect(document.getElementById("case-next-action")!.compareDocumentPosition(attention))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it("lists the Managed prerequisite groups with their individual items", async () => {
    await show("managedWaitingForAgreement")
    const section = screen.getByRole("heading", { name: "Case prerequisites" }).closest("section")!
    expect(within(section).getAllByRole("listitem")).toHaveLength(8)
    expect(within(section).getByText("The service agreement is accepted")).toBeInTheDocument()
  })

  it("shows no prerequisite section on a track that has none", async () => {
    await show("newCase")
    expect(checklist()).toBeNull()
  })

  it("never prints a reason code, a blocker code or an action id", async () => {
    await show("managedPermissionInReview")
    const cockpit = document.querySelector(".cockpit-split")!.parentElement!
    const text = Array.from(cockpit.children).slice(0, 6).map(node => node.textContent).join(" ")
    expect(text).not.toMatch(/AUTHORISATION_IN_REVIEW|RESOLVE_AUTHORISATION_REVIEW|AUTHORISATION_REVIEW_REQUIRED/)
  })
})

/**
 * The checklist follows the journey, not the existence of the groups: UX-1
 * returns them for the whole life of a Guided or Managed case, and these say
 * which part of that life is the part worth reading them in. Each one asserts
 * the resolver's own phase state first, so a test can never agree with the
 * page about a readiness neither of them worked out.
 */
describe("when the prerequisite checklist is worth reading", () => {
  it("holds it back while the service is still being chosen, though the model already lists it", async () => {
    const { flow } = await show("serviceNeedsQuote")
    expect(prerequisitePhase(flow)).toBe("UPCOMING")
    expect(flow.prerequisites.length).toBeGreaterThan(0)
    expect(checklist()).toBeNull()
  })

  it("shows it while the case is at the prerequisites phase", async () => {
    const { flow } = await show("managedWaitingForAgreement")
    expect(prerequisitePhase(flow)).toBe("CURRENT")
    expect(checklist()).toBeInTheDocument()
  })

  it("drops it once preparation has started and the prerequisites still hold", async () => {
    const { flow } = await show("preparationApprovePack")
    expect(prerequisitePhase(flow)).toBe("COMPLETE")
    expect(flow.prerequisites.length).toBeGreaterThan(0)
    expect(checklist()).toBeNull()
  })

  it("leaves it out at the submission phase too", async () => {
    const { flow } = await show("readyToSubmitRecordSubmission")
    expect(prerequisitePhase(flow)).toBe("COMPLETE")
    expect(flow.prerequisites.length).toBeGreaterThan(0)
    expect(checklist()).toBeNull()
  })

  it("brings it back when a permission is invalidated long after it was met", async () => {
    const { flow } = await showFacts(componentScenarios.managedPermissionInvalidatedLater)
    expect(flow.phase).toBe("PREPARATION")
    expect(prerequisitePhase(flow)).toBe("NEEDS_ATTENTION")
    expect(checklist()).toBeInTheDocument()
    expect(within(checklist()!.closest("section")!).getByText("The case-management permission is active")).toBeInTheDocument()
  })

  it("does not resurrect it on a finished case", async () => {
    const { flow } = await show("closedSuccessfully")
    expect(prerequisitePhase(flow)).toBe("COMPLETE")
    expect(flow.prerequisites.length).toBeGreaterThan(0)
    expect(checklist()).toBeNull()
  })
})

describe("a closed case", () => {
  it("still uses the cockpit, with the outcome in place of a recommendation", async () => {
    await show("closedSuccessfully")
    const card = document.getElementById("case-next-action")!
    expect(within(card).getByRole("heading", { name: "This case is closed" })).toBeInTheDocument()
    expect(within(card).queryByRole("link")).toBeNull()
    expect(screen.getByText("9 of 9 phases complete.")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Closure" })).toBeInTheDocument()
  })

  it("keeps an open complaint visible and does not resurrect old prerequisites", async () => {
    await show("closedWithOpenComplaint")
    expect(screen.getByRole("heading", { name: "There is an open complaint about this case" })).toBeInTheDocument()
    expect(checklist()).toBeNull()
    expect(screen.queryByRole("heading", { name: "Blocking progress" })).toBeNull()
  })

  it("keeps the reopen path and drops the commands a closed case cannot run", async () => {
    await show("closedSuccessfully")
    expect(screen.getByText("Reopen with a new task")).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Progress case" })).toBeNull()
    expect(screen.queryByRole("heading", { name: "Close or withdraw this case" })).toBeNull()
    expect(screen.queryByRole("heading", { name: "Agreements & permissions" })).toBeNull()
  })

  it("says so when a case has been reopened", async () => {
    await showFacts({ ...cockpitScenarios.furtherReview, reopened: true })
    expect(screen.getByText("This case was previously closed and has been reopened for further work.")).toBeInTheDocument()
  })
})

describe("the case workspace below the cockpit", () => {
  it("groups the work, the workspaces, the details and the history", async () => {
    await show("preparationApprovePack")
    for (const group of ["Work on this case", "Supporting workspaces", "Case details", "History"]) {
      expect(screen.getByRole("heading", { name: group, level: 2 })).toBeInTheDocument()
    }
  })

  it("gives each same-page action an anchor the recommendation can reach", async () => {
    await show("preparationApprovePack")
    for (const id of ["case-plan", "case-progress", "case-authorisation", "case-tasks", "case-submissions", "case-closure"]) {
      expect(document.getElementById(id)).not.toBeNull()
    }
  })

  it("opens the section the recommendation points at", async () => {
    await show("outcomeReview")
    const closure = document.getElementById("case-closure")!
    expect(closure.querySelector("details")).toHaveAttribute("open")
    expect(document.getElementById("case-plan")!.querySelector("details")).not.toHaveAttribute("open")
  })

  it("calls the stored plan a recorded plan, not the next action", async () => {
    await show("newCase", { nextAction: "Call the customer", due: "2026-06-20T09:00:00.000Z" })
    expect(screen.getByText("Recorded plan: Call the customer — 20 Jun 2026, 10:00")).toBeInTheDocument()
    expect(screen.queryByText(/^Next action:/)).toBeNull()
  })

  it("keeps the original request, the received date and the review protection warning", async () => {
    await show("newCase", { type: "REVIEW_PROTECTION" })
    expect(screen.getByRole("heading", { name: "Original request" })).toBeInTheDocument()
    expect(screen.getByText("The business profile was suspended without warning.")).toBeInTheDocument()
    expect(screen.getByText("Received 18 May 2026, 11:00.")).toBeInTheDocument()
    expect(screen.getByText(/The exact review URL and agreed scope still need to be recorded/)).toBeInTheDocument()
  })

  it("links the case to the evidence workspace", async () => {
    await show("newCase")
    expect(screen.getByRole("heading", { name: "Evidence & Documents" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Open evidence workspace" })).toHaveAttribute("href", `/cases/${CASE_ID}/evidence`)
    expect(screen.getByRole("heading", { name: "Agreements & permissions" })).toBeTruthy()
    expect(screen.queryByRole("link", { name: /customer portal/i })).toBeNull()
    expect(document.body.innerHTML).not.toMatch(/href=["'][^"']*customer[^"']*portal/i)
  })

  it("keeps the case communications link", async () => {
    await show("newCase")
    expect(screen.getByRole("link", { name: "Open case communications" })).toHaveAttribute("href", `/cases/${CASE_ID}/communications`)
  })

  it("puts open tasks above the ones already dealt with, and counts them", async () => {
    await show("newCase", {
      tasks: [
        { id: "t1", caseId: CASE_ID, reference: "PR-1042", title: "Chase the customer", owner: "ADMIN", kind: "FOLLOW_UP", due: "2026-06-10T09:00:00.000Z", source: "agreed on the phone", timezone: "Europe/London", status: "OPEN", resolution: "" },
        { id: "t2", caseId: CASE_ID, reference: "PR-1042", title: "Old call", owner: "ADMIN", kind: "CALL", due: "2026-05-10T09:00:00.000Z", source: "agreed on the phone", timezone: "Europe/London", status: "DONE", resolution: "Completed" },
      ],
    })
    expect(screen.getByRole("heading", { name: "Tasks (1 open)" })).toBeInTheDocument()
    expect(screen.getByText("Chase the customer")).toBeInTheDocument()
    expect(screen.getByText("Completed and cancelled tasks (1)")).toBeInTheDocument()
  })

  it("keeps the submission form behind the same stage and track gate as before", async () => {
    await show("readyToSubmitRecordSubmission")
    expect(screen.getByText("Record an externally completed submission")).toBeInTheDocument()
    cleanup()
    await show("newCase")
    expect(screen.queryByText("Record an externally completed submission")).toBeNull()
  })

  it("does not offer the submission form while an attempt is unresolved", async () => {
    await show("readyToSubmitRecordSubmission", {
      submissions: [{ id: "s1", actor: "ADMIN", track: "GUIDED", submittedAt: "2026-05-20T09:00:00.000Z", reference: "G-1", channel: "appeal form", evidence: "screenshot", result: null, resultNote: null }],
    })
    expect(screen.queryByText("Record an externally completed submission")).toBeNull()
    expect(screen.getByText(/An attempt is recorded with no decision against it/)).toBeInTheDocument()
  })

  it("keeps the customer preview behind a disclosure and still calls it a preview", async () => {
    await show("newCase")
    const preview = screen.getByText("Customer-visible preview").closest("details")!
    expect(preview).not.toHaveAttribute("open")
    expect(within(preview).getByText(/^This is a preview\./)).toBeInTheDocument()
  })

  it("keeps the cockpit as the case page outside the develop DEV preview", async () => {
    await show("newCase")
    expect(screen.queryByRole("link", { name: "Case workflow" })).not.toBeInTheDocument()
    expect(screen.queryByText(/Development preview/)).not.toBeInTheDocument()
    expect(screen.queryByText(/does not replace the case cockpit/)).not.toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Case journey" }).closest("section")!.querySelectorAll("li")).toHaveLength(9)
    expect(redirectTo).not.toHaveBeenCalled()
  })

  it("keeps the history newest first with its pagination unchanged", async () => {
    const events = Array.from({ length: 51 }, (_, index) => ({
      id: `event-${index}`, event: "CASE_NOTE", note: `note ${index}`, visibility: "INTERNAL",
      createdAt: "2026-05-20T09:00:00.000Z", details: {},
    }))
    await show("newCase", { events })
    expect(screen.getByRole("heading", { name: "Case history" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Older history" })).toHaveAttribute("href", `/cases/${CASE_ID}?before=event-49`)
  })
})

describe("Progress case and CaseFlow", () => {
  it("collapses the stage machine and quotes CaseFlow when the primary action is not a progression", async () => {
    await show("newCase")
    const section = document.getElementById("case-progress")!
    expect(within(section).getByText(/CaseFlow is not asking for a stage move: Review the new case/)).toBeInTheDocument()
    expect(section.querySelector("details")).not.toHaveAttribute("open")
    expect(within(section).getByText(/The stage machine remains. The database still refuses a move whose prerequisites are unmet./)).toBeInTheDocument()
    expect(within(section).getByText("Move to another stage")).toBeInTheDocument()
  })

  it("surfaces CaseFlow blockers on the collapsed stage machine", async () => {
    await show("guidedWaitingForPayment")
    const section = document.getElementById("case-progress")!
    expect(within(section).getByText(/CaseFlow is not asking for a stage move: Waiting for the upfront payment/)).toBeInTheDocument()
    expect(within(section).getByText(/The upfront payment has not been collected/)).toBeInTheDocument()
    expect(section.querySelector("details")).not.toHaveAttribute("open")
  })

  it("opens the stage machine when CaseFlow's primary action is a progression there", async () => {
    await showFacts(facts({
      technicalStage: "EVIDENCE_COLLECTION",
      evidence: {
        requests: [{ id: "request-1", status: "FULFILLED", dueAt: null, createdAt: "2026-05-01T12:00:00.000Z" }],
        versions: [{
          documentId: "document-1",
          versionId: "version-1",
          evidenceRequestId: "request-1",
          uploadStatus: "UPLOADED",
          scanStatus: "NO_THREATS_FOUND",
          validationStatus: "VALID",
          reviewStatus: "ACCEPTED",
        }],
      },
      communications: [{
        id: "communication-1",
        templateKey: "EVIDENCE_REQUEST",
        lifecycle: "QUEUED",
        deliveryStatus: "DELIVERED",
        legacyStatus: null,
        draftedAt: "2026-05-01T12:00:00.000Z",
      }],
    }))
    const section = document.getElementById("case-progress")!
    expect(within(section).getByText(/Moving the stage records where the case has got to/)).toBeInTheDocument()
    expect(section.querySelector("details")).toHaveAttribute("open")
    expect(within(section).queryByText(/CaseFlow is not asking for a stage move/)).toBeNull()
    expect(within(section).getByText("Move to another stage")).toBeInTheDocument()
  })
})

const devPreview = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: "develop",
  SUPABASE_URL: "https://zxrpyhqjlkkyjphctiam.supabase.co",
}

function useEnv(env: Record<string, string>) {
  vi.stubEnv("VERCEL_ENV", env.VERCEL_ENV)
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", env.VERCEL_GIT_COMMIT_REF)
  vi.stubEnv("SUPABASE_URL", env.SUPABASE_URL)
}

describe("DEV case navigation", () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
    redirectTo.mockReset()
    requireStaff.mockReset()
    loadIntakeMailRetryOffer.mockReset()
    loadIntakeMailRetryOffer.mockResolvedValue(null)
  })

  it("opens the workflow for a signed-in operator and does not read the case first", async () => {
    useEnv(devPreview)
    requireStaff.mockResolvedValue({ id: "staff" })
    getCase.mockClear()
    const otherCase = "66666666-6666-4666-8666-666666666666"
    await expect(CasePage({
      params: Promise.resolve({ id: otherCase }),
      searchParams: Promise.resolve({}),
    })).rejects.toThrow(`REDIRECT /cases/${otherCase}/journey`)
    expect(requireStaff).toHaveBeenCalledTimes(1)
    expect(getCase).not.toHaveBeenCalled()
    expect(loadCaseFlow).not.toHaveBeenCalled()
    expect(redirectTo).toHaveBeenCalledTimes(1)
    expect(redirectTo).toHaveBeenCalledWith(`/cases/${otherCase}/journey`)
  })

  it("sends a signed-out operator to sign in before the workflow hop", async () => {
    useEnv(devPreview)
    requireStaff.mockImplementation(() => {
      redirectTo("/login")
      throw new Error("REDIRECT /login")
    })
    getCase.mockClear()
    await expect(CasePage({
      params: Promise.resolve({ id: CASE_ID }),
      searchParams: Promise.resolve({}),
    })).rejects.toThrow("REDIRECT /login")
    expect(getCase).not.toHaveBeenCalled()
    expect(redirectTo.mock.calls.map(call => call[0])).toEqual(["/login"])
  })

  it("keeps the nine-phase details view and a route back to the workflow", async () => {
    useEnv(devPreview)
    arrange(cockpitScenarios.newCase)
    render(await CasePage({
      params: Promise.resolve({ id: CASE_ID }),
      searchParams: Promise.resolve({ view: "details" }),
    }))
    expect(redirectTo).not.toHaveBeenCalled()
    expect(requireStaff).not.toHaveBeenCalled()
    expect(getCase).toHaveBeenCalledWith(CASE_ID, undefined)
    expect(screen.getByRole("link", { name: "Case workflow" })).toHaveAttribute("href", `/cases/${CASE_ID}/journey`)
    expect(screen.queryByText(/Development preview/)).not.toBeInTheDocument()
    expect(screen.queryByText(/does not replace the case cockpit/)).not.toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Case journey" }).closest("section")!.querySelectorAll("li")).toHaveLength(9)
    expect(screen.getByText("Customer-visible preview")).toBeInTheDocument()
  })

  it("keeps history pagination on the details page", async () => {
    useEnv(devPreview)
    const events = Array.from({ length: 51 }, (_, index) => ({
      id: `event-${index}`, event: "CASE_NOTE", note: `note ${index}`, visibility: "INTERNAL",
      createdAt: "2026-05-20T09:00:00.000Z", details: {},
    }))
    arrange(cockpitScenarios.newCase, { events })
    render(await CasePage({
      params: Promise.resolve({ id: CASE_ID }),
      searchParams: Promise.resolve({ before: "event-49" }),
    }))
    expect(redirectTo).not.toHaveBeenCalled()
    expect(screen.getByRole("link", { name: "Older history" })).toHaveAttribute("href", `/cases/${CASE_ID}?view=details&before=event-49`)
    expect(screen.getByRole("link", { name: "Latest history" })).toHaveAttribute("href", `/cases/${CASE_ID}?view=details`)
  })

  it.each([
    ["Production", { ...devPreview, VERCEL_ENV: "production" }],
    ["an unrelated Preview", { ...devPreview, VERCEL_GIT_COMMIT_REF: "feature/other" }],
    ["the wrong Supabase project", { ...devPreview, SUPABASE_URL: "https://cxwwekdzkkjjbiyofrov.supabase.co" }],
  ])("does not redirect %s away from the cockpit", async (_label, env) => {
    useEnv(env)
    arrange(cockpitScenarios.newCase)
    render(await CasePage({
      params: Promise.resolve({ id: CASE_ID }),
      searchParams: Promise.resolve({}),
    }))
    expect(redirectTo).not.toHaveBeenCalled()
    expect(requireStaff).not.toHaveBeenCalled()
    expect(getCase).toHaveBeenCalledWith(CASE_ID, undefined)
    expect(screen.queryByRole("link", { name: "Case workflow" })).not.toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Case journey" }).closest("section")!.querySelectorAll("li")).toHaveLength(9)
  })

  it("shows the unsent intake email retry on the case communications section", async () => {
    useEnv(devPreview)
    loadIntakeMailRetryOffer.mockResolvedValue({
      destinations: [
        { role: "Customer acknowledgement", recipient: "alex@example.com", willSend: true },
        { role: "Internal notification", recipient: "owner@example.com", willSend: true },
      ],
    })
    arrange(cockpitScenarios.newCase, { reference: "PR-26-RZYCE4" })
    render(await CasePage({
      params: Promise.resolve({ id: CASE_ID }),
      searchParams: Promise.resolve({ view: "details" }),
    }))
    const section = screen.getByRole("heading", { name: "Retry unsent intake emails" }).closest("section")
    expect(section).toBeTruthy()
    expect(within(section as HTMLElement).getByText(/Customer acknowledgement: alex@example.com/)).toBeInTheDocument()
    expect(within(section as HTMLElement).getByText(/Internal notification: owner@example.com/)).toBeInTheDocument()
    expect(within(section as HTMLElement).getByRole("button", { name: "Send the unsent intake emails" })).toBeDisabled()
    expect(screen.queryByRole("button", { name: /Review the draft|Queue the reviewed message/ })).not.toBeInTheDocument()
  })

  it("rejects a repeated view parameter before reading the case", async () => {
    useEnv(devPreview)
    getCase.mockClear()
    await expect(CasePage({
      params: Promise.resolve({ id: CASE_ID }),
      searchParams: Promise.resolve({ view: ["details", "workflow"] }),
    })).rejects.toThrow("NEXT_NOT_FOUND")
    expect(getCase).not.toHaveBeenCalled()
    expect(redirectTo).not.toHaveBeenCalled()
  })
})

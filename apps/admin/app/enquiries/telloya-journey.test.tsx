// @vitest-environment jsdom
import React from "react"
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
import { persistedTelloyaJourney, telloyaJourneyProgress } from "@/lib/commercial/telloya-admin-journey"
import { TelloyaJourney, TelloyaStageBanner } from "./telloya-journey"

afterEach(() => cleanup())

describe("Telloya journey panel", () => {
  it("shows a missing plan as still to be confirmed", () => {
    render(<TelloyaJourney snapshot={{ source: "telloya" }} />)
    expect(screen.getByText((_, node) => node?.tagName === "P" && node.textContent === "Telloya enquiry · Plan to be confirmed")).toBeTruthy()
    const tracker = screen.getByRole("list", { name: "Telloya progress" })
    expect(["Enquiry", "Demo", "Quote", "Offer Sent", "Customer Response", "Agreement", "Payment", "Setup", "Active"].every(label => within(tracker).getByText(label))).toBe(true)
    expect(tracker.className).toContain("telloya-journey-stages")
    expect(tracker.querySelectorAll("li")).toHaveLength(9)
    expect(screen.getByText("Current")).toBeTruthy()
    expect(screen.getAllByText("Completed").length).toBe(1)
    expect(screen.getAllByText("Upcoming").length).toBe(7)
    expect(tracker.querySelector("a,button")).toBeNull()
    expect(tracker.querySelector('[aria-current="step"]')?.textContent).toContain("Demo")
    expect(tracker.querySelector('[aria-current="step"]')?.textContent).toContain("Current")
    expect(screen.getByText(/Mark the demonstration booked/)).toBeTruthy()
    expect(screen.getByText(/Mark demo booked and Complete demo stay closed until/)).toBeTruthy()
    expect(screen.getByText(/TELLOYA_ADMIN_JOURNEY_ENABLED/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "Mark demo booked" })).toHaveProperty("disabled", true)
    expect(screen.getByRole("button", { name: "Complete demo & confirm offer details" })).toHaveProperty("disabled", true)
    expect(screen.getByText(/does not book, place, or provision a Retell demonstration/)).toBeTruthy()
    expect(screen.getByText("Preview / test only, not available to customers")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Send offer" })).toHaveProperty("disabled", true)
    expect(screen.getByText(/No illustrative total is available/)).toBeTruthy()
    expect(screen.getByText(/Going live stays blocked/)).toBeTruthy()
  })

  it("shows a labelled catalogue illustration for Growth and two Guard locations", () => {
    render(<TelloyaJourney snapshot={{ source: "telloya", planTier: "growth", guardLocationCount: 2 }} />)
    expect(screen.getByText(/Growth base plan: £79\/month/)).toBeTruthy()
    expect(screen.getByText(/Managed Business Number: optional £9.99\/month if selected in the commercial offer/)).toBeTruthy()
    expect(screen.getByText(/Customer preference does not constitute acceptance or authorise a charge/)).toBeTruthy()
    expect(screen.getByText(/Illustrative monthly total £98.98/)).toBeTruthy()
    expect(screen.getByText(/Managed Business Number is not included in this total/)).toBeTruthy()
    expect(screen.getByText(/not an approved offer/)).toBeTruthy()
    expect(screen.queryByText(/£88.99/)).toBeNull()
  })

  it("shows the authenticated booking form when the demonstration record is ready", () => {
    render(<TelloyaJourney snapshot={{ source: "telloya" }} demo={{
      availability: "ready",
      enquiryId: "22222222-2222-4222-8222-222222222222",
      status: "NOT_BOOKED",
      version: 0,
      scheduledAt: null,
      completedAt: null,
      timezone: "Europe/London",
    }} />)
    expect(screen.getByText(/Status not booked/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "Mark demo booked" })).toHaveProperty("disabled", false)
    expect(screen.queryByRole("button", { name: "Mark demo completed" })).toBeNull()
  })

  it("moves the next step when the recorded demonstration is completed", () => {
    render(<TelloyaJourney snapshot={{ source: "telloya" }} demo={{
      availability: "ready",
      enquiryId: "22222222-2222-4222-8222-222222222222",
      status: "COMPLETED",
      version: 2,
      scheduledAt: "2026-11-12T10:00:00.000Z",
      completedAt: "2026-11-12T11:00:00.000Z",
      timezone: "Europe/London",
    }} offer={{
      availability: "ready",
      subscriptionId: "33333333-3333-4333-8333-333333333333",
      offerRef: "VC-26-ABCDEF",
      state: "OFFERED",
      version: 1,
      amendments: [],
      emailQueued: false,
      paymentStatus: "none",
    }} />)
    expect(screen.getByRole("list", { name: "Telloya progress" }).querySelector('[aria-current="step"]')?.textContent).toContain("Quote")
    expect(screen.getByText(/Approve & Send Offer/)).toBeTruthy()
    expect(screen.queryByText("Demo · current")).toBeNull()
    expect(screen.getByText("Booked for 12 November 2026 at 10:00 (Europe/London).")).toBeTruthy()
    expect(screen.getByText("Completed at 12 November 2026 at 11:00 (Europe/London).")).toBeTruthy()
    expect(screen.queryByText(/2026-11-12T10:00:00.000Z/)).toBeNull()
    expect(screen.queryByText(/2026-11-12T11:00:00.000Z/)).toBeNull()
  })

  it("defers the catalogue offer preview to the offer workspace after a completed demo", () => {
    render(<TelloyaJourney
      snapshot={{ source: "telloya", planTier: "growth", guardLocationCount: 2 }}
      offerFirst
      demo={{
        availability: "ready",
        enquiryId: "22222222-2222-4222-8222-222222222222",
        status: "COMPLETED",
        version: 2,
        scheduledAt: null,
        completedAt: "2026-11-12T11:00:00.000Z",
        timezone: "Europe/London",
      }}
      offer={{ availability: "no_offer" }}
    />)
    expect(screen.getByText(/Save or review the personalised quote/)).toBeTruthy()
    expect(screen.getByText(/personalised offer workspace below/)).toBeTruthy()
    expect(screen.getByText("Completed demonstration")).toBeTruthy()
    expect(screen.getByText("Setup history")).toBeTruthy()
    expect(screen.queryByText(/Illustrative monthly total/)).toBeNull()
    expect(screen.queryByRole("button", { name: "Send offer" })).toBeNull()
  })

  it("formats a booked demonstration in the recorded timezone", () => {
    render(<TelloyaJourney snapshot={{ source: "telloya" }} demo={{
      availability: "ready",
      enquiryId: "22222222-2222-4222-8222-222222222222",
      status: "BOOKED",
      version: 1,
      scheduledAt: "2026-07-01T12:00:00.000Z",
      completedAt: null,
      timezone: "Europe/London",
    }} demoHandoff={{
      businessName: "Owner Yard",
      locationHint: "London workshop",
      country: "United Kingdom",
      representativeName: "Alex Owner",
      contactVerified: false,
      emailVerified: false,
    }} />)
    expect(screen.getByText("Booked for 1 July 2026 at 13:00 (Europe/London).")).toBeTruthy()
    expect(screen.queryByText(/2026-07-01T12:00:00.000Z/)).toBeNull()
    expect(screen.queryByText(/Completed at 1 July/)).toBeNull()
    expect(screen.getByRole("button", { name: "Complete demo & confirm offer details" })).toBeTruthy()
    expect(screen.getByLabelText("Completed at (UTC)")).toBeTruthy()
    expect(screen.getByDisplayValue("London workshop")).toBeTruthy()
    expect(screen.getByDisplayValue("Alex Owner")).toBeTruthy()
    expect(screen.getByText(/Customer email\/phone is not verified yet/)).toBeTruthy()
    expect(screen.getByText(/Relaunch Guard stays unticked/)).toBeTruthy()
  })

  it("awaits customer payment after an accepted eligible offer", () => {
    render(<TelloyaJourney snapshot={{ source: "telloya" }} demo={{
      availability: "ready",
      enquiryId: "22222222-2222-4222-8222-222222222222",
      status: "COMPLETED",
      version: 2,
      scheduledAt: null,
      completedAt: "2026-11-12T11:00:00.000Z",
      timezone: "Europe/London",
    }} offer={{
      availability: "ready",
      subscriptionId: "33333333-3333-4333-8333-333333333333",
      offerRef: "VC-26-ABCDEF",
      state: "ACCEPTED",
      version: 3,
      amendments: [],
      emailQueued: true,
      agreementAccepted: true,
      paymentStatus: "none",
      paymentEligible: true,
    }} />)
    expect(screen.getByRole("list", { name: "Telloya progress" }).querySelector('[aria-current="step"]')?.textContent).toContain("Payment")
    expect(screen.getByText("Awaiting customer payment — the customer can now complete secure payment.")).toBeTruthy()
    expect(screen.queryByText(/Recurring payment stays closed/)).toBeNull()
  })

  it("shows payment-blocked guidance only when eligibility is outstanding", () => {
    render(<TelloyaJourney snapshot={{ source: "telloya" }} demo={{
      availability: "ready",
      enquiryId: "22222222-2222-4222-8222-222222222222",
      status: "COMPLETED",
      version: 2,
      scheduledAt: null,
      completedAt: "2026-11-12T11:00:00.000Z",
      timezone: "Europe/London",
    }} offer={{
      availability: "ready",
      subscriptionId: "33333333-3333-4333-8333-333333333333",
      offerRef: "VC-26-ABCDEF",
      state: "ACCEPTED",
      version: 3,
      amendments: [],
      emailQueued: true,
      agreementAccepted: true,
      paymentStatus: "none",
      paymentEligible: false,
    }} />)
    expect(screen.getByText("Recurring payment stays closed until the accepted terms and tax treatment are approved.")).toBeTruthy()
    expect(screen.queryByText(/Awaiting customer payment/)).toBeNull()
  })

  it("follows a paid subscription into setup", () => {
    render(<TelloyaJourney snapshot={{ source: "telloya" }} demo={{
      availability: "ready",
      enquiryId: "22222222-2222-4222-8222-222222222222",
      status: "COMPLETED",
      version: 2,
      scheduledAt: null,
      completedAt: "2026-11-12T11:00:00.000Z",
      timezone: "Europe/London",
    }} offer={{
      availability: "ready",
      subscriptionId: "33333333-3333-4333-8333-333333333333",
      offerRef: "VC-26-ABCDEF",
      state: "ACTIVE",
      version: 4,
      amendments: [],
      emailQueued: true,
      agreementAccepted: true,
      paymentStatus: "paid",
      provisionState: "FORWARDING_REQUIRED",
    }} />)
    expect(screen.getByRole("list", { name: "Telloya progress" }).querySelector('[aria-current="step"]')?.textContent).toContain("Setup")
    expect(screen.getByText(/Record forwarding instructions/)).toBeTruthy()
    expect(screen.getAllByText(/Going live stays blocked/).length).toBeGreaterThan(0)
  })

  it("does not add Managed Business Number to the illustrative total when the customer expressed interest", () => {
    render(<TelloyaJourney snapshot={{ source: "telloya", planTier: "growth", connectionPreference: "managed" }} />)
    expect(screen.getByText(/Growth base plan: £79\/month/)).toBeTruthy()
    expect(screen.getByText(/Illustrative monthly total £79.00/)).toBeTruthy()
    expect(screen.getByText(/Managed Business Number is not included in this total/)).toBeTruthy()
    expect(screen.queryByText(/£88.99/)).toBeNull()
  })

  it("shows the same current stage on the banner and progress tracker after payment", () => {
    const demo = {
      availability: "ready" as const,
      enquiryId: "22222222-2222-4222-8222-222222222222",
      status: "COMPLETED" as const,
      version: 2,
      scheduledAt: null,
      completedAt: "2026-11-12T11:00:00.000Z",
      timezone: "Europe/London",
    }
    const offer = {
      availability: "ready" as const,
      subscriptionId: "33333333-3333-4333-8333-333333333333",
      offerRef: "VC-26-ABCDEF",
      state: "ACTIVE",
      version: 4,
      amendments: [],
      emailQueued: true,
      agreementAccepted: true,
      paymentStatus: "paid" as const,
      provisionState: "FORWARDING_REQUIRED",
    }
    const progress = telloyaJourneyProgress(persistedTelloyaJourney({ source: "telloya" }, demo, offer))
    expect(progress?.current).toBe("setup")
    render(<>
      <TelloyaStageBanner progress={progress!} />
      <TelloyaJourney snapshot={{ source: "telloya" }} demo={demo} offer={offer} />
    </>)
    expect(screen.getByRole("heading", { level: 2, name: "Setup" })).toBeTruthy()
    expect(screen.getByRole("list", { name: "Telloya progress" }).querySelector('[aria-current="step"]')?.textContent).toContain("Setup")
    expect(screen.queryByRole("heading", { level: 2, name: "Agreement" })).toBeNull()
  })

  it("stays off a legacy enquiry", () => {
    const { container } = render(<TelloyaJourney snapshot={{ source: "homepage", planTier: "basic" }} />)
    expect(container.textContent).toBe("")
  })
})

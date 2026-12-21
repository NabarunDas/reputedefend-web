// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import type { OnboardingRequestView } from "@/lib/portal/onboarding/types"
import { OnboardingUnavailable, OnboardingView } from "./onboarding-view"

beforeEach(() => {
  vi.stubEnv("CUSTOMER_COMMERCIAL_OFFER_READ_ENABLED", "true")
})
afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
})

function request(overrides: Partial<OnboardingRequestView> = {}): OnboardingRequestView {
  return {
    product: "Telloya",
    stage: "under_review",
    statusLabel: "Request in progress",
    waitingFor: "us",
    customerActionRequired: false,
    businessName: "Harbour Bakery",
    locations: ["High Street", "Dock"],
    completed: ["Request received", "Under review"],
    nextStep: "We are reviewing this request.",
    receivedAt: "2026-11-01T09:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    offerRef: null,
    offerState: null,
    ...overrides,
  }
}

describe("Telloya journey page", () => {
  it("shows the recorded stage, an authorised business, and the way back", () => {
    render(<OnboardingView requests={[request()]} />)
    expect(screen.getByRole("heading", { level: 1, name: "Your Telloya journey" })).toBeTruthy()
    expect(screen.getByText("Follow your progress from your offer to service setup.")).toBeTruthy()
    expect(screen.getByText("We are reviewing this request.")).toBeTruthy()
    expect(screen.queryByText(/Waiting for us/)).toBeNull()
    expect(screen.getByText("Harbour Bakery")).toBeTruthy()
    expect(screen.getByText("High Street")).toBeTruthy()
    expect(screen.getByText("Dock")).toBeTruthy()
    const current = document.querySelector("[aria-current='step']")
    expect(current?.textContent).toContain("Under review")
    const received = document.querySelector(".onboarding-step.is-complete")
    expect(received?.textContent).toContain("Request received")
    expect(screen.queryByRole("heading", { name: "Completed" })).toBeNull()
    expect(screen.getByRole("link", { name: "Back to My Products" }).getAttribute("href")).toBe("/portal/products")
    expect(screen.getByRole("link", { name: "contact@profilerelaunch.com" })).toBeTruthy()
    expect(document.body.innerHTML).not.toMatch(/Accept offer|Pay now|Subscribe|stripe|Open dashboard/)
  })

  it("marks offer acceptance complete and payment current after accept", () => {
    render(<OnboardingView requests={[request({
      stage: "awaiting_customer",
      statusLabel: "Offer accepted",
      waitingFor: "us",
      customerActionRequired: false,
      nextStep: "Your acceptance is recorded. We will confirm the next step.",
      completed: [
        "Request received",
        "Under review",
        "Email checked",
        "Business authority checked",
        "Offer recorded",
        "Offer accepted",
      ],
      offerRef: "VC-26-W6WUPJ",
      offerState: "accepted",
    })]} />)
    expect(screen.getByRole("heading", { level: 2, name: "Offer accepted" })).toBeTruthy()
    expect(screen.getByText(/preparing your secure payment link/)).toBeTruthy()
    expect(screen.queryByText(/Awaiting your response/)).toBeNull()
    expect(screen.queryByText(/Action needed from you/)).toBeNull()
    expect(screen.queryByText(/Waiting for us/)).toBeNull()
    const current = document.querySelector("[aria-current='step']")
    expect(current?.textContent).toContain("Payment")
    const accepted = [...document.querySelectorAll(".onboarding-step.is-complete")]
      .find(step => step.textContent?.includes("Offer accepted"))
    expect(accepted).toBeTruthy()
    expect(screen.getByRole("link", { name: "View accepted offer" }).getAttribute("href"))
      .toBe("/portal/onboarding/offer/VC-26-W6WUPJ?product=telloya")
    expect(document.body.innerHTML).not.toMatch(/Continue to secure payment|Pay now|checkout/)
  })

  it("calls an unpaid setup stage pending when no setup has been recorded", () => {
    render(<OnboardingView requests={[request({
      stage: "service_setup",
      statusLabel: "Service setup",
      nextStep: "Payment is recorded. Service setup has not started.",
      completed: ["Request received", "Offer recorded", "Offer accepted", "Payment recorded"],
      offerState: "accepted",
      offerRef: "VC-26-W6WUPJ",
    })]} />)
    expect(screen.getByRole("heading", { level: 2, name: "Setup pending" })).toBeTruthy()
    expect(screen.getByText("Payment is recorded. Service setup has not started.")).toBeTruthy()
    expect(document.querySelector("[aria-current='step']")?.textContent).toContain("Setup pending")
    expect(document.body.textContent).not.toContain("Setup in progress")
  })

  it("hides business details while authority is pending and distinguishes action needed", () => {
    render(<OnboardingView requests={[
      request({
        stage: "verification",
        statusLabel: "Awaiting verification",
        businessName: null,
        locations: null,
        customerActionRequired: false,
        nextStep: "We are checking that you can act for this business.",
        completed: ["Request received"],
      }),
      request({
        product: "Complete",
        stage: "awaiting_customer",
        statusLabel: "Awaiting your payment",
        waitingFor: "you",
        customerActionRequired: true,
        businessName: "North Yard",
        locations: ["Yard"],
        nextStep: "A payment step has been recorded. There is no payment button on this page.",
        receivedAt: "2026-11-02T09:00:00.000Z",
        completed: ["Request received", "Offer recorded"],
        offerRef: "VC-26-AB2347",
        offerState: "eligible",
      }),
    ]} />)
    expect(screen.getByText("Telloya")).toBeTruthy()
    expect(screen.getByText("Complete")).toBeTruthy()
    expect(screen.queryByText("Harbour Bakery")).toBeNull()
    expect(screen.getByText("North Yard")).toBeTruthy()
    expect(screen.getByText(/Your offer is ready to review/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Review your offer" })).toBeTruthy()
    const telloya = screen.getByText("Telloya").closest("article")
    const review = [...(telloya?.querySelectorAll(".onboarding-step") ?? [])].find(step => step.textContent?.includes("Under review"))
    expect(review?.className).toContain("is-upcoming")
    expect(review?.getAttribute("aria-current")).toBeNull()
    expect(document.body.innerHTML).not.toMatch(/Pay now|checkout/)
  })

  it("names an eligible issued offer for customer review", () => {
    render(<OnboardingView requests={[request({
      stage: "awaiting_customer",
      statusLabel: "Your offer is ready",
      waitingFor: "you",
      customerActionRequired: true,
      nextStep: "Review the offer. Accepting it is a separate step. It does not take a payment or start the service.",
      completed: ["Request received", "Under review", "Offer recorded"],
      offerRef: "VC-26-T49EBU",
      offerState: "eligible",
    })]} />)
    expect(screen.getByRole("heading", { level: 2, name: "Your offer is ready" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Review your offer" })).toHaveAttribute(
      "href",
      "/portal/onboarding/offer/VC-26-T49EBU?product=telloya",
    )
    expect(screen.queryByText(/There is nothing to accept or pay/)).toBeNull()
    expect(screen.queryByText("Offer prepared")).toBeNull()
    expect(screen.queryByRole("link", { name: "Account" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Switch product" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull()
  })

  it("names a prepared offer and a recorded payment without a payment action", () => {
    render(<OnboardingView requests={[
      request({
        stage: "offer_preparation",
        statusLabel: "Offer prepared",
        nextStep: "An offer has been prepared. There is nothing to accept or pay on this page.",
        completed: ["Request received", "Under review", "Offer recorded"],
      }),
      request({
        product: "Complete",
        stage: "awaiting_customer",
        statusLabel: "Payment recorded",
        waitingFor: "us",
        customerActionRequired: false,
        businessName: "North Yard",
        nextStep: "A payment has been recorded. We are checking it.",
        completed: ["Request received", "Offer recorded", "Payment recorded"],
        receivedAt: "2026-11-02T09:00:00.000Z",
      }),
    ]} />)
    expect(screen.getByRole("heading", { name: "Offer prepared" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Payment recorded" })).toBeTruthy()
    expect(screen.getByText(/An offer has been prepared/)).toBeTruthy()
    expect(screen.getByText(/checking your payment/i)).toBeTruthy()
    expect(document.body.innerHTML).not.toMatch(/Awaiting your payment|Offer being prepared|Pay now|Accept offer/)
  })

  it("does not call a missing read an empty request", () => {
    render(<OnboardingUnavailable />)
    expect(screen.getByText(/does not say whether a request is in progress/)).toBeTruthy()
    expect(screen.queryByText(/no Telloya or Complete setup request/)).toBeNull()
  })

  it("shows an empty account without a checkout", () => {
    render(<OnboardingView requests={[]} />)
    expect(screen.getByText("There is no Telloya or Complete setup request on this account.")).toBeTruthy()
    expect(document.body.innerHTML).not.toMatch(/Not subscribed|Subscribe|Pay now/)
  })
})

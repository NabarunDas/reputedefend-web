/** @vitest-environment jsdom */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import type { ReceptionistReviewLocation } from "@/lib/portal/onboarding/receptionist-review"
import { receptionistReviewState } from "@/lib/portal/onboarding/receptionist-review"
import {
  receptionistInternalTestPill,
  receptionistReviewLead,
} from "@/lib/portal/onboarding/receptionist-review-copy"
import { ReceptionistReviewForm } from "./receptionist-review"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))

afterEach(cleanup)

function location(overrides: Partial<ReceptionistReviewLocation> = {}): ReceptionistReviewLocation {
  return {
    locationId: "a033a000-0000-4000-8000-000000000024",
    locationName: "Willowbrook Plumbing",
    configurationVersion: 1,
    internalQa: "needed",
    demonstrationStatus: "not_arranged",
    arrangedFor: null,
    acceptanceStatus: "awaiting",
    acceptanceComment: null,
    provisionState: null,
    snapshotAttestationId: null,
    approvalCycleSeq: null,
    receptionistName: null,
    snapshot: null,
    ...overrides,
  }
}

describe("receptionist review readiness", () => {
  it("treats empty and untested locations as not ready for customer approval", () => {
    expect(receptionistReviewState([])).toBe("none")
    expect(receptionistReviewState([location()])).toBe("none")
    expect(receptionistReviewState([location({
      demonstrationStatus: "approval_requested",
      internalQa: "needed",
    })])).toBe("none")
    expect(receptionistReviewState([location({
      demonstrationStatus: "approval_requested",
      internalQa: "passed",
    })])).toBe("approval_requested")
    expect(receptionistReviewState([
      location({ acceptanceStatus: "accepted", internalQa: "passed" }),
      location({
        locationId: "a033a000-0000-4000-8000-000000000025",
        locationName: "Showroom",
        internalQa: "needed",
        acceptanceStatus: "awaiting",
      }),
    ])).toBe("preparing")
    expect(receptionistInternalTestPill([
      location({ acceptanceStatus: "accepted", internalQa: "passed" }),
      location({ locationId: "a033a000-0000-4000-8000-000000000025", internalQa: "needed" }),
    ])).toBe("waiting")
  })

  it("does not tell Managed Business Number customers to configure call forwarding", () => {
    expect(receptionistReviewLead("Willowbrook Plumbing", [location({
      internalQa: "passed",
      demonstrationStatus: "approval_requested",
      acceptanceStatus: "accepted",
    })], "managed_business_number")).toContain("Telloya handles number configuration")
    expect(receptionistReviewLead("Willowbrook Plumbing", [location({
      internalQa: "passed",
      demonstrationStatus: "approval_requested",
      acceptanceStatus: "accepted",
    })], "managed_business_number")).not.toContain("Configure call forwarding")
    expect(receptionistReviewLead("Willowbrook Plumbing", [location({
      internalQa: "passed",
      demonstrationStatus: "approval_requested",
      acceptanceStatus: "accepted",
    })], "existing_forwarding")).toContain("Configure call forwarding with your telephone provider")
    expect(receptionistReviewLead("Willowbrook Plumbing", [location({
      internalQa: "passed",
      demonstrationStatus: "approval_requested",
      acceptanceStatus: "accepted",
    })], "unknown")).not.toContain("Configure call forwarding")
    expect(receptionistReviewLead("Willowbrook Plumbing", [location({
      internalQa: "passed",
      demonstrationStatus: "approval_requested",
      acceptanceStatus: "accepted",
    })], "unknown")).not.toContain("Managed Business Number")
  })

  it("does not claim internal testing passed for mixed QA locations", () => {
    const mixed = [
      location({
        internalQa: "passed",
        demonstrationStatus: "approval_requested",
        acceptanceStatus: "accepted",
        receptionistName: "Maya",
      }),
      location({
        locationId: "a033a000-0000-4000-8000-000000000025",
        locationName: "Showroom",
        internalQa: "needed",
        demonstrationStatus: "not_arranged",
        acceptanceStatus: "awaiting",
      }),
    ]
    expect(receptionistReviewLead("Willowbrook Plumbing", mixed, "managed_business_number")).toContain("Some locations have passed internal testing")
    expect(receptionistInternalTestPill(mixed)).toBe("waiting")
    render(
      <ReceptionistReviewForm
        reference="VC-26-F6HQ9S"
        businessName="Willowbrook Plumbing"
        locations={mixed}
        connectionMethod="managed_business_number"
      />,
    )
    expect(screen.getByText(/Telloya handles number configuration/)).toBeTruthy()
    expect(screen.queryByText(/Configure call forwarding/)).toBeNull()
    expect(screen.queryByText(/Internal test passed/)).toBeNull()
  })

  it("shows a waiting state without approval when internal testing has not passed", () => {
    render(
      <ReceptionistReviewForm
        reference="VC-26-F6HQ9S"
        businessName="Willowbrook Plumbing"
        locations={[]}
      />,
    )
    expect(screen.getByRole("heading", { name: "We're preparing your receptionist" })).toBeTruthy()
    expect(screen.getByText(/You'll be able to review it once these checks are complete/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Approve receptionist" })).toBeNull()
    expect(screen.queryByText(/Internal test passed/)).toBeNull()
  })

  it("does not offer approval for a location that has not passed internal testing", () => {
    render(
      <ReceptionistReviewForm
        reference="VC-26-F6HQ9S"
        businessName="Willowbrook Plumbing"
        locations={[location({
          demonstrationStatus: "approval_requested",
          internalQa: "needed",
          snapshot: {
            greeting: "Good morning.",
            voice: "Female",
            recordedVoice: null,
            personality: "Calm",
            language: "English",
            accent: "British",
            hours: "Weekdays 9 to 5.",
            hoursNote: null,
            outOfHours: "Take a message.",
            callerFields: ["Caller name"],
            services: ["Plumbing"],
            faqs: [],
            handling: "Take a message.",
            callback: "Offer a callback.",
            urgent: "Mark urgent leaks.",
            notifications: "Email the business.",
            missing: [],
            complete: true,
          },
        })]}
      />,
    )
    expect(screen.getAllByText(/still being prepared/i).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: "Approve receptionist" })).toBeNull()
  })

  it("does not offer approval after a number release until confirmation is open again", () => {
    render(
      <ReceptionistReviewForm
        reference="VC-26-F6HQ9S"
        businessName="Willowbrook Plumbing"
        locations={[location({
          internalQa: "passed",
          demonstrationStatus: "approval_requested",
          provisionState: "NUMBER_REQUIRED",
          snapshotAttestationId: "a033a000-0000-4000-8000-0000000000aa",
          receptionistName: "Maya",
          snapshot: {
            greeting: "Good morning, Willowbrook Plumbing.",
            voice: "Female",
            recordedVoice: null,
            personality: "Calm",
            language: "English",
            accent: "British",
            hours: "Weekdays 9 to 5.",
            hoursNote: null,
            outOfHours: "Take a message.",
            callerFields: ["Caller name"],
            services: ["Plumbing"],
            faqs: [],
            handling: "Take a message.",
            callback: "Offer a callback.",
            urgent: "Mark urgent leaks.",
            notifications: "Email the business.",
            missing: [],
            complete: true,
          },
        })]}
      />,
    )
    expect(screen.queryByRole("button", { name: "Approve receptionist" })).toBeNull()
    expect(screen.getAllByText(/still being prepared/i).length).toBeGreaterThan(0)
  })

  it("does not offer approval without the current snapshot and approval-cycle identifiers", () => {
    render(
      <ReceptionistReviewForm
        reference="VC-26-F6HQ9S"
        businessName="Willowbrook Plumbing"
        locations={[location({
          internalQa: "passed",
          demonstrationStatus: "approval_requested",
          provisionState: "AWAITING_CONFIRMATION",
          snapshotAttestationId: "a033a000-0000-4000-8000-0000000000aa",
          approvalCycleSeq: null,
          receptionistName: "Maya",
          snapshot: {
            greeting: "Good morning, Willowbrook Plumbing.",
            voice: "Female",
            recordedVoice: null,
            personality: "Calm",
            language: "English",
            accent: "British",
            hours: "Weekdays 9 to 5.",
            hoursNote: null,
            outOfHours: "Take a message.",
            callerFields: ["Caller name"],
            services: ["Plumbing"],
            faqs: [],
            handling: "Take a message.",
            callback: "Offer a callback.",
            urgent: "Mark urgent leaks.",
            notifications: "Email the business.",
            missing: [],
            complete: true,
          },
        })]}
      />,
    )
    expect(screen.queryByRole("button", { name: "Approve receptionist" })).toBeNull()
  })

  it("offers approval only when internal testing passed and the receptionist is ready for review", () => {
    render(
      <ReceptionistReviewForm
        reference="VC-26-F6HQ9S"
        businessName="Willowbrook Plumbing"
        locations={[location({
          internalQa: "passed",
          demonstrationStatus: "approval_requested",
          provisionState: "AWAITING_CONFIRMATION",
          snapshotAttestationId: "a033a000-0000-4000-8000-0000000000aa",
          approvalCycleSeq: 3,
          receptionistName: "Maya",
          snapshot: {
            greeting: "Good morning, Willowbrook Plumbing.",
            voice: "Female",
            recordedVoice: null,
            personality: "Calm",
            language: "English",
            accent: "British",
            hours: "Weekdays 9 to 5.",
            hoursNote: null,
            outOfHours: "Take a message.",
            callerFields: ["Caller name"],
            services: ["Plumbing"],
            faqs: [],
            handling: "Take a message.",
            callback: "Offer a callback.",
            urgent: "Mark urgent leaks.",
            notifications: "Email the business.",
            missing: [],
            complete: true,
          },
        })]}
      />,
    )
    expect(screen.getByRole("button", { name: "Approve receptionist" })).toBeTruthy()
  })

  it("keeps own receptionist review and uses the same unavailable notice for other or unknown destinations", () => {
    const page = readFileSync(join(process.cwd(), "app/portal/onboarding/setup/[reference]/receptionist/page.tsx"), "utf8")
    const connection = readFileSync(join(process.cwd(), "app/portal/onboarding/setup/[reference]/connection/page.tsx"), "utf8")
    expect(page).toContain("AccountUnavailableNotice")
    expect(page).toContain('if (loaded.status === "unauthenticated") redirect("/login")')
    expect(page).toContain('if (loaded.status !== "ready") return <AccountUnavailableNotice />')
    expect(page).not.toContain('if (loaded.status !== "ready") redirect("/portal/onboarding/setup")')
    expect(connection).toContain("AccountUnavailableNotice")
    expect(connection).toContain('if (loaded.status === "unauthenticated") redirect("/login")')
    expect(connection).toContain('if (loaded.status !== "ready") return <AccountUnavailableNotice />')
    expect(connection).not.toContain('if (loaded.status !== "ready") redirect("/portal/onboarding/setup")')
  })
})

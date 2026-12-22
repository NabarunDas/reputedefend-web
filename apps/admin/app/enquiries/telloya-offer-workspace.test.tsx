// @vitest-environment jsdom
import React from "react"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const refresh = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }))

import { TelloyaOfferWorkspace } from "./telloya-offer-workspace"
import type { TelloyaSalesWorkspace } from "@/lib/commercial/telloya-sales-context"
import type { OnboardingView } from "@/lib/commercial/onboarding"
import { emptyTelloyaOfferDraft, type TelloyaOfferDraftPanel } from "@/lib/commercial/telloya-offer-draft"
import type { QuoteReadiness } from "@/lib/case-journey/quote-readiness"

function selectGuardLocation(name: string, include: boolean) {
  const group = screen.getByRole("radiogroup", { name: `Include ${name} in Relaunch Guard` })
  fireEvent.click(within(group).getByRole("radio", { name: include ? "Yes" : "No" }))
}

const enquiryId = "21affacc-2e97-4b9a-992d-9f0644ab7115"
const voiceId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
const guardOnlyId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"
const growthPlanId = "ffffffff-ffff-4fff-8fff-ffffffffffff"

const verifiedPurchaser: QuoteReadiness = {
  status: "verified",
  countryCode: "GB",
  countryLabel: "United Kingdom",
  legalName: "Owner Yard Ltd",
  sellerVat: "NOT_VAT_REGISTERED",
  taxPath: "uk_not_charged",
}

const missingPurchaser: QuoteReadiness = {
  status: "missing",
  countryCode: null,
  countryLabel: null,
  legalName: null,
  sellerVat: "NOT_VAT_REGISTERED",
  taxPath: "unavailable",
}

const workspace = (overrides: Partial<TelloyaSalesWorkspace> = {}): TelloyaSalesWorkspace => ({
  available: true,
  primaryAction: "prepare_review",
  primaryLabel: "Review & approve offer",
  product: "TELLOYA",
  planInterest: "Growth",
  planTier: "growth",
  customerSummary: "Alex Owner · alex@example.com · +447700900123",
  businessSummary: "Owner Yard",
  voiceLocationSummary: "London workshop",
  guardInterestSummary: "Guard interest recorded for 2 locations. Not selected until Admin chooses Guard locations.",
  illustrativeMonthly: "£98.98 illustrative catalogue total",
  exceptions: [{ code: "confirm_operating_location", message: "Confirm the operating location. Enquiry location text is not a verified service address, and a sole existing location is not selected automatically." }],
  blockers: [
    { code: "approved_catalogue_missing", message: "Not sendable — approved Telloya plan catalogue is not configured." },
    { code: "service_agreement_missing", message: "Not sendable — approved service agreement and tax treatment are not configured." },
  ],
  sendable: false,
  authorityAttested: false,
  needsReconciliation: true,
  onboardingStep: "locations",
  ...overrides,
})

const onboarding: OnboardingView = {
  supported: true,
  productHint: "TELLOYA",
  step: "locations",
  termsConfigured: false,
  invitationReady: false,
  invitationSent: false,
  emailVerified: false,
  contactVerified: false,
  membership: "pending",
  outstanding: [],
  nextAction: null,
  request: {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    product: "TELLOYA",
    state: "MAILBOX_REQUIRED",
    version: 3,
    customerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    businessId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    declineReason: null,
    subscriptionId: null,
  },
  customer: { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", name: "Alex Owner", emailVerified: false, version: 1 },
  candidates: [],
  businesses: [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", name: "Owner Yard", membership: "pending", membershipVersion: 1 }],
  locations: [{ id: voiceId, name: "Other site", country: "United Kingdom", selected: false }],
  history: [],
  approvedPlans: [],
}

const draftPanel = (overrides: Partial<TelloyaOfferDraftPanel> = {}): TelloyaOfferDraftPanel => ({
  availability: "ready",
  ...emptyTelloyaOfferDraft("growth"),
  ...overrides,
})

const growthPlan = {
  id: growthPlanId,
  versionNumber: 1,
  tierCode: "GROWTH" as const,
  tierLabel: "Growth",
  amountMinor: 7900,
  currency: "GBP",
  cadence: "month",
  termsRef: "terms",
  includedMinutes: 300,
  baseAmountMinor: 7900,
  guardUnitMinor: 999,
  overageRateMinor: null,
  conditionsStatus: "APPROVED",
  telloyaQuantity: 1,
  guardQuantity: null,
  selectedLocations: 1,
  guardAddonUnitMinor: 999,
  offerable: true,
  unavailableReason: null,
  matchesApprovedSchedule: true,
}

beforeEach(() => {
  refresh.mockReset()
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ message: "Telloya offer workspace is ready for review. No offer email was sent." }),
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("Telloya offer workspace", () => {
  it("shows a plan dropdown calculator without a disabled Send offer control", async () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace()}
      offer={{ availability: "no_offer" }}
      onboarding={onboarding}
      draft={draftPanel()}
      purchaserReadiness={verifiedPurchaser}
      businessName="Owner Yard"
      country="United Kingdom"
    />)
    expect(screen.getByRole("heading", { name: "Personalised offer workspace" })).toBeTruthy()
    expect(screen.getByText("Alex Owner · alex@example.com · +447700900123")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Choose Telloya plan" })).toBeTruthy()
    expect((screen.getByLabelText("Plan") as HTMLSelectElement).value).toBe("growth")
    expect(screen.getByDisplayValue("79.00")).toBeTruthy()
    expect(screen.getByText("£79.00 / month")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Before this can be sent" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Save draft" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Send offer" })).toBeNull()
    expect(screen.queryByText(/This workspace reuses/)).toBeNull()
    expect(screen.getByText("Confirm operating location")).toBeTruthy()
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/enquiries/telloya-sales-context", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ enquiryId, operation: "bootstrap" }),
    })))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })

  it("lets Guard locations be selected independently and prices an entered Custom amount", async () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [], onboardingStep: "next" })}
      offer={{ availability: "no_offer" }}
      onboarding={{
        ...onboarding,
        step: "next",
        locations: [
          { id: voiceId, name: "London workshop", country: "United Kingdom", selected: true },
          { id: guardOnlyId, name: "Second depot", country: "United Kingdom", selected: false },
        ],
      }}
      draft={draftPanel()}
      purchaserReadiness={verifiedPurchaser}
    />)
    expect(screen.getByText(/Telloya operating location/)).toBeTruthy()
    expect(screen.getByText(/Guard-only \(no extra receptionist\)/)).toBeTruthy()
    selectGuardLocation("London workshop", true)
    selectGuardLocation("Second depot", true)
    expect(screen.getByText("£98.98 / month")).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Plan"), { target: { value: "custom" } })
    fireEvent.change(screen.getByLabelText("Monthly amount (£)"), { target: { value: "150.00" } })
    fireEvent.click(screen.getByText("Custom details"))
    fireEvent.change(screen.getByLabelText("Included minutes"), { target: { value: "800" } })
    expect(screen.getByText("£169.98 / month")).toBeTruthy()
  })

  it("disables Save draft when draft storage is unavailable or Custom amount is blank", () => {
    const { rerender } = render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{ ...onboarding, locations: [] }}
      draft={{ availability: "unavailable" }}
      purchaserReadiness={verifiedPurchaser}
    />)
    expect(screen.getByRole("button", { name: "Save draft" })).toHaveProperty("disabled", true)
    expect(screen.getByText(/Draft saving will be available after DEV setup/)).toBeTruthy()
    expect(screen.getByText("£79.00 / month")).toBeTruthy()

    rerender(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{ ...onboarding, locations: [] }}
      draft={draftPanel({ planTier: "custom", customAmountPence: null })}
      purchaserReadiness={verifiedPurchaser}
    />)
    fireEvent.change(screen.getByLabelText("Plan"), { target: { value: "custom" } })
    expect(screen.getByRole("button", { name: "Save draft" })).toHaveProperty("disabled", true)
  })

  it("does not POST again when the sales context is already reconciled", async () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [], onboardingStep: "next" })}
      offer={{ availability: "no_offer" }}
      onboarding={{ ...onboarding, step: "next", locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }] }}
      draft={draftPanel()}
      purchaserReadiness={verifiedPurchaser}
    />)
    expect(screen.getByText("Review & approve offer")).toBeTruthy()
    await waitFor(() => expect(fetch).not.toHaveBeenCalled())
  })

  it("saves the draft estimate through the draft API and shows overage as a proposal in GBP", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ message: "Draft offer estimate saved. This is not an official commercial offer and does not record customer consent.", version: 1 }),
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{ ...onboarding, locations: [] }}
      draft={draftPanel()}
      purchaserReadiness={verifiedPurchaser}
    />)
    fireEvent.change(screen.getByLabelText(/Proposed Guard quantity/), { target: { value: "2" } })
    expect(screen.getByText("£98.98 / month")).toBeTruthy()
    fireEvent.click(screen.getByRole("checkbox", { name: /Propose overage in the offer/ }))
    fireEvent.change(screen.getByLabelText(/Proposed spending cap/), { target: { value: "40" } })
    expect(screen.getByText(/subject to customer opt-in/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/enquiries/telloya-offer-draft", expect.objectContaining({
      method: "POST",
    })))
    const body = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body))
    expect(body).toMatchObject({
      enquiryId,
      expectedVersion: 0,
      planTier: "growth",
      customAmountPence: null,
      proposedGuardQuantity: 2,
      overageOptIn: true,
      overageCapPence: 4000,
    })
    await waitFor(() => expect(screen.getByText(/Draft offer estimate saved/)).toBeTruthy())
    expect(screen.getByRole("button", { name: "Update draft" })).toBeTruthy()
  })

  it("hides Approve & Send after unsaved plan changes and shows it again only for the saved draft", async () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({
        needsReconciliation: false,
        exceptions: [],
        blockers: [],
        sendable: true,
        primaryLabel: "Approve & Send Offer",
        onboardingStep: "next",
      })}
      offer={{ availability: "no_offer" }}
      draft={draftPanel({ version: 1, guardLocationIds: [guardOnlyId], proposedGuardQuantity: 1 })}
      purchaserReadiness={verifiedPurchaser}
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        membership: "verified",
        locations: [
          { id: voiceId, name: "London workshop", country: "United Kingdom", selected: true },
          { id: guardOnlyId, name: "Second depot", country: "United Kingdom", selected: false },
        ],
        approvedPlans: [
          growthPlan,
          { ...growthPlan, id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", tierCode: "BASIC", tierLabel: "Basic", amountMinor: 4900, includedMinutes: 120, baseAmountMinor: 4900 },
        ],
      }}
    />)
    expect(screen.getByRole("heading", { name: "Review & approve" })).toBeTruthy()
    expect(screen.getByText(/Growth, version 1/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "Approve & Send Offer" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Preview email" })).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Plan"), { target: { value: "basic" } })
    expect(screen.getByText(/Unsaved changes/)).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Review & approve" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Approve & Send Offer" })).toBeNull()
    await waitFor(() => expect(fetch).not.toHaveBeenCalled())
  })

  it("shows Custom approval messaging instead of Approve & Send for an unsaved or unapproved Custom draft", () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({
        needsReconciliation: false,
        exceptions: [],
        blockers: [],
        sendable: true,
        primaryLabel: "Approve & Send Offer",
        onboardingStep: "next",
      })}
      offer={{ availability: "no_offer" }}
      draft={draftPanel({
        planTier: "custom",
        customAmountPence: 15000,
        customIncludedMinutes: 800,
        version: 1,
      })}
      purchaserReadiness={verifiedPurchaser}
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        membership: "verified",
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }],
        approvedPlans: [growthPlan],
      }}
    />)
    expect(screen.getByText(/Custom draft saved — approval required to issue offer/)).toBeTruthy()
    expect(screen.getByText(/Quote saved — cannot send yet/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Approve & Send Offer" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Send offer" })).toBeNull()
  })

  it("does not expose Approve & Send until the draft has been saved", () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({
        needsReconciliation: false,
        exceptions: [],
        blockers: [],
        sendable: true,
        primaryLabel: "Approve & Send Offer",
        onboardingStep: "next",
      })}
      offer={{ availability: "no_offer" }}
      draft={draftPanel({ version: 0 })}
      purchaserReadiness={verifiedPurchaser}
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        membership: "verified",
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }],
        approvedPlans: [growthPlan],
      }}
    />)
    expect(screen.queryByRole("heading", { name: "Review & approve" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Approve & Send Offer" })).toBeNull()
    expect(screen.getByRole("button", { name: "Preview email" })).toBeTruthy()
  })

  it("marks catalogue and terms ready when approved plans exist but location and authority are still pending", () => {
    const unofferable = {
      ...growthPlan,
      offerable: false,
      unavailableReason: "locations" as const,
      selectedLocations: 0,
    }
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({
        needsReconciliation: false,
        sendable: false,
        blockers: [
          { code: "business_authority_unverified", message: "Business authority must be verified before a sendable offer can be prepared." },
          { code: "operating_location_unconfirmed", message: "An operating location must be confirmed before a sendable offer can be prepared." },
        ],
        exceptions: [{ code: "confirm_operating_location", message: "Confirm the operating location. Enquiry location text is not a verified service address, and a sole existing location is not selected automatically." }],
      })}
      offer={{ availability: "no_offer" }}
      draft={draftPanel({ version: 1, planTier: "growth", proposedGuardQuantity: 0, guardLocationIds: [] })}
      purchaserReadiness={verifiedPurchaser}
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        membership: "pending",
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: false }],
        approvedPlans: [
          unofferable,
          { ...unofferable, id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", tierCode: "BASIC", tierLabel: "Basic", amountMinor: 4900, baseAmountMinor: 4900, includedMinutes: 120 },
          { ...unofferable, id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1", tierCode: "PRO", tierLabel: "Pro", amountMinor: 12000, baseAmountMinor: 12000, includedMinutes: 500 },
        ],
      }}
    />)

    const checklist = screen.getByRole("heading", { name: "Before this can be sent" }).parentElement
    expect(checklist?.textContent).toMatch(/✓ Approved Telloya plan catalogue/)
    expect(checklist?.textContent).toMatch(/✓ Approved service agreement and tax treatment/)
    expect(checklist?.textContent).toMatch(/○ Verified business authority/)
    expect(checklist?.textContent).toMatch(/✓ Verified purchasing establishment/)
    expect(checklist?.textContent).toMatch(/○ Confirmed operating location/)
    expect(checklist?.textContent).toMatch(/○ Official offer prepared/)
    expect(checklist?.textContent).toMatch(/○ Application mail configuration/)
    expect(checklist?.textContent).toMatch(/○ Offer email controls approved/)
    expect(checklist?.textContent).toMatch(/○ DEV offer recipient authorised/)

    expect(screen.getByText("£79.00 / month")).toBeTruthy()
    expect(screen.getByText(/Enquiry Guard interest is not a chargeable selection/)).toBeTruthy()
    expect(screen.getAllByText(/Growth £79\.00/).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: "Approve & Send Offer" })).toBeNull()
    expect(screen.queryByText(/approved Telloya plan catalogue is not configured/)).toBeNull()
    expect(screen.queryByText(/approved service agreement and tax treatment are not configured/)).toBeNull()

    expect(screen.getByText(/Quote saved — cannot send yet/)).toBeTruthy()
    const blocked = screen.getByText(/Quote saved — cannot send yet/).closest(".notice")
    expect(blocked?.textContent).toMatch(/Verified business authority/)
    expect(blocked?.textContent).toMatch(/Confirmed operating location/)
    expect(blocked?.textContent).not.toMatch(/Approved Telloya plan catalogue/)
    expect(blocked?.textContent).not.toMatch(/approved Telloya plan catalogue is not configured/)
    expect(blocked?.textContent).not.toMatch(/Confirm the operating location\. Enquiry location/)
    expect(screen.queryByText(/An approved catalogue version matching the saved draft is required/)).toBeNull()
    expect(screen.getByText(/Confirm an operating location before Approve & Send\. The approved catalogue already matches this saved draft/)).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Next step: customer contact verification" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Mark ready for customer invitation" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Confirm authority from demo attestation" })).toBeNull()
  })

  it("blocks Approve & Send and shows PurchaserForm when purchasing establishment is missing", () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({
        needsReconciliation: false,
        exceptions: [],
        blockers: [],
        sendable: true,
        authorityAttested: true,
      })}
      offer={{ availability: "no_offer" }}
      draft={draftPanel({ version: 1, planTier: "growth", proposedGuardQuantity: 0, guardLocationIds: [] })}
      purchaserReadiness={missingPurchaser}
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        membership: "verified",
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }],
        approvedPlans: [growthPlan],
      }}
    />)
    expect(screen.getByRole("heading", { name: "Purchasing establishment" })).toBeTruthy()
    expect(screen.getByText(/Record and verify the purchasing establishment/)).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Record the purchasing establishment" })).toBeTruthy()
    expect(screen.getByText(/○ Verified purchasing establishment/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Approve & Send Offer" })).toBeNull()
    expect(screen.getByText(/Verify the purchasing establishment before Approve & Send/)).toBeTruthy()
  })

  it("does not show a separate invitation gate when demo attestation is recorded", () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({
        needsReconciliation: false,
        exceptions: [],
        blockers: [],
        sendable: true,
        authorityAttested: true,
      })}
      offer={{ availability: "no_offer" }}
      draft={draftPanel({ version: 1, planTier: "growth", proposedGuardQuantity: 0, guardLocationIds: [] })}
      purchaserReadiness={verifiedPurchaser}
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        invitationReady: false,
        contactVerified: false,
        emailVerified: false,
        membership: "pending",
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }],
        approvedPlans: [growthPlan],
      }}
    />)
    expect(screen.queryByRole("button", { name: "Send customer invitation" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Mark ready for customer invitation" })).toBeNull()
    expect(screen.getByText(/Approve & Send includes Customer Portal access/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "Approve & Send Offer" })).toBeTruthy()
  })

  it("allows Approve & Send with attested pending membership without a second Admin authority click", () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({
        needsReconciliation: false,
        sendable: true,
        authorityAttested: true,
        blockers: [],
        exceptions: [],
      })}
      offer={{ availability: "no_offer" }}
      draft={draftPanel({ version: 1, planTier: "growth", proposedGuardQuantity: 0, guardLocationIds: [] })}
      purchaserReadiness={verifiedPurchaser}
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        contactVerified: false,
        emailVerified: false,
        membership: "pending",
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }],
        approvedPlans: [growthPlan],
      }}
    />)
    expect(screen.getByRole("button", { name: "Approve & Send Offer" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Confirm authority from demo attestation" })).toBeNull()
  })

  it("keeps Approve & Send closed until a matching offerable Growth plan exists, then prices explicit Guard only", () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({
        needsReconciliation: false,
        exceptions: [],
        blockers: [],
        sendable: true,
        primaryLabel: "Approve & Send Offer",
        onboardingStep: "next",
        guardInterestSummary: "Guard interest recorded for 1 location. Not selected until Admin chooses Guard locations.",
      })}
      offer={{ availability: "no_offer" }}
      draft={draftPanel({ version: 1, planTier: "growth", proposedGuardQuantity: 0, guardLocationIds: [] })}
      purchaserReadiness={verifiedPurchaser}
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        membership: "verified",
        locations: [
          { id: voiceId, name: "London workshop", country: "United Kingdom", selected: true },
          { id: guardOnlyId, name: "Second depot", country: "United Kingdom", selected: false },
        ],
        approvedPlans: [growthPlan],
      }}
    />)
    expect(screen.getByRole("button", { name: "Approve & Send Offer" })).toBeTruthy()
    expect(screen.getByText("£79.00 / month")).toBeTruthy()
    expect(screen.getByText(/Official offer total £79\.00 per month for Telloya alone/)).toBeTruthy()
    expect(screen.getByRole("radiogroup", { name: /Include London workshop in Relaunch Guard/ })).toBeTruthy()
    expect((within(screen.getByRole("radiogroup", { name: /Include London workshop in Relaunch Guard/ })).getByRole("radio", { name: "No" }) as HTMLInputElement).checked).toBe(true)

    selectGuardLocation("London workshop", true)
    expect(screen.getByText("£88.99 / month")).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Review & approve" })).toBeNull()

    cleanup()
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({
        needsReconciliation: false,
        exceptions: [],
        blockers: [
          { code: "approved_catalogue_missing", message: "Not sendable — approved Telloya plan catalogue is not configured." },
          { code: "service_agreement_missing", message: "Not sendable — approved service agreement and tax treatment are not configured." },
          { code: "tax_treatment_unconfigured", message: "Not sendable — tax treatment is not configured." },
        ],
        sendable: false,
        onboardingStep: "next",
      })}
      offer={{ availability: "no_offer" }}
      draft={draftPanel({ version: 1, planTier: "growth" })}
      purchaserReadiness={verifiedPurchaser}
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: false,
        membership: "verified",
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }],
        approvedPlans: [],
      }}
    />)
    expect(screen.getByText(/○ Approved Telloya plan catalogue/)).toBeTruthy()
    expect(screen.getByText(/Quote saved — cannot send yet/)).toBeTruthy()
    const missing = screen.getByText(/Quote saved — cannot send yet/).closest(".notice")
    expect(missing?.textContent).toMatch(/Approved Telloya plan catalogue/)
    expect(missing?.textContent).toMatch(/Approved service agreement and tax treatment/)
    expect(missing?.textContent).not.toMatch(/Not sendable — approved Telloya plan catalogue is not configured/)
    expect(screen.queryByRole("button", { name: "Approve & Send Offer" })).toBeNull()
  })

  it("shows Basic £49 and Pro £120 catalogue totals including Guard at £9.99", () => {
    const { rerender } = render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{ ...onboarding, locations: [] }}
      draft={draftPanel({ planTier: "basic", proposedGuardQuantity: 0 })}
      purchaserReadiness={verifiedPurchaser}
    />)
    fireEvent.change(screen.getByLabelText("Plan"), { target: { value: "basic" } })
    expect(screen.getByDisplayValue("49.00")).toBeTruthy()
    expect(screen.getByText("£49.00 / month")).toBeTruthy()

    fireEvent.change(screen.getByLabelText("Plan"), { target: { value: "pro" } })
    expect(screen.getByDisplayValue("120.00")).toBeTruthy()
    expect(screen.getByText("£120.00 / month")).toBeTruthy()

    rerender(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{
        ...onboarding,
        locations: [
          { id: voiceId, name: "London workshop", country: "United Kingdom", selected: true },
          { id: guardOnlyId, name: "Second depot", country: "United Kingdom", selected: false },
        ],
      }}
      draft={draftPanel({ planTier: "growth", proposedGuardQuantity: 0 })}
      purchaserReadiness={verifiedPurchaser}
    />)
    fireEvent.change(screen.getByLabelText("Plan"), { target: { value: "growth" } })
    selectGuardLocation("London workshop", true)
    expect(screen.getByText("£88.99 / month")).toBeTruthy()
  })

  it("hides telephone connection radios when Managed Business Number is disabled", () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{ ...onboarding, locations: [] }}
      draft={draftPanel()}
      purchaserReadiness={verifiedPurchaser}
      managedBusinessNumberEnabled={false}
    />)
    expect(screen.queryByRole("heading", { name: "Telephone connection" })).toBeNull()
    expect(screen.queryByRole("radio", { name: /Existing number/ })).toBeNull()
    expect(screen.queryByRole("radio", { name: /Managed Business Number/ })).toBeNull()
    expect(screen.getByText("£79.00 / month")).toBeTruthy()
  })

  it("shows both telephone options with existing number as the default when the flag is on", () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{ ...onboarding, locations: [] }}
      draft={draftPanel()}
      purchaserReadiness={verifiedPurchaser}
      managedBusinessNumberEnabled
    />)
    expect(screen.getByRole("heading", { name: "Telephone connection" })).toBeTruthy()
    expect((screen.getByRole("radio", { name: /Existing number/ }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole("radio", { name: /Managed Business Number/ }) as HTMLInputElement).checked).toBe(false)
    expect(screen.getByText("£79.00 / month")).toBeTruthy()
    expect(screen.getByText(/Connection method not yet agreed. Initial enquiry preference: Not recorded/)).toBeTruthy()
    expect(screen.getByText(/Chargeable Managed Business Number requires this explicit selection/)).toBeTruthy()
  })

  it("prices Growth with Managed Business Number and one Guard location", () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{
        ...onboarding,
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }],
      }}
      draft={draftPanel()}
      purchaserReadiness={verifiedPurchaser}
      managedBusinessNumberEnabled
    />)
    expect(screen.getByText("£79.00 / month")).toBeTruthy()
    fireEvent.click(screen.getByRole("radio", { name: /Managed Business Number/ }))
    expect(screen.getByText("£88.99 / month")).toBeTruthy()
    selectGuardLocation("London workshop", true)
    expect(screen.getByText("£98.98 / month")).toBeTruthy()
    expect(screen.getByText(/Relaunch Guard selected for 1 location · £9\.99\. Subscription total £98\.98/)).toBeTruthy()
  })

  it("keeps Guard locations when the plan or Managed Business Number changes", () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{
        ...onboarding,
        locations: [
          { id: voiceId, name: "London workshop", country: "United Kingdom", selected: true },
          { id: guardOnlyId, name: "Second depot", country: "United Kingdom", selected: false },
        ],
      }}
      draft={draftPanel({ guardLocationIds: [voiceId], proposedGuardQuantity: 1 })}
      purchaserReadiness={verifiedPurchaser}
      managedBusinessNumberEnabled
    />)
    expect((within(screen.getByRole("radiogroup", { name: /Include London workshop in Relaunch Guard/ })).getByRole("radio", { name: "Yes" }) as HTMLInputElement).checked).toBe(true)
    expect((within(screen.getByRole("radiogroup", { name: /Include Second depot in Relaunch Guard/ })).getByRole("radio", { name: "No" }) as HTMLInputElement).checked).toBe(true)
    fireEvent.change(screen.getByLabelText("Plan"), { target: { value: "basic" } })
    fireEvent.click(screen.getByRole("radio", { name: /Managed Business Number/ }))
    expect((within(screen.getByRole("radiogroup", { name: /Include London workshop in Relaunch Guard/ })).getByRole("radio", { name: "Yes" }) as HTMLInputElement).checked).toBe(true)
    expect((within(screen.getByRole("radiogroup", { name: /Include Second depot in Relaunch Guard/ })).getByRole("radio", { name: "No" }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getByText(/Relaunch Guard selected for 1 location/)).toBeTruthy()
    expect(screen.getByText("£68.98 / month")).toBeTruthy()
  })

  it("saves and reloads the Managed Business Number selection", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ message: "Draft offer estimate saved. This is not an official commercial offer and does not record customer consent.", version: 1 }),
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{ ...onboarding, locations: [] }}
      draft={draftPanel()}
      purchaserReadiness={verifiedPurchaser}
      managedBusinessNumberEnabled
    />)
    fireEvent.click(screen.getByRole("radio", { name: /Managed Business Number/ }))
    expect(screen.getByText("£88.99 / month")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/enquiries/telloya-offer-draft", expect.objectContaining({
      method: "POST",
    })))
    const body = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body))
    expect(body.proposedManagedBusinessNumber).toBe(true)
    cleanup()
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{ ...onboarding, locations: [] }}
      draft={draftPanel({ version: 1, proposedManagedBusinessNumber: true })}
      purchaserReadiness={verifiedPurchaser}
      managedBusinessNumberEnabled
    />)
    expect((screen.getByRole("radio", { name: /Managed Business Number/ }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole("radio", { name: /Existing number/ }) as HTMLInputElement).checked).toBe(false)
    expect(screen.getByText("£88.99 / month")).toBeTruthy()
  })

  it("evaluates the Managed Business Number flag on the enquiry page and passes it as a prop", () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const page = readFileSync(join(here, "[id]", "page.tsx"), "utf8")
    const workspaceSource = readFileSync(join(here, "telloya-offer-workspace.tsx"), "utf8")
    expect(page).toContain("telloyaManagedBusinessNumberEnabled()")
    expect(page).toContain("managedBusinessNumberEnabled={managedBusinessNumberEnabled}")
    expect(page).toContain("connectionPreference={p.connectionPreference}")
    expect(page).toContain("agreedConnectionMethod={p.agreedConnectionMethod}")
    expect(page).toContain("persistedTelloyaJourney")
    expect(page).toContain("enquiryFollowUpCopy")
    expect(page).toContain("locationHint={usableLocationNote}")
    expect(page).toContain("TelloyaStageBanner")
    expect(workspaceSource).not.toContain("telloyaManagedBusinessNumberEnabled")
    expect(workspaceSource).toContain("managedBusinessNumberEnabled")
  })

  it("shows the customer connection preference next to the quotation selector", () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{ ...onboarding, locations: [] }}
      draft={draftPanel()}
      purchaserReadiness={verifiedPurchaser}
      connectionPreference="managed"
      managedBusinessNumberEnabled
    />)
    expect(screen.getByText(/Connection method not yet agreed. Initial enquiry preference: Dedicated business number/)).toBeTruthy()
    expect((screen.getByRole("radio", { name: /Existing number/ }) as HTMLInputElement).checked).toBe(true)
  })

  it("shows the recorded agreement, not the initial enquiry preference", () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{ ...onboarding, locations: [] }}
      draft={draftPanel()}
      purchaserReadiness={verifiedPurchaser}
      connectionPreference="managed"
      agreedConnectionMethod="existing_forwarding"
      managedBusinessNumberEnabled
    />)
    expect(screen.getByText(/Customer agreed connection method: Keep existing telephone number/)).toBeTruthy()
    expect(screen.queryByText(/Initial enquiry preference: Dedicated business number/)).toBeNull()
    expect((screen.getByRole("radio", { name: /Existing number/ }) as HTMLInputElement).checked).toBe(true)
  })

  it("replaces the locked draft composer with the issued Willowbrook commercial summary", () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [], onboardingStep: "next" })}
      offer={{
        availability: "ready",
        subscriptionId: "33333333-3333-4333-8333-333333333333",
        offerRef: "VC-26-WILLOW",
        state: "OFFERED",
        version: 1,
        amendments: [],
        emailQueued: true,
        emailLifecycle: "QUEUED",
        emailDeliveryStatus: "PROVIDER_ACCEPTED",
        emailRecipient: "alex@example.com",
        tier: "GROWTH",
        amountMinor: 8899,
        includedMinutes: 300,
        managedBusinessNumberIncluded: true,
        managedBusinessNumberAmountMinor: 999,
        managedRoutingMinutes: 1000,
        connectionMethod: "managed_business_number",
        guardQuantity: 0,
        agreementVersionRef: "TELLOYA-REVIEW-2026-12-20-C",
        locations: [{ id: voiceId, name: "London workshop", selected: false }],
      }}
      draft={{ availability: "locked" }}
      purchaserReadiness={verifiedPurchaser}
      managedBusinessNumberEnabled
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        membership: "verified",
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }],
        approvedPlans: [growthPlan],
      }}
    />)
    const summary = screen.getByRole("region", { name: "Issued offer" })
    expect(summary.textContent).toMatch(/Growth/)
    expect(summary.textContent).toMatch(/300 AI receptionist minutes/)
    expect(summary.textContent).toMatch(/Telloya Managed Business Number/)
    expect(summary.textContent).toMatch(/£9\.99 per month/)
    expect(summary.textContent).toMatch(/1,000 mobile routing minutes/)
    expect(summary.textContent).toMatch(/Not included/)
    expect(summary.textContent).toMatch(/£88\.99/)
    expect(summary.textContent).toMatch(/TELLOYA-REVIEW-2026-12-20-C/)
    expect(summary.textContent).toMatch(/Provider accepted/)
    expect(screen.queryByText(/Draft estimate only/)).toBeNull()
    expect(screen.queryByText(/Save a draft before previewing/)).toBeNull()
    expect(screen.queryByText(/Save a quote draft before Approve/)).toBeNull()
    expect(screen.queryByText(/Update the saved draft before Approve/)).toBeNull()
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Update draft" })).toBeNull()
    expect(screen.queryByLabelText("Plan")).toBeNull()
    expect(screen.getByRole("button", { name: "Preview email" })).toHaveProperty("disabled", false)
    expect(screen.queryByText(/Current monthly total/)).toBeNull()
    expect(screen.getAllByText(/£88\.99/).length).toBeGreaterThan(0)
  })

  it("keeps issued-offer email preview enabled even when the locked draft would look unsaved", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        message: "Email preview ready. Nothing was queued or sent.",
        previewMode: "approved_offer",
        subject: "Telloya proposal",
        text: "Growth plus Managed Business Number £88.99",
        html: "<p>Growth plus Managed Business Number £88.99</p>",
        recipient: "alex@example.com",
      }),
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [], onboardingStep: "next" })}
      offer={{
        availability: "ready",
        subscriptionId: "33333333-3333-4333-8333-333333333333",
        offerRef: "VC-26-WILLOW",
        state: "OFFERED",
        version: 2,
        amendments: [],
        emailQueued: false,
        tier: "GROWTH",
        amountMinor: 8899,
        includedMinutes: 300,
        managedBusinessNumberIncluded: true,
      }}
      draft={draftPanel({ version: 1, planTier: "basic" })}
      purchaserReadiness={verifiedPurchaser}
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        membership: "verified",
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }],
        approvedPlans: [growthPlan],
      }}
    />)
    expect(screen.getByRole("region", { name: "Issued offer" })).toBeTruthy()
    expect(screen.queryByText(/email preview is outdated/)).toBeNull()
    expect(screen.getByRole("button", { name: "Preview email" })).toHaveProperty("disabled", false)
    fireEvent.click(screen.getByRole("button", { name: "Preview email" }))
    await waitFor(() => expect(screen.getByRole("region", { name: "Offer email preview" })).toBeTruthy())
    expect(screen.getByTitle("Telloya offer email preview")).toBeTruthy()
    expect(screen.queryByTitle("Telloya draft estimate email preview")).toBeNull()
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toMatchObject({
      operation: "preview",
      enquiryId,
    })
  })

  it("queues replacement email through the authorised offer-mail command, not the locked draft", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ message: "The offer email is queued. Queued does not mean the provider accepted it or that it was delivered." }),
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [], blockers: [], onboardingStep: "next" })}
      offer={{
        availability: "ready",
        subscriptionId: "44444444-4444-4444-8444-444444444444",
        offerRef: "VC-26-REPL1",
        state: "OFFERED",
        version: 3,
        amendments: [],
        emailQueued: false,
        tier: "GROWTH",
        amountMinor: 9898,
        managedBusinessNumberIncluded: true,
      }}
      draft={draftPanel({ version: 1 })}
      purchaserReadiness={verifiedPurchaser}
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        membership: "verified",
        request: {
          ...onboarding.request!,
          subscriptionId: "44444444-4444-4444-8444-444444444444",
        },
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }],
        approvedPlans: [growthPlan],
      }}
    />)
    expect(screen.getAllByRole("button", { name: "Approve & Send Offer" })).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name: "Approve & Send Offer" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({
      operation: "mail",
      subscriptionId: "44444444-4444-4444-8444-444444444444",
      expectedVersion: 3,
    })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).not.toHaveProperty("expectedDraftVersion")
  })

  it("marks an issued offer and disables preview while unsaved changes make it outdated", () => {
    const { rerender } = render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [], onboardingStep: "next" })}
      offer={{
        availability: "ready",
        subscriptionId: "33333333-3333-4333-8333-333333333333",
        offerRef: "VC-26-ABCDEF",
        state: "OFFERED",
        version: 1,
        amendments: [],
        emailQueued: true,
      }}
      draft={draftPanel({ version: 1 })}
      purchaserReadiness={verifiedPurchaser}
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        membership: "verified",
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }],
        approvedPlans: [growthPlan],
      }}
    />)
    expect(screen.getByRole("region", { name: "Issued offer" })).toBeTruthy()
    expect(screen.queryByText(/Draft estimate only/)).toBeNull()
    rerender(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{ ...onboarding, locations: [] }}
      draft={draftPanel({ version: 1 })}
      purchaserReadiness={verifiedPurchaser}
    />)
    expect(screen.getByText(/Editable draft/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Plan"), { target: { value: "basic" } })
    expect(screen.getByText(/email preview is outdated/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "Preview email" })).toHaveProperty("disabled", true)
  })

  it("invalidates a generated email preview after the saved draft version changes", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          message: "Email preview ready. Nothing was queued or sent.",
          previewMode: "draft_estimate",
          subject: "Stale Growth quotation",
          text: "Stale Growth quotation £79.00",
          html: "<p>Stale Growth quotation £79.00</p>",
          recipient: "alex@example.com",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          message: "Draft offer estimate saved. This is not an official commercial offer and does not record customer consent.",
          version: 2,
        }),
      })
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{ ...onboarding, locations: [] }}
      draft={draftPanel({ version: 1 })}
      purchaserReadiness={verifiedPurchaser}
    />)
    fireEvent.click(screen.getByRole("button", { name: "Preview email" }))
    await waitFor(() => expect(screen.getByRole("region", { name: "Offer email preview" })).toBeTruthy())
    expect(screen.getByTitle("Telloya draft estimate email preview")).toBeTruthy()
    fireEvent.click(screen.getByRole("checkbox", { name: /Propose overage in the offer/ }))
    expect(screen.getByText(/email preview is outdated/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Update draft" }))
    await waitFor(() => expect(screen.getByText(/Draft offer estimate saved/)).toBeTruthy())
    expect(screen.queryByRole("region", { name: "Offer email preview" })).toBeNull()
    expect(screen.queryByTitle("Telloya draft estimate email preview")).toBeNull()
    expect(screen.queryByText(/email preview is outdated/)).toBeNull()
    expect(screen.getByRole("button", { name: "Preview email" })).toHaveProperty("disabled", false)
  })

  it("keeps a failed email preview error visible when no current preview is shown", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ message: "We couldn’t preview the offer email." }),
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [] })}
      offer={{ availability: "no_offer" }}
      onboarding={{ ...onboarding, locations: [] }}
      draft={draftPanel({ version: 1 })}
      purchaserReadiness={verifiedPurchaser}
    />)
    fireEvent.click(screen.getByRole("button", { name: "Preview email" }))
    await waitFor(() => expect(screen.getByText("We couldn’t preview the offer email.")).toBeTruthy())
    expect(screen.queryByRole("region", { name: "Offer email preview" })).toBeNull()
  })

  it("includes Managed Business Number in the official saved-draft total", () => {
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({
        needsReconciliation: false,
        exceptions: [],
        blockers: [],
        sendable: true,
        primaryLabel: "Approve & Send Offer",
        onboardingStep: "next",
      })}
      offer={{ availability: "no_offer" }}
      draft={draftPanel({ version: 1, proposedManagedBusinessNumber: true })}
      purchaserReadiness={verifiedPurchaser}
      managedBusinessNumberEnabled
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        membership: "verified",
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }],
        approvedPlans: [growthPlan],
      }}
    />)
    expect(screen.getByText(/Official offer total £88\.99 per month/)).toBeTruthy()
    expect(screen.getAllByText(/Managed Business Number £9\.99/).length).toBeGreaterThan(0)
  })

  it("derives offer email control readiness from mail controls, not from an existing offer", () => {
    const readyOffer = {
      availability: "ready" as const,
      subscriptionId: "44444444-4444-4444-8444-444444444444",
      offerRef: "VC-26-OFFER1",
      state: "OFFERED",
      version: 1,
      amendments: [],
      emailQueued: false,
    }
    const { unmount } = render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [], blockers: [] })}
      offer={readyOffer}
      draft={draftPanel({ version: 1 })}
      purchaserReadiness={verifiedPurchaser}
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        membership: "verified",
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }],
        approvedPlans: [growthPlan],
      }}
      mailReady={false}
      applicationMailConfigured
    />)
    const checklist = screen.getByRole("heading", { name: "Before this can be sent" }).parentElement
    expect(checklist?.textContent).toMatch(/✓ Official offer prepared/)
    expect(checklist?.textContent).toMatch(/✓ Application mail configuration/)
    expect(checklist?.textContent).toMatch(/○ Offer email controls approved/)
    expect(checklist?.textContent).toMatch(/○ DEV offer recipient authorised/)
    unmount()
    render(<TelloyaOfferWorkspace
      enquiryId={enquiryId}
      workspace={workspace({ needsReconciliation: false, exceptions: [], blockers: [] })}
      offer={{ availability: "no_offer" }}
      draft={draftPanel({ version: 1 })}
      purchaserReadiness={verifiedPurchaser}
      onboarding={{
        ...onboarding,
        step: "next",
        termsConfigured: true,
        membership: "verified",
        locations: [{ id: voiceId, name: "London workshop", country: "United Kingdom", selected: true }],
        approvedPlans: [growthPlan],
      }}
      mailReady
      applicationMailConfigured
      recipientAuthorised
    />)
    const mailReadyChecklist = screen.getByRole("heading", { name: "Before this can be sent" }).parentElement
    expect(mailReadyChecklist?.textContent).toMatch(/○ Official offer prepared/)
    expect(mailReadyChecklist?.textContent).toMatch(/✓ Application mail configuration/)
    expect(mailReadyChecklist?.textContent).toMatch(/✓ Offer email controls approved/)
    expect(mailReadyChecklist?.textContent).toMatch(/✓ DEV offer recipient authorised/)
    expect(screen.getByText(/Next required action/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "Approve & Send Offer" })).toBeTruthy()
  })
})

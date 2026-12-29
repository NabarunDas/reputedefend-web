// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
vi.mock("next/image", () => ({
  default: ({ alt, src, className }: { alt: string; src: string; className?: string }) => (
    // Test double only. The app uses next/image.
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt} src={src} className={className} />
  ),
}))
import "@testing-library/jest-dom/vitest"
import type { ReadyOffer } from "@/lib/portal/onboarding/offer-types"
import { OfferUnavailable, OfferView } from "./offer-view"

afterEach(cleanup)

const ready: ReadyOffer = {
  status: "ready",
  offerRef: "VC-26-AB2347",
  offerVersion: 2,
  product: "Complete",
  businessName: "Harbour Bakery",
  locations: ["High Street", "Dock"],
  guardLocations: [],
  services: ["Telloya", "Relaunch Guard"],
  priceMinor: 9900,
  currency: "GBP",
  taxBehaviour: "NOT_APPLICABLE",
  taxMinor: null,
  totalMinor: 9900,
  cadence: "MONTH",
  recurring: true,
  agreement: {
    title: "Complete service agreement",
    body: "## Formation\n\nThis agreement covers Telloya and optional Relaunch Guard for the named locations.\n\n- First duty\n- Second duty",
    cancellation: "Cancel in writing before the next billing date.",
    versionRef: "COMPLETE-TERMS-1",
    confirmations: [{ key: "business_authority", label: "I can accept this offer for the business." }],
  },
  conditions: {
    tier: "Growth",
    includedMinutes: 300,
    minutesRollover: false,
    baseAmountMinor: 8901,
    guardIncluded: true,
    guardUnitMinor: 999,
    guardQuantity: 1,
    overagePermitted: true,
    overageRateMinor: 25,
  },
  nextStep: "Accept the agreement to record this offer. Payment and service setup follow separately.",
}

describe("commercial offer presentation", () => {
  it("shows the approved facts and unchecked consent, and keeps acceptance separate from the read", () => {
    render(<OfferView offer={ready} acceptEnabled={false} />)
    expect(screen.getByRole("heading", { level: 1, name: "Your Complete proposal" })).toBeTruthy()
    expect(screen.getByText("Harbour Bakery")).toBeTruthy()
    expect(screen.getByText("High Street")).toBeTruthy()
    expect(screen.getAllByText("Telloya").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Relaunch Guard").length).toBeGreaterThan(0)
    expect(screen.getAllByText(/£99\.00 per month/).length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText(/Monthly/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Recurring/).length).toBeGreaterThan(0)
    expect(screen.getAllByText("Applicable tax is not charged on this offer.").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Growth").length).toBeGreaterThan(0)
    expect(screen.getAllByText(/300 AI receptionist minutes each month/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Unused AI receptionist minutes do not roll over/).length).toBeGreaterThan(0)
    expect(screen.getAllByText("Relaunch Guard is not active.").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Additional usage not authorised").length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Accepting it is not available from this page yet/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/existing number with call forwarding/)).toBeNull()
    expect(screen.queryByText(/Telloya Managed Business Number/)).toBeNull()
    expect(screen.getByRole("link", { name: "Your setup progress" })).toHaveAttribute("href", "/portal/onboarding")
    expect(screen.getByText(/Next: review this offer\. Accepting it is not available from this page yet/)).toBeTruthy()
    expect(screen.queryByText(/review the agreement and accept this offer/)).toBeNull()
    expect(screen.queryByRole("button", { name: "Accept offer" })).toBeNull()
    expect(document.body.innerHTML).not.toMatch(/amount_minor|subscriptionId|contentHash|stripe|trial|discount/i)

    cleanup()
    render(<OfferView offer={ready} acceptEnabled />)
    const boxes = screen.getAllByRole("checkbox")
    expect(boxes).toHaveLength(3)
    expect(screen.getByRole("radio", { name: /No, thanks/ })).toBeChecked()
    expect(screen.queryByRole("textbox")).toBeNull()
    for (const box of boxes) expect((box as HTMLInputElement).checked).toBe(false)
    expect(screen.getByRole("button", { name: "Accept offer" })).toBeTruthy()
    expect(screen.getByText("No payment is taken at this step.")).toBeTruthy()
    fireEvent.click(screen.getByRole("radio", { name: /Yes, allow extra AI receptionist minutes/ }))
    expect(screen.getByRole("textbox", { name: "Maximum additional monthly spend" })).toBeTruthy()
    expect(screen.getByDisplayValue("")).toBeTruthy()
    expect(screen.getByText("Agreement version COMPLETE-TERMS-1")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Read full agreement" }))
    expect(screen.getByRole("heading", { name: "Formation" })).toBeTruthy()
    expect(screen.getByText("First duty")).toBeTruthy()
    expect(screen.queryByText("## Formation")).toBeNull()
  })

  it("uses applicable tax when the offer does not name a tax", () => {
    render(<OfferView offer={{ ...ready, taxBehaviour: "INCLUSIVE", taxMinor: 1650 }} acceptEnabled={false} />)
    expect(screen.getAllByText("The price includes applicable tax of £16.50.").length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toMatch(/\bVAT\b/)
    cleanup()
    render(<OfferView offer={{ ...ready, taxBehaviour: "INCLUSIVE", taxMinor: null }} acceptEnabled={false} />)
    expect(screen.getAllByText("The price includes applicable tax.").length).toBeGreaterThan(0)
    cleanup()
    render(<OfferView offer={{ ...ready, taxBehaviour: "EXCLUSIVE", taxMinor: 1650, totalMinor: 11550 }} acceptEnabled={false} />)
    expect(screen.getAllByText("Applicable tax of £16.50 is added to the price.").length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toMatch(/\bVAT\b/)
  })

  it("keeps a failed read distinct from having no offer", () => {
    render(<OfferUnavailable />)
    expect(screen.getByText(/does not say that there is no offer/)).toBeTruthy()
    expect(screen.queryByText(/No offer/)).toBeNull()
  })

  it("shows the accepted record without another acceptance action", () => {
    const { offerVersion: _offerVersion, ...priced } = ready
    render(<OfferView offer={{
      ...priced,
      status: "accepted",
      acceptedAt: "2026-11-03T12:00:00.000Z",
      conditions: { ...ready.conditions, overageOptIn: false, overageCapMinor: null },
    }} acceptEnabled />)
    expect(screen.getByRole("heading", { level: 1, name: "Offer accepted" })).toBeTruthy()
    expect(screen.getAllByText(/Nothing has been paid and the service has not started/).length).toBeGreaterThan(0)
    expect(screen.getByText(/Payment has not been completed/)).toBeTruthy()
    expect(screen.getByText(/preparing your secure payment link/)).toBeTruthy()
    expect(screen.getAllByText("£99.00").length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: "Accept offer" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Continue to secure payment" })).toBeNull()

    cleanup()
    render(<OfferView offer={{
      ...priced,
      product: "Telloya",
      status: "accepted",
      acceptedAt: "2026-11-03T12:00:00.000Z",
      conditions: { ...ready.conditions, overageOptIn: true, overageCapMinor: 2500 },
      payment: { state: "preparing", cadence: "MONTH", totalMinor: 9900, guardChargeMinor: 999 },
    }} paymentAction />)
    expect(screen.getByRole("button", { name: "Continue to secure payment" })).toBeTruthy()
    expect(screen.getByText("£9.99 for 1 location")).toBeTruthy()
    expect(screen.queryByText(/We're checking your payment/)).toBeNull()
    expect(screen.queryByText(/Payment setup is being prepared/)).toBeNull()
    expect(document.body.textContent).toMatch(/Nothing has been paid/)
    expect(document.body.innerHTML).not.toMatch(/cus_|sub_|price_|cs_/)

    cleanup()
    render(<OfferView offer={{
      ...priced,
      product: "Telloya",
      status: "accepted",
      acceptedAt: "2026-11-03T12:00:00.000Z",
      conditions: { ...ready.conditions, overageOptIn: false, overageCapMinor: null },
      payment: { state: "started", cadence: "MONTH", totalMinor: 9900, guardChargeMinor: 999 },
    }} paymentAction />)
    expect(screen.getByText(/We're checking your payment\. Your payment is not yet confirmed in your account/)).toBeTruthy()
    expect(screen.getByText(/please don't start another payment while verification is in progress/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Continue to secure payment" })).toBeNull()
    expect(document.body.textContent).not.toMatch(/Nothing has been paid/)
    expect(document.body.textContent).not.toMatch(/Payment has not been completed/)
    expect(document.body.textContent).not.toMatch(/\bentitlement\b|workspace is live|marked as paid|subscription is active/i)
    expect(document.body.textContent).toMatch(/Relaunch Guard is not active/)

    cleanup()
    render(<OfferView offer={{
      ...priced,
      status: "accepted",
      cadence: "YEAR",
      acceptedAt: "2026-11-03T12:00:00.000Z",
      conditions: { ...ready.conditions, overageOptIn: false, overageCapMinor: null },
      payment: { state: "unsupported", cadence: "YEAR", totalMinor: 9900, guardChargeMinor: 999 },
    }} paymentAction />)
    expect(screen.getAllByText(/This billing arrangement is not ready for secure payment\. Nothing has been paid/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/We will show the payment button when the link is ready/)).toBeNull()
    expect(screen.queryByText(/continue to secure payment/i)).toBeNull()
    expect(screen.queryByRole("button", { name: "Continue to secure payment" })).toBeNull()
  })

  it("shows fail-closed banners for withdrawn, expired, and superseded offers", () => {
    for (const [status, copy, badge] of [
      ["withdrawn", /withdrawn and cannot be accepted/, "Withdrawn — cannot be accepted"],
      ["expired", /expired and cannot be accepted/, "Expired — cannot be accepted"],
      ["changed", /no longer current/, "No longer current"],
      ["superseded", /no longer current/, "No longer current"],
      ["terms_pending", /agreement for this offer is not available yet/, "Agreement pending"],
      ["conditions_pending", /commercial terms for this offer are not available yet/, "Terms pending"],
    ] as const) {
      cleanup()
      render(<OfferView offer={{
        status,
        offerRef: "VC-26-AB2347",
        product: "Telloya",
        businessName: "Harbour Bakery",
        nextStep: "This offer cannot be accepted from this page.",
      }} />)
      expect(screen.getByText(copy)).toBeTruthy()
      expect(screen.getByText(badge)).toBeTruthy()
      expect(screen.queryByText("Ready to review")).toBeNull()
      expect(screen.queryByRole("list", { name: "Customer journey" })).toBeNull()
      expect(screen.queryByRole("button", { name: "Accept offer" })).toBeNull()
      expect(screen.queryByRole("button", { name: "Continue to secure payment" })).toBeNull()
    }
  })

  it("keeps Request changes visible and secondary while Accept offer stays primary", () => {
    const telloya = { ...ready, product: "Telloya" as const, services: ["Telloya"] }
    render(<OfferView offer={telloya} acceptEnabled amendmentEnabled={false} />)
    expect(screen.queryByText("Need a different version?")).toBeNull()
    expect(screen.getByRole("link", { name: "Email us about this offer" })).toHaveAttribute("href", "mailto:contact@profilerelaunch.com")
    expect(screen.getByRole("link", { name: "Your Telloya journey" })).toHaveAttribute("href", "/portal/onboarding?product=telloya")
    expect(screen.getByText(/Next: review the agreement and accept this offer/)).toBeTruthy()
    expect(screen.getByRole("list", { name: "Customer journey" }).querySelector('[aria-current="step"]')?.textContent).toContain("Review & accept")
    expect(screen.getByRole("button", { name: "Accept offer" })).toBeTruthy()
    expect(screen.getByText(/If something on this offer should change, email us/)).toBeTruthy()
    expect(screen.getByText(/existing number with call forwarding/)).toBeTruthy()

    cleanup()
    render(<OfferView offer={telloya} acceptEnabled amendmentEnabled />)
    expect(screen.queryByText("Need a different version?")).toBeNull()
    expect(screen.getByRole("button", { name: "Request changes" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Accept offer" })).toBeTruthy()
  })

  it("shows Telloya locations separately from paid Guard locations and the combined monthly amount", () => {
    const telloya = {
      ...ready,
      product: "Telloya" as const,
      services: ["Telloya"],
      locations: ["Depot", "Yard"],
      conditions: { ...ready.conditions, baseAmountMinor: 7900, guardIncluded: true, guardUnitMinor: 999, guardQuantity: 1 },
      priceMinor: 8899,
      totalMinor: 8899,
      guardLocations: [{ locationId: "33333333-3333-4333-8333-333333333333", locationName: "Depot" }],
    }
    render(<OfferView offer={telloya} acceptEnabled={false} />)
    expect(screen.getByText("Prepared for")).toBeTruthy()
    expect(screen.getByText(/Telloya · 2 locations/)).toBeTruthy()
    expect(screen.getByText(/Relaunch Guard · 1 location/)).toBeTruthy()
    expect(screen.getAllByText("Depot")).toHaveLength(2)
    expect(screen.getAllByText("Yard")).toHaveLength(1)
    expect(screen.getByText("Growth plan")).toBeTruthy()
    expect(screen.getAllByText("£88.99 per month").length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: "Accept offer" })).toBeNull()

    cleanup()
    render(<OfferView offer={{
      ...telloya,
      conditions: { ...telloya.conditions, guardQuantity: 2 },
      priceMinor: 9898,
      totalMinor: 9898,
      guardLocations: [
        { locationId: "33333333-3333-4333-8333-333333333333", locationName: "Depot" },
        { locationId: "44444444-4444-4444-8444-444444444444", locationName: "Yard" },
      ],
    }} acceptEnabled={false} />)
    expect(screen.getAllByText("£98.98 per month").length).toBeGreaterThan(0)
    expect(screen.getByText(/Relaunch Guard · 2 locations/)).toBeTruthy()
    expect(screen.getAllByText("Yard")).toHaveLength(2)

    cleanup()
    render(<OfferView offer={{
      ...telloya,
      conditions: { ...ready.conditions, baseAmountMinor: 7900, guardIncluded: false, guardUnitMinor: 999, guardQuantity: 0 },
      priceMinor: 7900,
      totalMinor: 7900,
      guardLocations: [],
    }} acceptEnabled={false} />)
    expect(screen.queryByText(/No location is included in paid Relaunch Guard/)).toBeNull()
    expect(screen.queryByText(/Relaunch Guard ·/)).toBeNull()
    expect(screen.getAllByText("Not included").length).toBeGreaterThan(0)
    expect(screen.getAllByText("£79.00 per month").length).toBeGreaterThan(0)

    cleanup()
    render(<OfferView offer={{
      ...telloya,
      conditions: {
        ...ready.conditions,
        baseAmountMinor: 7900,
        guardIncluded: false,
        guardUnitMinor: 999,
        guardQuantity: 0,
        managedBusinessNumberIncluded: true,
        managedBusinessNumberMinor: 999,
        managedRoutingMinutes: 1000,
      },
      priceMinor: 8899,
      totalMinor: 8899,
      guardLocations: [],
    }} acceptEnabled={false} />)
    expect(screen.getAllByText("£88.99 per month").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Managed Business Number").length).toBeGreaterThan(0)
    expect(screen.getAllByText(/1,000 mobile routing minutes/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/300 AI receptionist minutes each month/).length).toBeGreaterThan(0)
    expect(screen.getAllByText("Managed Business Number").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Managed Business Number").length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/Your existing mobile rings first/)).toBeTruthy()
    expect(screen.getByText(/If you cannot answer, Telloya answers/)).toBeTruthy()
    expect(screen.getByText(/route directly to the AI receptionist, subject to your AI receptionist minutes/)).toBeTruthy()
    expect(screen.getByText(/do not purchase additional mobile routing minutes/)).toBeTruthy()
    expect(document.body.textContent?.match(/Your existing mobile rings first/g)?.length).toBe(1)

    cleanup()
    const { offerVersion: _offerVersion, ...priced } = telloya
    render(<OfferView offer={{
      ...priced,
      status: "accepted",
      acceptedAt: "2026-11-03T12:00:00.000Z",
      conditions: { ...telloya.conditions, overageOptIn: false, overageCapMinor: null },
    }} acceptEnabled />)
    expect(screen.getByText(/Relaunch Guard · 1 location/)).toBeTruthy()
    expect(screen.getByText("£9.99 for 1 location: Depot")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Accept offer" })).toBeNull()
  })
})

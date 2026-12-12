/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import "@testing-library/jest-dom/vitest"
import { afterEach, describe, expect, it } from "vitest"
import CallForwardingHelpCentre from "@/app/call-forwarding/page"
import CallForwardingProviderPage from "@/app/call-forwarding/[provider]/page"
import { generateMetadata } from "@/app/call-forwarding/[provider]/page"
import { callForwardingLanding } from "@/lib/call-forwarding"

afterEach(() => {
  cleanup()
})

describe("Call Forwarding Help Centre pages", () => {
  it("renders the landing directory, safety copy and support CTA into the enquiry journey", () => {
    render(<CallForwardingHelpCentre />)
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Know whether your line can send missed calls to Telloya.")
    expect(screen.getByLabelText("Search providers")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: callForwardingLanding.supportCta.heading })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Talk to our team/i })).toHaveAttribute("href", "/enquire")
    expect(screen.getByText(callForwardingLanding.supportCta.note)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Open EE guide" })).toHaveAttribute("href", "/call-forwarding/ee")
    expect(screen.getByRole("navigation", { name: "Choose a provider" })).toBeInTheDocument()
    expect(document.querySelectorAll("[data-provider-mark]").length).toBeGreaterThan(20)
    expect(screen.getByText(/Telloya is independent/i)).toBeInTheDocument()
    expect(screen.queryByText(/Telloya marks, not downloaded official logo files/i)).not.toBeInTheDocument()
    expect(document.querySelector('[data-provider-mark="ee"]')?.getAttribute("data-identity-kind")).toBe("logo")
    expect(document.querySelector('[data-provider-mark="iphone"]')?.getAttribute("data-identity-kind")).toBe("name-card")
    expect(screen.queryByRole("link", { name: "Open Orange UK guide" })).not.toBeInTheDocument()
  })

  it("keeps discontinued brands hidden until the directory toggle is selected", () => {
    render(<CallForwardingHelpCentre />)
    expect(screen.queryByRole("link", { name: "Open Orange UK guide" })).not.toBeInTheDocument()
    fireEvent.click(screen.getByLabelText("Include discontinued brands"))
    expect(screen.getByRole("link", { name: "Open Orange UK guide" })).toHaveAttribute("href", "/call-forwarding/orange")
  })

  it("filters the searchable directory from the keyboard", () => {
    render(<CallForwardingHelpCentre />)
    fireEvent.change(screen.getByLabelText("Search providers"), { target: { value: "Tesco" } })
    expect(screen.getByRole("link", { name: "Open Tesco Mobile guide" })).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Open EE guide" })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Handset guide" }))
    expect(screen.getByText(/No provider matches/i)).toBeInTheDocument()
  })

  it("places the support CTA beside compatibility on restricted and unsupported guides", async () => {
    render(await CallForwardingProviderPage({ params: Promise.resolve({ provider: "tesco-mobile" }) }))
    const compatibility = screen.getByRole("region", { name: /compatibility/i })
    expect(within(compatibility).getByRole("heading", { name: callForwardingLanding.supportCta.heading })).toBeInTheDocument()
    expect(within(compatibility).getByRole("link", { name: /Talk to our team/i })).toHaveAttribute("href", "/enquire")
    expect(screen.getAllByText(/call forwarding is not available/i).length).toBeGreaterThan(0)
  })

  it("still includes the support CTA on supported guides without promising internal telephony products", async () => {
    render(await CallForwardingProviderPage({ params: Promise.resolve({ provider: "smarty" }) }))
    const compatibility = screen.getByRole("region", { name: /compatibility/i })
    expect(within(compatibility).queryByRole("heading", { name: callForwardingLanding.supportCta.heading })).not.toBeInTheDocument()
    expect(screen.getByRole("heading", { name: callForwardingLanding.supportCta.heading })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Talk to our team/i })).toHaveAttribute("href", "/enquire")
    expect(screen.queryByText(/twilio/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/asterisk/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/\bsip\b/i)).not.toBeInTheDocument()
    expect(screen.getAllByText(/YOUR TELLOYA NUMBER/).length).toBeGreaterThan(0)
    expect(document.querySelector('[data-provider-mark="smarty"]')).toBeInTheDocument()
  })

  it("marks EE PAYG as unsupported and shows tariff limits beside copyable codes", async () => {
    render(await CallForwardingProviderPage({ params: Promise.resolve({ provider: "ee" }) }))
    const compatibility = screen.getByRole("region", { name: /compatibility/i })
    expect(within(compatibility).getByText("Restricted")).toBeInTheDocument()
    expect(within(compatibility).getByRole("heading", { name: callForwardingLanding.supportCta.heading })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Pay as you go" })).toBeInTheDocument()
    expect(screen.getAllByText("Unsupported").length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Pay monthly and EE Business only. Not PAYG./).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: "Copy code" })).not.toBeInTheDocument()
    expect(screen.getAllByText(/Official example — not a copyable Telloya destination/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Provider staff forum/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/published 13 February 2024/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/reviewed 12 December 2026/).length).toBeGreaterThan(0)
    expect(screen.getByText(/does not restore any other recorded settings/i)).toBeInTheDocument()
  })

  it("keeps O2 forwarding to another number confirmation-required", async () => {
    render(await CallForwardingProviderPage({ params: Promise.resolve({ provider: "o2" }) }))
    expect(screen.getAllByText("Confirmation required").length).toBeGreaterThan(0)
    expect(screen.getAllByText(/No verified activation code is published here/).length).toBe(4)
    expect(screen.queryByRole("button", { name: "Copy code" })).not.toBeInTheDocument()
    expect(screen.getAllByText(/voicemail 901/i).length).toBeGreaterThan(0)
  })

  it("keeps Vodafone +44 codes from duplicating the country code and labels PAYG", async () => {
    render(await CallForwardingProviderPage({ params: Promise.resolve({ provider: "vodafone" }) }))
    expect(screen.getAllByText(/Pay monthly only. Not PAYG./).length).toBeGreaterThan(0)
    expect(screen.getByLabelText(/Unanswered-call forwarding activation code/i)).toHaveTextContent("+44YOUR TELLOYA NUMBER WITHOUT LEADING 0")
    expect(screen.getByText(/exceptional last resort/i)).toBeInTheDocument()
  })

  it("gives provider pages distinct metadata and canonical URLs", async () => {
    const ee = await generateMetadata({ params: Promise.resolve({ provider: "ee" }) })
    const tesco = await generateMetadata({ params: Promise.resolve({ provider: "tesco-mobile" }) })
    expect(ee.alternates).toEqual({ canonical: "/call-forwarding/ee" })
    expect(tesco.alternates).toEqual({ canonical: "/call-forwarding/tesco-mobile" })
    expect(ee.title).not.toEqual(tesco.title)
    expect(ee.description).not.toEqual(tesco.description)
  })
})

/** @vitest-environment jsdom */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { providerIdentities } from "@/lib/call-forwarding/identity"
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
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Connect your existing number to Telloya.")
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

  it("separates handsets from the provider directory and labels all provider tiles", () => {
    render(<CallForwardingHelpCentre />)
    const providers = screen.getByRole("navigation", { name: "Choose a provider" })
    const phones = screen.getByRole("navigation", { name: "Phone setup guides" })
    expect(within(providers).queryByRole("link", { name: "iPhone" })).not.toBeInTheDocument()
    expect(within(providers).queryByRole("link", { name: "Android" })).not.toBeInTheDocument()
    expect(within(phones).getByRole("link", { name: /iPhone/ })).toHaveAttribute("href", "/call-forwarding/iphone")
    expect(within(phones).getByRole("link", { name: /Android/ })).toHaveAttribute("href", "/call-forwarding/android")
    expect(within(providers).getAllByRole("link")).toHaveLength(21)
    for (const link of within(providers).getAllByRole("link")) {
      const label = link.querySelector(":scope > span:last-child")
      expect(label?.textContent).toBe(link.getAttribute("aria-label"))
    }
    expect(within(providers).getByRole("link", { name: "SMARTY" })).toHaveTextContent("SMARTY")
    const ee = within(providers).getByRole("link", { name: "EE" })
    const image = ee.querySelector("img")
    expect(image).not.toBeNull()
    fireEvent.error(image!)
    expect(ee.querySelector('[data-identity-kind="name-card"]')).toBeInTheDocument()
    expect(ee.querySelector("img")).toBeNull()
    expect(ee).toHaveTextContent("EE")
  })

  it("ships well-formed local SVG images for every documented logo", () => {
    for (const identity of providerIdentities) {
      if (!identity.src) continue
      const svg = readFileSync(resolve(process.cwd(), "public", identity.src.slice(1)), "utf8")
      const document = new DOMParser().parseFromString(svg, "image/svg+xml")
      expect(document.querySelector("parsererror"), identity.slug).toBeNull()
      expect(document.documentElement.localName).toBe("svg")
      expect(document.documentElement.namespaceURI).toBe("http://www.w3.org/2000/svg")
    }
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
    fireEvent.click(screen.getByRole("button", { name: "Business telephone" }))
    expect(screen.getByText(/No provider matches/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }))
    expect(screen.getByRole("link", { name: "Open EE guide" })).toBeInTheDocument()
    expect(screen.getByLabelText("Search providers")).toHaveFocus()
  })

  it("places the support CTA beside compatibility on restricted and unsupported guides", async () => {
    render(await CallForwardingProviderPage({ params: Promise.resolve({ provider: "tesco-mobile" }) }))
    const compatibility = screen.getByRole("region", { name: /compatibility/i })
    expect(within(compatibility).getByRole("heading", { name: callForwardingLanding.supportCta.heading })).toBeInTheDocument()
    expect(within(compatibility).getByRole("link", { name: /Talk to our team/i })).toHaveAttribute("href", "/enquire")
    expect(screen.getAllByText(/call forwarding is not available/i).length).toBeGreaterThan(0)
  })

  it("still includes the support CTA on supported guides without promising internal telephony products", async () => {
    render(await CallForwardingProviderPage({ params: Promise.resolve({ provider: "3cx" }) }))
    const compatibility = screen.getByRole("region", { name: /compatibility/i })
    expect(within(compatibility).queryByRole("heading", { name: callForwardingLanding.supportCta.heading })).not.toBeInTheDocument()
    expect(screen.getByRole("heading", { name: callForwardingLanding.supportCta.heading })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Talk to our team/i })).toHaveAttribute("href", "/enquire")
    expect(screen.queryByText(/twilio/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/asterisk/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/\bsip\b/i)).not.toBeInTheDocument()
    expect(screen.getByText(/In the 3CX Web Client/)).toBeInTheDocument()
    expect(document.querySelector('[data-provider-mark="3cx"]')).toBeInTheDocument()
  })

  it("shows EE PAYG restrictions without presenting unverified destination codes", async () => {
    render(await CallForwardingProviderPage({ params: Promise.resolve({ provider: "ee" }) }))
    expect(screen.getByRole("heading", { name: "Pay as you go" })).toBeInTheDocument()
    expect(screen.getAllByText("Not suitable for standard setup").length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: "Copy code" })).not.toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Forwarding codes" })).not.toBeInTheDocument()
    expect(screen.getByText(/Provider staff forum/)).toBeInTheDocument()
    expect(screen.getByText(/published 13 February 2024/)).toBeInTheDocument()
  })

  it("gives uncertain providers a useful next step instead of four empty cards", async () => {
    render(await CallForwardingProviderPage({ params: Promise.resolve({ provider: "o2" }) }))
    expect(screen.getAllByText("Contact your provider").length).toBeGreaterThan(0)
    expect(screen.getByRole("heading", { name: "What to do next" })).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Forwarding codes" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Copy code" })).not.toBeInTheDocument()
    expect(screen.queryByText(/No verified activation code is published here/)).not.toBeInTheDocument()
  })

  it("shows business-use restrictions on SMARTY even though personal forwarding exists", async () => {
    render(await CallForwardingProviderPage({ params: Promise.resolve({ provider: "smarty" }) }))
    expect(screen.getAllByText("Not suitable for standard setup").length).toBeGreaterThan(0)
    expect(screen.getByRole("link", { name: /Talk to our team/i })).toHaveAttribute("href", "/enquire")
    expect(screen.queryByRole("button", { name: "Copy code" })).not.toBeInTheDocument()
  })

  it("keeps Vodafone +44 codes from duplicating the country code and labels plan limits", async () => {
    render(await CallForwardingProviderPage({ params: Promise.resolve({ provider: "vodafone" }) }))
    expect(screen.getAllByText(/Eligible pay-monthly plans only. Not PAYG./).length).toBeGreaterThan(0)
    expect(screen.getByLabelText(/Forward missed calls activation code/i)).toHaveTextContent("+44YOUR TELLOYA NUMBER WITHOUT LEADING 0")
    expect(screen.getByText(/only if you intend to reset every forwarding rule/i)).toBeInTheDocument()
    expect(screen.getByText("Other forwarding options")).toBeInTheDocument()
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

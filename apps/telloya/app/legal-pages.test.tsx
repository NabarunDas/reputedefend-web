/** @vitest-environment jsdom */

import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { cleanup, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom/vitest"
import { afterEach, describe, expect, it } from "vitest"
import PrivacyPage from "@/app/privacy/page"
import TermsPage from "@/app/terms/page"
import { Footer } from "@/components/footer"
import { demonstrationPrivacyNote, privacyNotice, vatStatement, websiteTerms } from "@/lib/legal-notices"
import { telloyaPlans } from "@/lib/pricing"

afterEach(() => cleanup())

describe("Telloya website terms and privacy notice", () => {
  it("keeps website terms distinct from a paid-service agreement", () => {
    render(<TermsPage />)
    expect(screen.getByRole("heading", { level: 1, name: "Website terms" })).toBeInTheDocument()
    expect(screen.getByRole("note")).toHaveTextContent(/applies to this marketing website only/)
    expect(screen.getByRole("note")).toHaveTextContent(/not the agreement for a paid Telloya subscription/)
    expect(document.body.textContent ?? "").not.toMatch(/solicitor's certification/)
    expect(screen.getByText(/Marketing website notice · 14 December 2026/)).toBeInTheDocument()
    expect(document.body.textContent ?? "").not.toMatch(/Draft for legal review/)
    expect(screen.getByText(vatStatement)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "privacy notice" })).toHaveAttribute("href", "/privacy")
    expect(screen.getByRole("link", { name: "cookie notice" })).toHaveAttribute("href", "/cookies")
    const text = document.body.textContent ?? ""
    expect(text).toMatch(/does not confirm a demonstration appointment/)
    expect(text).toMatch(/Governing law, jurisdiction, liability and service credits are not set out/)
    expect(text).not.toMatch(/VAT-exempt|courts of|liability cap/i)
    expect(websiteTerms.sections.some((section) => section.id === "paid-service")).toBe(true)
    expect(websiteTerms.sections.some((section) => section.id === "outstanding-decisions")).toBe(true)
    const css = readFileSync(resolve(process.cwd(), "components/legal-document.module.css"), "utf8")
    expect(css).toMatch(/\.section \{[^}]*scroll-margin-top:\s*96px/)
  })

  it("states the concise demonstration position and links to Retell's published terms", () => {
    render(<PrivacyPage />)
    expect(screen.getByRole("heading", { level: 1, name: "Privacy notice" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Personalised demonstration calls" })).toBeInTheDocument()
    const text = document.body.textContent ?? ""
    expect(text).toMatch(/Personalised telephone demonstrations use Retell AI/)
    expect(text).toMatch(/Basic Attributes Only/)
    expect(text).toMatch(/full call recordings and transcripts are not retained in its normal call history/)
    expect(text).toMatch(/temporarily process conversation content and retain basic operational call information/)
    expect(text).toMatch(/do not currently create a stored enquiry summary within Telloya/)
    expect(text).toMatch(/not a statement about a paid customer call/)
    expect(text).toMatch(/not a live check of Retell's hosted configuration/)
    expect(text).toMatch(/model-improvement uses and international processing/)
    expect(text).toMatch(/If you are a sole trader or an individual/)
    expect(text).toMatch(/Article 6\(1\)\(b\)/)
    expect(text).toMatch(/on behalf of a company or other organisation/)
    expect(text).toMatch(/Article 6\(1\)\(f\)/)
    expect(text).toMatch(/Article 6\(1\)\(a\)/)
    expect(text).toMatch(/PECR consent/)
    expect(text).toMatch(/legitimate-interests balancing assessment for that use is still to be completed/)
    expect(text).toMatch(/written legitimate-interests assessment is not published/)
    expect(text).not.toMatch(/Responding to a business enquiry or a request for a personalised demonstration: Article 6\(1\)\(b\)/)
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "https://www.retellai.com/legal/privacy-policy")
    expect(screen.getByRole("link", { name: "Terms of Service" })).toHaveAttribute("href", "https://www.retellai.com/legal/terms-of-service")
    expect(text).toMatch(/Destructive deletion is switched off/)
    expect(text).toMatch(/Automatic deletion after 90 days is not operating/)
    expect(text).toMatch(/does not certify signed processor contracts or a completed international-transfer assessment/)
    expect(text).toMatch(/Supabase/)
    expect(text).toMatch(/Resend/)
    expect(text).toMatch(/Vercel/)
    expect(text).toMatch(/Cloudflare Stream/)
    expect(text).toMatch(/applies to this marketing website only/)
    expect(text).not.toMatch(/solicitor's certification/)
    expect(text).not.toMatch(/Draft for legal review|a proposed basis for review/)
    expect(screen.getByRole("link", { name: "profilerelaunch.com/privacy" })).toHaveAttribute("href", "https://profilerelaunch.com/privacy")
    expect(text).not.toMatch(/has not been verified|completely unverified|10 minutes|contractual opt-out|no-training|we do not record|deleted within|UK Addendum is the only/i)
  })

  it("includes connection preference in the enquiry information collected", () => {
    const collected = privacyNotice.sections.find((section) => section.id === "collected")
    const list = collected?.blocks.find((block) => block.kind === "list")
    expect(list && list.kind === "list" ? list.items : []).toEqual(
      expect.arrayContaining([
        "whether you are interested in optional Relaunch Guard, and how many Guard locations",
        "your preferred way to connect Telloya, including a Managed Business Number, when that option is shown",
        "whether your telephone provider supports call forwarding, when that question is asked",
      ]),
    )

    render(<PrivacyPage />)
    const text = document.body.textContent ?? ""
    expect(text).toMatch(/preferred way to connect Telloya, including a Managed Business Number, when that option is shown/)
    expect(text).toMatch(/whether your telephone provider supports call forwarding, when that question is asked/)
  })

  it("links the footer to the Telloya notices and keeps the company privacy notice", () => {
    render(<Footer />)
    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy")
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms")
    expect(screen.getByRole("link", { name: "Cookies" })).toHaveAttribute("href", "/cookies")
    expect(screen.getByRole("link", { name: "Main Website" })).toHaveAttribute("href", "https://profilerelaunch.com")
  })

  it("does not add VAT to the approved plan prices", () => {
    expect(telloyaPlans.map((plan) => plan.monthlyPriceGbp)).toEqual([49, 79, 120, null])
    expect(vatStatement).toBe("ProfileRelaunch Ltd is not currently registered for VAT. VAT is not charged on the published prices.")
    expect(vatStatement).not.toMatch(/VAT-exempt|can never/i)
  })

  it("keeps the demo privacy sentence to one link and avoids an unverified-recording disclaimer", () => {
    expect(demonstrationPrivacyNote).toBe("How that demonstration call is handled is explained in the privacy notice.")
    expect(demonstrationPrivacyNote).not.toMatch(/has not been verified|completely unverified|no persistent audio|we do not record|not used for model training|10 minutes/i)
  })
})

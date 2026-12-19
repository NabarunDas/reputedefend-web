// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom/vitest"
import { Footer } from "@/components/footer"
import { Header } from "@/components/header"
import { TelloyaOrganizationJsonLd } from "@/components/organization-json-ld"
import { telloyaSitemapDocument } from "@/app/sitemap"
import { telloyaOrganizationJsonLd } from "@/lib/organization-json-ld"
import { socialLinkLabel, socialPendingLabel, verifiedSocialHrefs } from "@/lib/social-profiles"
import { footerContent } from "@/lib/content"
import { PRODUCTION_CUSTOMER_PORTAL_HREF } from "../../../lib/customer-portal-href"

const verifiedNames = ["YouTube", "Facebook", "LinkedIn", "X"] as const

afterEach(() => {
  cleanup()
})

function socialLinks(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLAnchorElement>("a.footer-social-control")]
}

function pendingTreatments(container: HTMLElement) {
  return [...container.querySelectorAll("span.footer-social-control")]
}

function socialControls(container: HTMLElement) {
  return [...container.querySelectorAll(".footer-social-control")]
}

describe("Follow Telloya footer group", () => {
  it("renders four verified external links on production and unknown hosts", () => {
    for (const environment of [undefined, "production", "staging", "Production", ""]) {
      const { container, unmount } = render(<Footer deploymentEnvironment={environment} />)
      const links = socialLinks(container)
      expect(screen.getByText("Follow Telloya")).toBeInTheDocument()
      expect(links).toHaveLength(4)
      expect(links.map((link) => link.getAttribute("href"))).toEqual(verifiedSocialHrefs())
      for (const link of links) {
        expect(link).toHaveAttribute("target", "_blank")
        expect(link).toHaveAttribute("rel", "noopener noreferrer")
      }
      for (const name of verifiedNames) {
        expect(screen.getByRole("link", { name: socialLinkLabel(name) })).toBeInTheDocument()
      }
      expect(pendingTreatments(container)).toHaveLength(0)
      expect(socialControls(container)).toHaveLength(4)
      expect(container.querySelector('a[href*="instagram"]')).toBeNull()
      expect(container.textContent).not.toMatch(/Pending/)
      expect(container.innerHTML).not.toMatch(/tiktok/i)
      unmount()
    }
  })

  it("shows unavailable Instagram on preview and development without a visible Pending label", () => {
    for (const environment of ["preview", "development"]) {
      const { container, unmount } = render(<Footer deploymentEnvironment={environment} />)
      const controls = socialControls(container)
      expect(socialLinks(container)).toHaveLength(4)
      expect(pendingTreatments(container)).toHaveLength(1)
      expect(controls).toHaveLength(5)
      expect(new Set(controls.map((node) => node.className))).toEqual(new Set(["footer-social-control"]))
      expect(screen.getByRole("img", { name: socialPendingLabel("Instagram") })).toBeInTheDocument()
      expect(container.querySelector('a[href*="instagram"]')).toBeNull()
      expect(container.innerHTML).not.toContain("https://www.instagram.com/telloyauk/")
      expect(container.textContent).not.toMatch(/Pending/)
      expect(container.querySelector("span.footer-social-control svg[aria-hidden='true']")).toBeInTheDocument()
      unmount()
    }
  })

  it("keeps decorative icons hidden from the accessibility tree", () => {
    const { container } = render(<Footer deploymentEnvironment="preview" />)
    const icons = container.querySelectorAll(".footer-social svg")
    expect(icons).toHaveLength(5)
    for (const icon of icons) {
      expect(icon).toHaveAttribute("aria-hidden", "true")
      expect(icon).toHaveAttribute("focusable", "false")
    }
  })

  it("does not add header, floating, or TikTok social controls", () => {
    const { container } = render(<Header />)
    expect(container.querySelector(".footer-social")).toBeNull()
    expect(container.innerHTML).not.toMatch(/youtube\.com|facebook\.com|instagram\.com|linkedin\.com|x\.com\/TelloyaUK|tiktok/i)
    const layout = readFileSync(resolve(process.cwd(), "app/layout.tsx"), "utf8")
    expect(layout).toContain("TelloyaOrganizationJsonLd")
    expect(layout).not.toMatch(/tiktok/i)
  })

  it("preserves existing footer navigation, legal links and Customer Login", () => {
    const { container } = render(<Footer />)
    expect(container.querySelector('.footer-link[href="/how-it-works"]')).toHaveTextContent("How It Works")
    expect(container.querySelector('.footer-link[href="/how-it-works"]')).toHaveAttribute("href", "/how-it-works")
    expect(screen.getByRole("link", { name: "Customer Login" })).toHaveAttribute("href", PRODUCTION_CUSTOMER_PORTAL_HREF)
    expect(screen.getByRole("link", { name: "Cookies" })).toHaveAttribute("href", "/cookies")
    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy")
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms")
    expect(container.textContent).toContain(footerContent.note)
    expect(container.textContent).toContain("ProfileRelaunch Ltd")
  })

  it("covers every shared-footer marketing route through the root layout", () => {
    const layout = readFileSync(resolve(process.cwd(), "app/layout.tsx"), "utf8")
    expect(layout).toContain("<Footer deploymentEnvironment={process.env.VERCEL_ENV} />")
    const routes = telloyaSitemapDocument(true).map((entry) => entry.url)
    expect(routes).toEqual(
      expect.arrayContaining([
        "https://telloya.com",
        "https://telloya.com/how-it-works",
        "https://telloya.com/features",
        "https://telloya.com/industries",
        "https://telloya.com/pricing",
        "https://telloya.com/demo",
        "https://telloya.com/enquire",
        "https://telloya.com/cookies",
        "https://telloya.com/privacy",
        "https://telloya.com/terms",
        "https://telloya.com/relaunch-guard",
        "https://telloya.com/call-forwarding",
      ]),
    )
  })

  it("emits canonical Organization JSON-LD with verified sameAs only", () => {
    const { container } = render(<TelloyaOrganizationJsonLd />)
    const script = container.querySelector('script[type="application/ld+json"]')
    expect(script).not.toBeNull()
    const parsed = JSON.parse(script?.textContent ?? "{}") as ReturnType<typeof telloyaOrganizationJsonLd>
    expect(parsed).toEqual(telloyaOrganizationJsonLd())
    expect(parsed.sameAs).toEqual(verifiedSocialHrefs())
    expect(script?.textContent).not.toMatch(/instagram|tiktok/i)
  })
})

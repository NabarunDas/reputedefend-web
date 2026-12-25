/** @vitest-environment jsdom */

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { howFaqs, howTimeline } from "./content"
import HowItWorksPage from "./page"
import { HowStart } from "./how-sections"

vi.mock("next/link", () => ({
  default({ href, children }: { href: string; children: React.ReactNode }) {
    return <a href={href}>{children}</a>
  },
}))

vi.mock("./how.module.css", () => ({ default: new Proxy({}, { get: (_target, key) => String(key) }) }))

const pageSource = readFileSync(join(process.cwd(), "app/how-it-works/page.tsx"), "utf8")
const sectionSource = readFileSync(join(process.cwd(), "app/how-it-works/how-sections.tsx"), "utf8")

afterEach(() => {
  cleanup()
})

function faqSchema() {
  const schemas = [...document.querySelectorAll('script[type="application/ld+json"]')].map(
    (node) => JSON.parse(node.textContent || "{}"),
  )
  return schemas.find((item) => item["@type"] === "FAQPage") as {
    mainEntity: Array<{ name: string; acceptedAnswer: { text: string } }>
  }
}

describe("How It Works page semantics", () => {
  it("emits no HowTo structured data while keeping the FAQ schema and visible timeline", () => {
    expect(pageSource).not.toContain("HowToStructuredData")
    expect(pageSource).toContain("FaqStructuredData")
    render(<HowItWorksPage />)
    const types = [...document.querySelectorAll('script[type="application/ld+json"]')].map(
      (node) => (JSON.parse(node.textContent || "{}") as { "@type"?: string })["@type"],
    )
    expect(types).toContain("FAQPage")
    expect(types).not.toContain("HowTo")
    expect(document.body.textContent).not.toContain("HowToStep")
    // The visible process content must survive the schema removal.
    expect(document.body.textContent).toContain(howTimeline.title)
    for (const step of howTimeline.steps) {
      expect(document.body.textContent, step.title).toContain(step.title)
    }
  })

  it("no longer ships a HowTo structured-data component", () => {
    const structuredData = readFileSync(join(process.cwd(), "components/structured-data.tsx"), "utf8")
    expect(structuredData).not.toContain("HowTo")
    expect(structuredData).toContain("export function FaqStructuredData")
  })
})

describe("How It Works Google connection and Guard action", () => {
  it("keeps FAQ structured data matching the visible Google-connection answer", () => {
    expect(pageSource).toContain("questions={howFaqs.map(({ q, a }) => ({ q, a }))}")
    render(<HowItWorksPage />)
    const connect = howFaqs.find((item) => item.q === "Can I connect my Google account?")
    expect(connect?.a).toContain("There is no confirmed date for Google connection")
    const visible = [...document.querySelectorAll("details")].find((item) =>
      item.querySelector("summary")?.textContent?.includes("Can I connect my Google account?"),
    )
    expect(visible?.querySelector("p")?.textContent).toBe(connect?.a)
    expect(faqSchema().mainEntity.find((item) => item.name === "Can I connect my Google account?")?.acceptedAnswer.text).toBe(
      connect?.a,
    )
  })

  it("does not render a Connect Google promotional control", () => {
    render(<HowStart />)
    expect(screen.queryByRole("button", { name: "Connect Google" })).not.toBeInTheDocument()
    expect(sectionSource).not.toMatch(/onClick|oauth|window\.location|fetch\(/i)
    expect(sectionSource).not.toContain('role="status"')
    expect(screen.getByRole("link", { name: "Start your assessment" })).toHaveAttribute("href", "/get-help")
    expect(screen.getByText(/no confirmed date for Google connection/i)).toBeInTheDocument()
  })

  it("does not promote Guard setup from How It Works", () => {
    expect(pageSource).not.toContain("HowGuard")
    render(<HowItWorksPage />)
    expect(screen.queryByRole("link", { name: "Explore Relaunch Guard" })).not.toBeInTheDocument()
    expect(document.querySelectorAll('a[href="/start-monitoring"]')).toHaveLength(0)
  })
})

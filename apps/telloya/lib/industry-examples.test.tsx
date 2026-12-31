/** @vitest-environment jsdom */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { cleanup, render, screen } from "@testing-library/react"
import "@testing-library/jest-dom/vitest"
import { afterEach, describe, expect, it } from "vitest"
import Industries from "@/app/industries/page"
import { homepageContent, industriesContent, personalisedDemoOffer } from "@/lib/content"

afterEach(() => cleanup())

const expected = [
  ["Plumbing", "Leaking kitchen tap", "kitchen tap"],
  ["Heating Engineers", "Heating repair enquiry", "banging when the heating"],
  ["Electricians", "Additional sockets", "extra sockets"],
  ["Garages", "MOT and service enquiry", "due an mot"],
  ["Property Maintenance", "Routine tenant repair", "window latch"],
] as const

describe("industry illustrative examples", () => {
  it("gives each trade a caller line, configurable questions and a business summary", () => {
    expect(industriesContent.industries.map((industry) => industry.name)).toEqual([
      "Plumbing",
      "Heating Engineers",
      "Electricians",
      "Garages",
      "Property Maintenance",
    ])
    for (const [name, title, detail] of expected) {
      const example = industriesContent.industries.find((industry) => industry.name === name)?.example
      expect(example?.title).toBe(title)
      expect(`${example?.caller} ${example?.questions} ${example?.summary}`.toLowerCase()).toContain(detail)
      expect(example?.caller.length).toBeGreaterThan(20)
      expect(example?.questions.length).toBeGreaterThan(20)
      expect(example?.summary.length).toBeGreaterThan(20)
    }
  })

  it("labels the conversations as illustrations and keeps unsupported claims out", () => {
    const spoken = industriesContent.industries
      .map((industry) => `${industry.example.caller} ${industry.example.questions} ${industry.example.summary}`)
      .join(" ")
    expect(industriesContent.exampleNotice).toMatch(/not a real customer conversation or a testimonial/i)
    expect(industriesContent.exampleNotice).toMatch(/configured during setup/i)
    expect(industriesContent.exampleNotice).toMatch(/does not book a visit, send an engineer, diagnose a fault/i)
    expect(spoken).not.toMatch(/testimonial|customers say|% of customers|guaranteed callback|appointment is booked|engineer is on the way/i)
    expect(spoken).not.toMatch(/\bdiagnoses\b|\bdispatches\b|\bbooks an appointment\b/i)
    expect(JSON.stringify(industriesContent.industries)).not.toMatch(/\bfree\b/i)
  })

  it("anchors homepage industry chips to the matching industry headings", () => {
    render(<Industries />)
    for (const industry of homepageContent.audience.industries) {
      const id = industry.href.split("#")[1]
      expect(id).toBeTruthy()
      expect(document.getElementById(id!)).toBeInTheDocument()
    }
  })

  it("keeps the personalised-demo request and the general enquiry after the examples", () => {
    render(<Industries />)
    expect(screen.getByRole("note")).toHaveTextContent(industriesContent.exampleNotice)
    expect(screen.getAllByText("Illustrative example")).toHaveLength(5)
    expect(screen.getAllByText("What the caller says")).toHaveLength(5)
    expect(screen.getAllByText("What Telloya could ask")).toHaveLength(5)
    expect(screen.getAllByText("What the business receives")).toHaveLength(5)
    for (const [, title] of expected) {
      expect(screen.getByRole("heading", { level: 3, name: title })).toBeInTheDocument()
    }
    const demoLinks = screen.getAllByRole("link", { name: personalisedDemoOffer.cta })
    expect(demoLinks.length).toBeGreaterThanOrEqual(5)
    for (const link of demoLinks) {
      expect(link).toHaveAttribute("href", "/enquire?intent=personalised-demo")
    }
    expect(screen.getByRole("link", { name: "Enquire now" })).toHaveAttribute("href", "/enquire")
    expect(screen.getByText("Emergency burst pipe")).toBeInTheDocument()
    expect(screen.getByText("Annual service")).toBeInTheDocument()
    expect(screen.getByText("New installation")).toBeInTheDocument()
    expect(screen.getByText("MOT or service enquiry")).toBeInTheDocument()
    expect(screen.getByText("Caller-reported fault")).toBeInTheDocument()
    expect(screen.getByText("Quote request")).toBeInTheDocument()
    expect(screen.getByText("Planned maintenance")).toBeInTheDocument()
  })

  it("names garages on the homepage and industries page without promising diagnosis or a callback", () => {
    const garage = industriesContent.industries.find((industry) => industry.name === "Garages")
    expect(garage).toBeTruthy()
    expect(homepageContent.audience.industries.map((industry) => industry.name)).toContain("Garages")
    expect(homepageContent.hero.audience).toMatch(/garages/)
    const spoken = `${garage?.example.caller} ${garage?.example.questions} ${garage?.example.summary} ${garage?.scenarios.map((scenario) => scenario.telletoyaHelps).join(" ")}`
    expect(spoken).toMatch(/MOT/)
    expect(spoken).not.toMatch(/diagnoses|safety decision|guaranteed callback|dispatch|book a visit/i)
    expect(industriesContent.hero.lead).toMatch(/UK trades focus/)
    expect(industriesContent.hero.lead).toMatch(/Compatibility is checked/)
    expect(homepageContent.audience.lead).toMatch(/UK tradespeople/)
    expect(`${homepageContent.audience.lead} ${industriesContent.hero.lead}`).not.toMatch(/UK-only|Most UK providers/i)
  })

  it("wraps six homepage industry tiles instead of forcing a five-column row", () => {
    const css = readFileSync(resolve(process.cwd(), "app/homepage.module.css"), "utf8")
    expect(homepageContent.audience.industries).toHaveLength(6)
    expect(css).toMatch(/\.industryGrid \{display:grid; grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/)
    expect(css).not.toMatch(/repeat\(5,minmax\(0,1fr\)\)/)
    expect(css).toMatch(/@media \(max-width:520px\)[\s\S]*\.industryGrid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/)
    expect(css).toMatch(/\.industryName \{min-width:0; flex:1 1 auto; overflow-wrap:break-word; hyphens:auto;/)
  })
})

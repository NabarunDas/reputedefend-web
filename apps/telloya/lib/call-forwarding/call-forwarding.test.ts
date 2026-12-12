import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { callForwardingLanding } from "./landing"
import { providerGuides } from "./providers"
import { TELLOYA_NUMBER_PLACEHOLDER } from "./types"
import {
  compatibilityLabels,
  filterDirectoryCards,
  getProviderGuide,
  listDirectoryCards,
  listSitemapPaths,
  showSupportCtaProminently,
} from "./catalogue"
import { providerMarks } from "./marks"

describe("Call forwarding catalogue", () => {
  it("keeps unique slugs, titles and descriptions", () => {
    const slugs = providerGuides.map((guide) => guide.slug)
    const titles = providerGuides.map((guide) => guide.seoTitle)
    const descriptions = providerGuides.map((guide) => guide.seoDescription)
    expect(new Set(slugs).size).toBe(slugs.length)
    expect(new Set(titles).size).toBe(titles.length)
    expect(new Set(descriptions).size).toBe(descriptions.length)
    for (const guide of providerGuides) {
      expect(guide.seoDescription.length).toBeGreaterThan(40)
      expect(guide.actions).toHaveLength(4)
      expect(guide.actions.map((action) => action.kind)).toEqual(["unanswered", "busy", "unreachable", "all"])
    }
  })

  it("does not invent keypad codes for unverified or unpublished actions", () => {
    for (const guide of providerGuides) {
      for (const action of guide.actions) {
        if (action.confirmationRequired || guide.compatibility === "unverified") {
          if (action.activate) {
            expect(action.confirmationRequired).toBe(true)
          }
        }
        if (!action.activate) {
          expect(action.confirmationRequired).toBe(true)
        }
      }
    }
  })

  it("does not assume MVNOs inherit host-network codes", () => {
    const giffgaff = getProviderGuide("giffgaff")
    const tesco = getProviderGuide("tesco-mobile")
    const voxi = getProviderGuide("voxi")
    expect(giffgaff?.hostNetwork).toBe("O2")
    expect(giffgaff?.actions.every((action) => action.activate === null)).toBe(true)
    expect(tesco?.compatibility).toBe("restricted")
    expect(tesco?.tariffs.find((item) => item.name === "Pay monthly")?.compatibility).toBe("unsupported")
    expect(voxi?.actions.every((action) => action.activate === null)).toBe(true)
  })

  it("records official Vodafone PAYG and Tesco pay-monthly restrictions", () => {
    const vodafone = getProviderGuide("vodafone")
    expect(vodafone?.compatibility).toBe("restricted")
    expect(vodafone?.tariffs.find((item) => item.name === "Pay as you go")?.compatibility).toBe("unsupported")
    expect(vodafone?.unsupportedGuidance).toMatch(/iPhone or Android forwarding menus/i)
  })

  it("never publishes internal demonstration numbers", () => {
    const blob = JSON.stringify(providerGuides)
    expect(blob).not.toMatch(/\+447\d{9}/)
    expect(blob).toContain(TELLOYA_NUMBER_PLACEHOLDER)
    expect(blob.toLowerCase()).not.toContain("twilio")
    expect(blob.toLowerCase()).not.toContain("asterisk")
    expect(blob.toLowerCase()).not.toContain("sip")
  })

  it("filters the directory without dropping crawlable cards from the data set", () => {
    const cards = listDirectoryCards()
    expect(filterDirectoryCards(cards, { query: "bt", category: "landline" }).map((item) => item.slug)).toContain("bt-digital-voice")
    expect(filterDirectoryCards(cards, { query: "ee" }).map((item) => item.slug)).toContain("ee")
    expect(filterDirectoryCards(cards, { query: "ee" }).map((item) => item.slug)).not.toContain("three")
    expect(filterDirectoryCards(cards, { query: "orange", includeLegacy: false })).toEqual([])
    expect(filterDirectoryCards(cards, { query: "orange", includeLegacy: true }).map((item) => item.slug)).toEqual(["orange"])
    expect(listSitemapPaths()).toContain("/call-forwarding/ee")
    expect(listSitemapPaths()[0]).toBe("/call-forwarding")
  })

  it("gives every published provider an original directory mark", () => {
    for (const guide of providerGuides) {
      expect(providerMarks[guide.slug]).toBeDefined()
      expect(providerMarks[guide.slug].initials.length).toBeGreaterThan(0)
      expect(providerMarks[guide.slug].background).toMatch(/^#/)
    }
  })

  it("marks restricted and unsupported guides for a prominent support CTA", () => {
    expect(showSupportCtaProminently({ compatibility: "restricted" })).toBe(true)
    expect(showSupportCtaProminently({ compatibility: "unsupported" })).toBe(true)
    expect(showSupportCtaProminently({ compatibility: "supported" })).toBe(false)
    expect(showSupportCtaProminently({ compatibility: "unverified" })).toBe(false)
  })
})

describe("Call forwarding support CTA", () => {
  it("uses the approved enquiry journey copy without promising a live alternative product", () => {
    const { supportCta } = callForwardingLanding
    expect(supportCta.heading).toBe("Unable to forward your calls? We can help.")
    expect(supportCta.cta).toBe("Talk to our team")
    expect(supportCta.href).toBe("/enquire")
    expect(supportCta.description).toMatch(/alternative telephone connection options/)
    expect(supportCta.note).toBe("Alternative connection options are subject to availability and compatibility.")
    expect(`${supportCta.heading} ${supportCta.description} ${supportCta.note}`.toLowerCase()).not.toMatch(/twilio|asterisk|\bsip\b|currently available/)
  })
})

describe("Call forwarding pages", () => {
  it("does not auto-dial copied codes", () => {
    const copySource = readFileSync(resolve(process.cwd(), "app/call-forwarding/copy-code.tsx"), "utf8")
    expect(copySource).not.toContain("tel:")
    expect(copySource).toContain("navigator.clipboard.writeText")
  })

  it("renders the support CTA on the landing page and provider template", () => {
    const landing = readFileSync(resolve(process.cwd(), "app/call-forwarding/page.tsx"), "utf8")
    const provider = readFileSync(resolve(process.cwd(), "app/call-forwarding/[provider]/page.tsx"), "utf8")
    expect(landing).toContain("CallForwardingSupportCta")
    expect(landing).toContain('prominence="prominent"')
    expect(provider).toContain("CallForwardingSupportCta")
    expect(provider).toContain("showSupportCtaProminently")
    expect(compatibilityLabels.unverified).toBe("Confirmation required")
  })
})

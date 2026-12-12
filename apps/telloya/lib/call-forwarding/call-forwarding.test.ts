import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { callForwardingLanding } from "./landing"
import { providerGuides } from "./providers"
import { TELLOYA_NUMBER_PLACEHOLDER, VODAFONE_NATIONAL_PLACEHOLDER } from "./types"
import { CANCEL_ALL_GSM } from "./codes"
import {
  compatibilityLabels,
  filterDirectoryCards,
  getProviderGuide,
  listDirectoryCards,
  listSitemapPaths,
  showSupportCtaProminently,
} from "./catalogue"
import { getProviderIdentity, providerIdentities } from "./identity"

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
    const unanswered = vodafone?.actions.find((action) => action.kind === "unanswered")
    expect(unanswered?.activate).toBe(`**61*+44${VODAFONE_NATIONAL_PLACEHOLDER}#`)
    expect(unanswered?.activate).not.toBe(`**61*+44${TELLOYA_NUMBER_PLACEHOLDER}#`)
    expect(unanswered?.appliesTo).toMatch(/Pay monthly only/i)
  })

  it("treats EE PAYG as unsupported and does not promote voicemail 222 as Telloya proof", () => {
    const ee = getProviderGuide("ee")
    expect(ee?.compatibility).toBe("restricted")
    expect(ee?.tariffs.find((item) => item.name === "Pay as you go")?.compatibility).toBe("unsupported")
    expect(ee?.tariffs.find((item) => item.name === "Pay monthly")?.compatibility).toBe("supported")
    expect(ee?.actions.every((action) => action.confirmationRequired)).toBe(true)
    expect(ee?.actions[0]?.appliesTo).toMatch(/Not PAYG/i)
    expect(ee?.sources.some((source) => source.kind === "staff-forum" && source.url.includes("td-p/1356584") && source.published === "2024-02-13" && source.reviewed === "2026-12-12")).toBe(true)
    expect(ee?.restoration).toMatch(/##61#/)
    expect(ee?.restoration).toMatch(/exceptional|last resort|unless you intend/i)
    expect(ee?.restoration).not.toMatch(new RegExp(`^${CANCEL_ALL_GSM}`))
  })

  it("does not treat O2 voicemail 901 device-guide codes as verified Telloya destination support", () => {
    const o2 = getProviderGuide("o2")
    expect(o2?.compatibility).toBe("unverified")
    expect(o2?.tariffs.every((tariff) => tariff.compatibility === "unverified")).toBe(true)
    expect(o2?.actions.every((action) => action.activate === null && action.confirmationRequired)).toBe(true)
    expect(o2?.intro).toMatch(/voicemail 901/)
    expect(JSON.stringify(o2?.actions)).not.toMatch(/\*\*61\*YOUR TELLOYA NUMBER#/)
  })

  it("keeps SMARTY on its official single-star forms", () => {
    const smarty = getProviderGuide("smarty")
    expect(smarty?.compatibility).toBe("supported")
    expect(smarty?.actions.find((action) => action.kind === "unanswered")?.activate).toBe(`*61*${TELLOYA_NUMBER_PLACEHOLDER}*20#`)
    expect(smarty?.actions.find((action) => action.kind === "unanswered")?.activate).not.toMatch(/^\*\*61/)
  })

  it("shows tariff applicability beside every copyable code on restricted guides", () => {
    for (const guide of providerGuides) {
      if (guide.compatibility !== "restricted") continue
      for (const action of guide.actions) {
        if (action.activate) {
          expect(action.appliesTo, `${guide.slug} ${action.kind}`).toBeTruthy()
        }
      }
    }
  })

  it("treats blanket GSM reset as exceptional and does not treat one voicemail code as a full restore", () => {
    const safety = callForwardingLanding.safety.points.join(" ")
    expect(safety).toMatch(/write down the current divert status/i)
    expect(safety).toMatch(/exceptional last resort/i)
    expect(safety).toMatch(/does not restore a previous mix/i)
    const vodafone = getProviderGuide("vodafone")
    expect(vodafone?.restoration).toMatch(/##61#/)
    expect(vodafone?.restoration).toMatch(/exceptional last resort/)
    expect(vodafone?.restoration).toMatch(/does not restore a previous mix/i)
    expect(vodafone?.setupSteps.join(" ")).not.toMatch(/Cancel all diverts with ##002#/)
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
    expect(filterDirectoryCards(cards, { query: "orange" })).toEqual([])
    expect(filterDirectoryCards(cards, { query: "orange", includeLegacy: false })).toEqual([])
    expect(filterDirectoryCards(cards, { query: "orange", includeLegacy: true }).map((item) => item.slug)).toEqual(["orange"])
    expect(listSitemapPaths()).toContain("/call-forwarding/ee")
    expect(listSitemapPaths()[0]).toBe("/call-forwarding")
  })

  it("gives every published provider a documented logo or a name-card", () => {
    const slugs = providerGuides.map((guide) => guide.slug)
    expect(providerIdentities.map((item) => item.slug)).toEqual(slugs)
    const publicRoot = resolve(process.cwd(), "public")
    for (const guide of providerGuides) {
      const identity = getProviderIdentity(guide.slug)
      if (identity.kind === "logo") {
        expect(identity.src).toMatch(/^\/call-forwarding\/providers\/.+\.svg$/)
        expect(identity.provenance?.sourceUrl).toMatch(/^https:\/\//)
        expect(identity.provenance?.copyright.length).toBeGreaterThan(8)
        expect(existsSync(resolve(publicRoot, identity.src!.slice(1)))).toBe(true)
      } else {
        expect(identity.src).toBeUndefined()
      }
    }
    expect(getProviderIdentity("iphone").kind).toBe("name-card")
    expect(getProviderIdentity("ee").kind).toBe("logo")
    expect(getProviderIdentity("constructor").kind).toBe("name-card")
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

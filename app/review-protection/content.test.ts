import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  reviewFaqs,
  reviewGuides,
  reviewHelpHref,
  reviewHero,
  reviewJudgement,
  reviewModels,
  reviewPricing,
  reviewRoutes,
  reviewSeo,
  reviewTrustStrip,
} from "./content"
import { pricingGroups } from "@/lib/pricing"
import { resourceCategoryHubs } from "@/lib/resource-category-links"
import { getPublishedResources, resourcePath } from "@/lib/resources"

const pageSource = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8")

const copy = JSON.stringify({
  reviewFaqs,
  reviewHero,
  reviewJudgement,
  reviewModels,
  reviewPricing,
  reviewRoutes,
  reviewSeo,
})

describe("Review Protection page copy", () => {
  it("keeps the review hero, intake route and support line", () => {
    expect(reviewHero.eyebrow).toBe("Google Review Protection")
    expect(reviewHero.titleLines).toEqual([
      "Google Review Removal Support",
      "for Fake or Policy-Violating Reviews",
    ])
    // The lead must keep Google as the decision-maker directly under the H1.
    expect(reviewHero.lead).toBe(
      "Google makes the final removal decision. ProfileRelaunch assesses whether the review may breach Google's policies and helps prepare the appropriate challenge, report or professional response.",
    )
    expect(reviewHero.primaryCta).toBe("Start your assessment")
    expect(reviewHero.primaryHref).toBe("/get-help?service=review")
    expect(reviewHelpHref).toBe("/get-help?service=review")
    expect(reviewHero.secondaryHref).toBe("/pricing")
    expect(reviewHero.supportLine.toLowerCase()).toContain("challenge or response")
  })

  it("locks Guided Review £59 and Managed Review £149 with £0 today", () => {
    const guided = pricingGroups[1].items[0]
    const managed = pricingGroups[1].items[1]
    expect(reviewModels.guided.price).toBe("£59")
    expect(reviewModels.guided.price).toBe(guided.price)
    expect(reviewModels.guided.line).toBe("We prepare it. You submit it.")
    expect(reviewModels.managed.price).toBe("£149")
    expect(reviewModels.managed.price).toBe(managed.price)
    expect(reviewModels.managed.today).toBe("£0 today")
    expect(reviewModels.guided.cta).toBe("Start Guided Review assessment")
    expect(reviewModels.managed.cta).toBe("Start Managed Review assessment")
    expect(reviewModels.managed.line).toBe("You authorise us. We manage the case.")
    expect(reviewModels.managed.copy).toContain("agreed review case work")
    expect(reviewModels.managed.copy).toContain("defined successful removal outcome")
    expect(reviewPricing.items[0].figure).toBe("£59")
    expect(reviewPricing.items[1].figure).toBe("£0 today")
    expect(copy).not.toContain("£399")
    expect(copy.toLowerCase()).not.toMatch(/was £|save £|crossed/)
  })

  it("distinguishes genuine negatives from policy issues and does not promise removal", () => {
    expect(reviewJudgement.title).toBe("Negative is not the same as policy-breaching.")
    expect(reviewRoutes.challenge.kicker.toLowerCase()).toContain("challenge")
    expect(reviewRoutes.response.kicker.toLowerCase()).toContain("professional response")
    expect(copy.toLowerCase()).not.toMatch(/guaranteed removal|100% success|google partner/)
    expect(JSON.stringify(reviewFaqs).toLowerCase()).toContain("google decides")
    expect(reviewFaqs.some((item) => item.q.includes("guarantee review removal"))).toBe(true)
    expect(reviewTrustStrip).toContain("Pricing")
  })

  it("links the review page to published guides and the Google Reviews hub", () => {
    expect(reviewGuides.title).toBe("Understand the review before you challenge it")
    expect(reviewGuides.links).toEqual([
      { label: "Can a Google review be removed?", href: "/resources/can-a-google-review-be-removed" },
      {
        label: "Fake review or genuine negative feedback?",
        href: "/resources/fake-google-review-or-genuine-negative-feedback",
      },
      {
        label: "Google rejected my review report — what next?",
        href: "/resources/google-rejected-my-review-report",
      },
      { label: "Google review bombing", href: "/resources/google-review-bombing" },
      { label: "Google review extortion", href: "/resources/google-review-extortion" },
    ])
    expect(reviewGuides.hubLabel).toBe("Browse all Google Review guides")
    expect(reviewGuides.hubHref).toBe(resourceCategoryHubs["reviews-reputation"])
    const published = new Set(getPublishedResources().map((resource) => resourcePath(resource.slug)))
    for (const link of reviewGuides.links) {
      expect(published, link.href).toContain(link.href)
    }
    expect(pageSource).toMatch(/<ReviewGuides \/>\s*<ReviewFaq \/>/)
  })

  it("keeps Review Protection SEO geographically neutral", () => {
    expect(reviewSeo.titlePage).toBe("Google Review Removal & Challenge Support")
    expect(reviewSeo.description.toLowerCase()).toContain("google review removal")
    expect(reviewSeo.description.toLowerCase()).toContain("challenge")
    expect(reviewSeo.description.toLowerCase()).toMatch(/suspicious|policy/)
    expect(copy.toLowerCase()).not.toMatch(/uk businesses|uk-only|uk google review/)
    expect(reviewSeo.description.toLowerCase()).not.toMatch(/uk businesses|uk-only/)
  })
})

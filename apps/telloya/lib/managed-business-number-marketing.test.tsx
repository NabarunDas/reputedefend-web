/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import "@testing-library/jest-dom/vitest"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  notFound: () => {
    throw new Error("NOT_FOUND")
  },
}))

vi.mock("@/lib/managed-business-number", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/managed-business-number")>()
  return {
    ...actual,
    telloyaManagedBusinessNumberEnabled: vi.fn(() => false),
  }
})

import HomePage from "@/app/page"
import HowItWorksPage from "@/app/how-it-works/page"
import PricingPage from "@/app/pricing/page"
import IndustriesPage from "@/app/industries/page"
import BusinessNumberPage from "@/app/business-number/page"
import CallForwardingHelpCentre from "@/app/call-forwarding/page"
import CallForwardingProviderPage from "@/app/call-forwarding/[provider]/page"
import { Footer } from "@/components/footer"
import { homepageContent, howItWorksContent, industriesContent, pricingContent } from "@/lib/content"
import { telloyaManagedBusinessNumberEnabled } from "@/lib/managed-business-number"
import {
  businessNumberRobots,
  closedIndexingRobots,
  homepageFaqQuestions,
  homepageHeroCompatibility,
  homepageHowItWorksSteps,
  homepagePlansLead,
  howItWorksJourneySteps,
  howItWorksSeoDescription,
  openIndexingRobots,
  pricingFaqQuestions,
  pricingSeoDescription,
} from "@/lib/managed-marketing"
import { callForwardingLanding } from "@/lib/call-forwarding"
import { formatGbpPrice, managedBusinessNumberAddon } from "@/lib/pricing"
import { managedBusinessNumberFreephoneCopy } from "@/lib/managed-business-number"
import { telloyaSitemapDocument } from "@/app/sitemap"

const enabled = vi.mocked(telloyaManagedBusinessNumberEnabled)
const managedPoint =
  "Telloya can also discuss a dedicated managed business number that rings your existing mobile first, without call forwarding."

afterEach(() => {
  cleanup()
})

beforeEach(() => {
  enabled.mockReturnValue(false)
})

function hrefs() {
  return screen.getAllByRole("link").map((link) => link.getAttribute("href"))
}

describe("Managed Business Number marketing flag", () => {
  it("keeps the forwarding-only homepage when the flag is off", () => {
    render(<HomePage />)
    expect(screen.getByText(homepageContent.hero.compatibility)).toBeInTheDocument()
    expect(screen.queryByText(/or ask about a dedicated business number/)).not.toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Missed call forwarded to Telloya" })).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: homepageContent.plans.managedNumber.name })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: homepageContent.plans.managedNumber.cta })).not.toBeInTheDocument()
    expect(screen.queryByText(/What if my mobile network doesn't support call forwarding/i)).not.toBeInTheDocument()
    expect(screen.getByText(homepageContent.faq.questions.find((item) => item.q === "Do I need to change my phone number?")!.a)).toBeInTheDocument()
    expect(hrefs().includes("/business-number")).toBe(false)
    expect(screen.queryByRole("heading", { name: "No call forwarding? No problem." })).not.toBeInTheDocument()
    expect(screen.queryByText(/0800/)).not.toBeInTheDocument()
  })

  it("shows the pricing card, FAQ link and both connection options when the flag is on", () => {
    enabled.mockReturnValue(true)
    render(<HomePage />)

    expect(screen.getByText(homepageContent.hero.compatibilityWithManaged)).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Telloya receives the unanswered call" })).toBeInTheDocument()
    expect(screen.getByText(homepageContent.plans.leadWithManaged)).toBeInTheDocument()

    const plans = screen.getByRole("region", { name: /four plans/i })
    const articles = within(plans).getAllByRole("article")
    expect(articles.map((card) => within(card).getByRole("heading").textContent)).toEqual([
      "Basic",
      "Growth",
      "Pro",
      "Custom",
      homepageContent.plans.managedNumber.name,
    ])
    const managedCard = articles[4]
    expect(within(managedCard).getByText(homepageContent.plans.managedNumber.price)).toBeInTheDocument()
    expect(within(managedCard).getByText("/month additional")).toBeInTheDocument()
    expect(within(managedCard).getByText("Optional add-on")).toBeInTheDocument()
    expect(within(managedCard).getByRole("link", { name: homepageContent.plans.managedNumber.cta })).toHaveAttribute("href", "/business-number")
    expect(within(plans).getByRole("heading", { name: "Relaunch Guard" })).toBeInTheDocument()

    const question = screen.getByText(/What if my mobile network doesn't support call forwarding/)
    const details = question.closest("details")
    expect(details).not.toBeNull()
    fireEvent.click(question)
    expect(within(details as HTMLElement).getByText(homepageContent.faq.managedNetworkQuestion.a)).toBeInTheDocument()
    expect(homepageContent.faq.managedNetworkQuestion.a).toContain(
      formatGbpPrice(managedBusinessNumberAddon.monthlyPriceGbp),
    )
    expect(homepageContent.faq.managedNetworkQuestion.a).toMatch(/subject to your AI receptionist allowance/)
    expect(within(details as HTMLElement).getByRole("link", { name: "Explore Managed Business Number" })).toHaveAttribute("href", "/business-number")
    expect(screen.getByText(homepageContent.faq.managedPhoneNumberAnswer)).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "No call forwarding? No problem." })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Keep your existing number" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Dedicated UK business number" })).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Want a professional business number?" })).not.toBeInTheDocument()
    expect(screen.getAllByRole("link", { name: homepageContent.connectionChoice.cta }).some((link) => link.getAttribute("href") === "/business-number")).toBe(true)
    expect(screen.getByRole("link", { name: homepageContent.connectionChoice.enquireCta })).toHaveAttribute("href", "/enquire?connection=managed")
    expect(`${homepageContent.connectionChoice.priceLead} ${homepageContent.connectionChoice.priceAmount}`).toBe(homepageContent.connectionChoice.price)
    expect(homepageContent.connectionChoice.options).toHaveLength(2)
    expect(homepageContent.connectionChoice.options[1]?.text).toMatch(/1,000 eligible UK mobile routing minutes/)
    expect(homepageContent.connectionChoice.options[1]?.text).toMatch(/You advertise the new number; callers must dial it/)
    expect(screen.queryByText(/0800/)).not.toBeInTheDocument()
  })

  it("hides Managed Business Number pricing FAQs unless the flag is on", () => {
    render(<PricingPage />)
    expect(screen.queryByRole("heading", { name: "Is Managed Business Number included in my plan?" })).not.toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "What happens when my mobile routing minutes run out?" })).not.toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: managedBusinessNumberAddon.name })).not.toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "What happens if I exceed my AI receptionist minutes?" })).toBeInTheDocument()

    cleanup()
    enabled.mockReturnValue(true)
    render(<PricingPage />)
    expect(screen.getByRole("heading", { name: "Is Managed Business Number included in my plan?" })).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`${formatGbpPrice(managedBusinessNumberAddon.monthlyPriceGbp)} per month with Basic, Growth or Pro`))).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "What happens when my mobile routing minutes run out?" })).toBeInTheDocument()
    expect(screen.getAllByText(/There are no additional mobile routing overage charges/).length).toBeGreaterThan(0)
    expect(screen.getByRole("link", { name: /Learn more about Managed Business Number/i })).toHaveAttribute("href", "/business-number")
    expect(screen.getByRole("link", { name: pricingContent.managedNumber.enquireCta })).toHaveAttribute("href", "/enquire?connection=managed")
    expect(screen.getByText(pricingContent.managedNumber.freephone)).toBeInTheDocument()
    expect(pricingContent.managedNumber.freephone).toMatch(/0800/)
    expect(pricingContent.managedNumber.freephone).toMatch(/individual quote/)
    expect(pricingContent.managedNumber.freephone).not.toMatch(/\bis live\b|available now/i)
  })

  it("restores the forwarding-only How It Works journey when the flag is off", () => {
    render(<HowItWorksPage />)
    expect(screen.getByRole("heading", { name: "Missed call forwarding activates" })).toBeInTheDocument()
    expect(screen.getByText(howItWorksContent.setup.lead)).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Check provider compatibility" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Configure forwarding rules" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Test the service" })).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Existing number" })).not.toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Dedicated business number" })).not.toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: homepageContent.connectionChoice.title })).not.toBeInTheDocument()
    expect(howItWorksSeoDescription(false)).toBe(howItWorksContent.seo.description)
    expect(howItWorksSeoDescription(true)).toBe(howItWorksContent.seo.descriptionWithManaged)
  })

  it("distinguishes both connection methods in How It Works setup when the flag is on", () => {
    enabled.mockReturnValue(true)
    render(<HowItWorksPage />)
    expect(screen.getByText(howItWorksContent.setup.withManaged.lead)).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Existing number" })).toBeInTheDocument()
    expect(screen.getByText(/check whether your telephone provider supports unanswered-call forwarding/i)).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Dedicated business number" })).toBeInTheDocument()
    expect(screen.getByText(/Telloya arranges a dedicated UK business number that rings the mobile you already use first/)).toBeInTheDocument()
    expect(screen.getByText(/You do not need to configure call forwarding/)).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Test the agreed connection" })).toBeInTheDocument()
    expect(screen.getByText(/Whichever method you agree, a test call can be arranged/)).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Configure forwarding rules" })).not.toBeInTheDocument()
  })

  it("keeps the footer, sitemap and call-forwarding landing free of a disabled Business Number page", () => {
    render(<Footer />)
    expect(screen.queryByRole("link", { name: "Business Number" })).not.toBeInTheDocument()
    expect(telloyaSitemapDocument(true, false).map((entry) => entry.url).join(" ")).not.toContain("/business-number")
    cleanup()

    render(<CallForwardingHelpCentre />)
    expect(screen.queryByText(managedPoint)).not.toBeInTheDocument()
    cleanup()

    enabled.mockReturnValue(true)
    render(<Footer />)
    expect(screen.getByRole("link", { name: "Business Number" })).toHaveAttribute("href", "/business-number")
    expect(telloyaSitemapDocument(true, true).some((entry) => String(entry.url).endsWith("/business-number"))).toBe(true)
    cleanup()

    render(<CallForwardingHelpCentre />)
    expect(screen.getByText(managedPoint)).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: callForwardingLanding.managedAlternative.heading })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: callForwardingLanding.managedAlternative.cta })).toHaveAttribute("href", "/business-number")
    expect(screen.getByRole("link", { name: callForwardingLanding.managedAlternative.enquireCta })).toHaveAttribute("href", "/enquire?connection=managed")
  })

  it("presents the industries business-number callout only when the flag is on", () => {
    const { unmount } = render(<IndustriesPage />)
    expect(screen.queryByRole("heading", { name: industriesContent.businessNumber.title })).not.toBeInTheDocument()
    unmount()
    enabled.mockReturnValue(true)
    render(<IndustriesPage />)
    expect(screen.getByRole("heading", { name: industriesContent.businessNumber.title })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: industriesContent.businessNumber.cta })).toHaveAttribute("href", "/business-number")
    expect(screen.getByRole("heading", { name: "Plumbing" })).toBeInTheDocument()
  })

  it("shows the dedicated-number alternative on restricted provider guides when the flag is on", async () => {
    enabled.mockReturnValue(true)
    render(await CallForwardingProviderPage({ params: Promise.resolve({ provider: "tesco-mobile" }) }))
    expect(screen.getByRole("heading", { name: callForwardingLanding.managedAlternative.heading })).toBeInTheDocument()
    expect(screen.getByText(callForwardingLanding.managedAlternative.body)).toBeInTheDocument()
    expect(screen.getByText(/Optional add-on: £9\.99\/month additional/)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: callForwardingLanding.managedAlternative.cta })).toHaveAttribute("href", "/business-number")
    expect(screen.getByRole("link", { name: callForwardingLanding.managedAlternative.enquireCta })).toHaveAttribute("href", "/enquire?connection=managed")
    expect(screen.getByText(callForwardingLanding.managedAlternative.note)).toBeInTheDocument()
  })

  it("keeps the standard support CTA on supported provider guides", async () => {
    enabled.mockReturnValue(true)
    render(await CallForwardingProviderPage({ params: Promise.resolve({ provider: "eight-x-eight" }) }))
    expect(screen.getByRole("heading", { name: callForwardingLanding.supportCta.heading })).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: callForwardingLanding.managedAlternative.heading })).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: callForwardingLanding.supportCta.cta })).toHaveAttribute("href", "/enquire")
  })
})

describe("Managed Business Number presentation helpers", () => {
  it("does not duplicate catalogue prices", () => {
    expect(homepageContent.plans.managedNumber.price).toBe(formatGbpPrice(managedBusinessNumberAddon.monthlyPriceGbp))
    expect(homepageContent.plans.managedNumber.features.join(" ")).toContain(
      managedBusinessNumberAddon.routingMinutesPerPeriod.toLocaleString("en-GB"),
    )
    expect(homepageFaqQuestions(false).some((item) => item.href === "/business-number")).toBe(false)
    expect(homepageFaqQuestions(true).find((item) => item.q.startsWith("What if my mobile network"))?.href).toBe("/business-number")
    expect(homepageHeroCompatibility(false)).toBe(homepageContent.hero.compatibility)
    expect(homepageHowItWorksSteps(false)[1]?.title).toBe("Missed call forwarded to Telloya")
    expect(homepageHowItWorksSteps(true)[1]?.title).toBe("Telloya receives the unanswered call")
    expect(homepagePlansLead(false)).toContain("Optional Relaunch Guard is priced separately")
    expect(howItWorksJourneySteps(false)[1]?.title).toBe("Missed call forwarding activates")
    expect(pricingFaqQuestions(false).map((item) => item.q)).not.toContain("Is Managed Business Number included in my plan?")
    expect(pricingFaqQuestions(true).map((item) => item.q)).toContain("What happens when my mobile routing minutes run out?")
    expect(pricingContent.overage.lead).toMatch(/£0.25 per minute/)
    expect(pricingSeoDescription(false)).toBe(pricingContent.seo.description)
    expect(pricingSeoDescription(true)).toBe(pricingContent.seo.descriptionWithManaged)
    expect(businessNumberRobots(false, true)).toEqual(closedIndexingRobots)
    expect(businessNumberRobots(true, false)).toEqual(closedIndexingRobots)
    expect(businessNumberRobots(true, true)).toEqual(openIndexingRobots)
  })
})

describe("0800 freephone enquiry-only wording", () => {
  it("stays off the homepage and appears on the managed-number page when the flag is on", () => {
    enabled.mockReturnValue(true)
    render(<BusinessNumberPage />)
    expect(screen.getAllByText(managedBusinessNumberFreephoneCopy.question).length).toBeGreaterThan(0)
    expect(screen.getAllByText(new RegExp(managedBusinessNumberFreephoneCopy.invitation)).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/not included in the £9\.99 Managed Business Number add-on/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/available now/i)).not.toBeInTheDocument()
    expect(screen.getAllByRole("link", { name: /Ask about a business number/i }).every((link) => link.getAttribute("href") === "/enquire?connection=managed")).toBe(true)
  })
})

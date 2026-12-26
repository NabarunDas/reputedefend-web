import { describe, expect, it } from "vitest"
import {
  guardClose,
  guardCoverage,
  guardFaqTitle,
  guardFaqs,
  guardHero,
  guardIncluded,
  guardIntervention,
  guardSchedule,
  guardSeo,
  guardSetup,
} from "./content"
import { guardOffer, guardPrice } from "@/lib/guard-offer"

describe("Relaunch Guard sales copy", () => {
  it("uses the shared price and canonical metadata", () => {
    expect(guardSeo.titlePage).toBe("Google Business Profile Monitoring | Relaunch Guard")
    expect(guardSeo.canonical).toBe("/relaunch-guard")
    expect(guardHero.title).toBe("Google Business Profile monitoring is not currently available")
    expect(guardHero.price).toBe(`${guardPrice} per month, per location`)
    expect(guardHero.priceLabel).toBe("Listed price when monitoring is active")
    expect(guardIncluded.followUp).toContain(`${guardPrice} per month`)
  })

  it("describes twice-daily UK-time checks carried out manually", () => {
    expect(guardOffer.checksPerDay).toBe(2)
    expect(guardOffer.timezone).toBe("Europe/London")
    expect(guardOffer.deliveryMethod).toBe("manual")
    expect(guardHero.lead).toContain("twice-daily")
    expect(guardSchedule.body).toContain("each morning and evening, UK time")
    expect(guardSchedule.body).toContain("weekends and bank holidays")
    expect(guardSchedule.body).toContain("carried out manually")
    expect(guardCoverage.cards).toHaveLength(3)
  })

  it("keeps setup request, payment and activation as separate steps", () => {
    expect(guardSetup.id).toBe("how-monitoring-works")
    expect(guardSetup.title).toContain("when it is offered")
    expect(guardSetup.steps[3]?.title).toBe("Confirm payment and start")
    expect(guardSetup.steps[3]?.text).toContain("you complete payment")
    expect(guardSetup.steps[3]?.text).toContain("confirm when your monitoring starts")
    const payFaq = guardFaqs.find((item) => item.q === "When do I pay?")
    expect(payFaq?.a[0]).toContain("does not take payment or activate monitoring")
    expect(payFaq?.a[0]).toContain("New online setup is not currently available")
  })

  it("keeps existing Guard terms without offering new-customer discounts or 30-day periods", () => {
    expect(guardIntervention.benefitTitle).toBe("Existing paid-member terms")
    expect(guardIntervention.benefitBody).toContain("New customers cannot claim a monitoring discount")
    expect(guardIntervention.benefitBody).toContain(`${guardOffer.managedDiscountPercent}%`)
    expect(guardIntervention.disclosure[0]).toContain("paid Guard monitoring is active")
    expect(guardIncluded.body).toContain(`${guardOffer.includedRecoveryDays}-day monitoring period`)
    expect(guardIncluded.body).toContain("New customers cannot start")
    expect(guardIncluded.supporting).toContain("not an offer to new customers")
    expect(guardIncluded.followUp).toContain("is not started automatically")
  })

  it("keeps the closing assessment route and recovery/review links", () => {
    expect(guardFaqTitle).toBe("If you already have Guard")
    expect(guardClose.assessmentHref).toBe("/get-help")
    expect(guardIntervention.links).toEqual([
      { label: "Profile Recovery", href: "/business-profile-recovery" },
      { label: "Review Protection", href: "/review-protection" },
    ])
    const cancelFaq = guardFaqs.find((item) => item.q === "How do I cancel?")
    expect(cancelFaq).toMatchObject({ contactLink: true })
    const automatedFaq = guardFaqs.find((item) => item.q === "Is monitoring automated?")
    expect(automatedFaq?.a[0]).toContain("When monitoring is active")
    expect(automatedFaq?.a[0]).toContain("carries out the checks manually")
    const priceChangeFaq = guardFaqs.find((item) => item.q === "Can my monthly price change?")
    expect(priceChangeFaq?.a[0]).toContain("at least 30 days")
    expect(priceChangeFaq?.a[0]).toContain("accept the change before charging the higher price")
    expect(priceChangeFaq?.a[0]).toContain("subscription ends before that renewal")
    expect(guardFaqs.some((item) => item.q.includes("introductory"))).toBe(false)
  })
})

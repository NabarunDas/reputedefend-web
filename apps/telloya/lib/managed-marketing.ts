/**
 * Public marketing presentation for Managed Business Number.
 * Fail-closed: absent or invalid flags keep the forwarding-only journey.
 */
import {
  homepageContent,
  howItWorksContent,
  pricingContent,
} from "./content"
import { telloyaManagedBusinessNumberEnabled } from "./managed-business-number"

export type MarketingFaqItem = {
  q: string
  a: string
  href?: string
  cta?: string
}

export function homepageHeroCompatibility(
  enabled = telloyaManagedBusinessNumberEnabled(),
): string {
  return enabled ? homepageContent.hero.compatibilityWithManaged : homepageContent.hero.compatibility
}

export function homepageHowItWorksSteps(
  enabled = telloyaManagedBusinessNumberEnabled(),
) {
  if (!enabled) return homepageContent.howItWorks.steps
  return homepageContent.howItWorks.steps.map((step) =>
    step.number === homepageContent.howItWorks.managedStep.number
      ? homepageContent.howItWorks.managedStep
      : step,
  )
}

export function homepagePlansLead(
  enabled = telloyaManagedBusinessNumberEnabled(),
): string {
  return enabled ? homepageContent.plans.leadWithManaged : homepageContent.plans.lead
}

export function homepageFaqQuestions(
  enabled = telloyaManagedBusinessNumberEnabled(),
): MarketingFaqItem[] {
  const questions: MarketingFaqItem[] = homepageContent.faq.questions.map((item) => ({ ...item }))
  if (!enabled) return questions

  const forwarding = questions.find((item) => item.q === "How does call forwarding work?")
  if (forwarding) forwarding.a = homepageContent.faq.managedForwardingAnswer

  const phone = questions.find((item) => item.q === "Do I need to change my phone number?")
  if (phone) phone.a = homepageContent.faq.managedPhoneNumberAnswer

  const insertAt = questions.findIndex((item) => item.q === "How does call forwarding work?")
  questions.splice(insertAt + 1, 0, { ...homepageContent.faq.managedNetworkQuestion })
  return questions
}

export function howItWorksSeoDescription(
  enabled = telloyaManagedBusinessNumberEnabled(),
): string {
  return enabled ? howItWorksContent.seo.descriptionWithManaged : howItWorksContent.seo.description
}

export function pricingSeoDescription(
  enabled = telloyaManagedBusinessNumberEnabled(),
): string {
  return enabled ? pricingContent.seo.descriptionWithManaged : pricingContent.seo.description
}

export const closedIndexingRobots = { index: false, follow: false, noarchive: true } as const
export const openIndexingRobots = { index: true, follow: true } as const

export function businessNumberRobots(
  enabled = telloyaManagedBusinessNumberEnabled(),
  publicSite = false,
) {
  return enabled && publicSite ? openIndexingRobots : closedIndexingRobots
}

export function howItWorksJourneySteps(
  enabled = telloyaManagedBusinessNumberEnabled(),
) {
  if (!enabled) return howItWorksContent.journey.steps
  return howItWorksContent.journey.steps.map((step) =>
    step.number === howItWorksContent.journey.managedStep.number
      ? howItWorksContent.journey.managedStep
      : step,
  )
}

export function howItWorksSetup(
  enabled = telloyaManagedBusinessNumberEnabled(),
) {
  if (!enabled) {
    return {
      title: howItWorksContent.setup.title,
      lead: howItWorksContent.setup.lead,
      note: howItWorksContent.setup.note,
      steps: howItWorksContent.setup.steps,
    }
  }
  return howItWorksContent.setup.withManaged
}

export function howItWorksLimitationPoints(
  enabled = telloyaManagedBusinessNumberEnabled(),
) {
  if (!enabled) {
    return {
      lead: howItWorksContent.limitations.lead,
      points: howItWorksContent.limitations.points,
    }
  }
  return {
    lead: howItWorksContent.limitations.withManaged.lead,
    points: [
      howItWorksContent.limitations.withManaged.firstPoint,
      ...howItWorksContent.limitations.points.slice(1),
    ],
  }
}

export function pricingFaqQuestions(
  enabled = telloyaManagedBusinessNumberEnabled(),
) {
  return pricingContent.faq.questions
    .filter((item) => !("managedOnly" in item && item.managedOnly) || enabled)
    .map((item) => {
      if (enabled && item.q === "What's included in the setup?") {
        return { ...item, a: item.a.replace("call-forwarding guidance", "connection guidance") }
      }
      return item
    })
}

export function pricingStandardSetupDescription(
  enabled = telloyaManagedBusinessNumberEnabled(),
): string {
  const forwarding = pricingContent.setup.points[0]?.description ?? ""
  if (!enabled) return forwarding
  return forwarding.replace("call-forwarding guidance", "connection guidance")
}

export function callForwardingUnsupportedPoints(
  points: readonly string[],
  managedPoint: string,
  enabled = telloyaManagedBusinessNumberEnabled(),
): string[] {
  return enabled ? [...points, managedPoint] : [...points]
}

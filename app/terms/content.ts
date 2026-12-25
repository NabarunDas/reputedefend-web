import { brandName } from "@/lib/brand"
import { guardOffer, guardPrice } from "@/lib/guard-offer"
import { pricingGroups } from "@/lib/pricing"

const recovery = pricingGroups[0]
const review = pricingGroups[1]
const recoveryGuided = recovery.items[0]
const recoveryManaged = recovery.items[1]
const reviewGuided = review.items[0]
const reviewManaged = review.items[1]

export const termsUpdated = "25 December 2026"

export const termsSeo = {
  titlePage: "Terms of use",
  description: "Terms that apply to using the ProfileRelaunch website, sending an enquiry or case submission, and reading published service prices.",
} as const

export const termsHero = {
  eyebrow: "Terms",
  title: "Terms of use",
  lead: `These terms cover use of the ${brandName} website and its enquiry forms. They do not create a paid-service contract, promise a Google decision, or replace a separate agreement if paid support is later offered.`,
} as const

export const termsPricing = {
  title: "Published prices and paid support",
  intro: "This website publishes prices for the service options below. Publishing those prices does not take payment or activate a service. The website does not currently process checkout.",
  items: [
    `${recovery.title} ${recoveryGuided.name}: ${recoveryGuided.price} ${recoveryGuided.cadence}.`,
    `${recovery.title} ${recoveryManaged.name}: ${recoveryManaged.detail} / ${recoveryManaged.price} ${recoveryManaged.cadence}.`,
    `${review.title} ${reviewGuided.name}: ${reviewGuided.price} ${reviewGuided.cadence}.`,
    `${review.title} ${reviewManaged.name}: ${reviewManaged.detail} / ${reviewManaged.price} ${reviewManaged.cadence}.`,
    `Relaunch Guard: ${guardPrice} per month, per location for profile and review monitoring when monitoring is active. The service is currently unavailable for new customers. Existing subscriptions continue under their terms. Where a separately agreed included ${guardOffer.includedRecoveryDays} days of monitoring already exists after Managed Profile Recovery, that period starts at activation and does not automatically convert to a paid subscription. New complimentary periods and new-customer discounts are not offered while the service is unavailable.`,
  ],
  contract:
    "Submitting an assessment or enquiry does not create a paid contract. Paid support begins only when the scope and commercial terms are agreed. Guided work has an upfront fee when that option is chosen. Managed work uses the stated success-fee model. The exact definition of a successful Managed outcome is provided in the applicable service terms before you authorise that work. These website terms do not invent that definition, and they are not that paid-service agreement.",
  google:
    "Google controls the platform outcome, including reinstatement, review removal and timing. Website terms do not promise a Google decision.",
  noCheckout:
    "This marketing website does not currently process checkout, store cards or take payment authorisations. A separate Customer Portal may exist for invited customers; sending an enquiry does not create that account or a paid order.",
} as const

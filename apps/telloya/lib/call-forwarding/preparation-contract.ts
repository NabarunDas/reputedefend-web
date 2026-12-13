/**
 * Evidence for a connection instruction comes from a published provider guide
 * and the customer's selected service. A provider name, a restricted plan, or
 * a generic "restore what you recorded" note is not enough to send instructions.
 * This module does not invent keypad codes.
 */

import { getProviderGuide, listProviderGuides } from "./catalogue"
import { TELLOYA_NUMBER_PLACEHOLDER, VODAFONE_NATIONAL_PLACEHOLDER, type ProviderGuide } from "./types"

export const GENERIC_RESTORATION = "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider."

export type PreparationLineType = "landline" | "mobile" | "voip"

export type SelectableProvider = {
  slug: string
  name: string
  serviceType: string
}

export type VerifiedServiceGuidance = {
  slug: string
  providerName: string
  serviceName: string
  lineType: PreparationLineType
  reviewedOn: string
  /** Published steps, with `{number}` where the assigned answering number belongs. */
  activationTemplate: string
  restoration: string
}

const NUMBER_TOKEN = "{number}"

function lineTypeFor(category: ProviderGuide["category"]): PreparationLineType | null {
  if (category === "mobile") return "mobile"
  if (category === "landline") return "landline"
  if (category === "business") return "voip"
  return null
}

export function concreteRestoration(restoration: string): boolean {
  const text = restoration.trim()
  if (!text) return false
  if (text === GENERIC_RESTORATION) return false
  if (/^ask your current provider\b/i.test(text)) return false
  return true
}

export function selectableProviders(): readonly SelectableProvider[] {
  return listProviderGuides()
    .filter(guide => guide.directoryStatus === "active" && guide.category !== "device")
    .map(guide => ({ slug: guide.slug, name: guide.name, serviceType: guide.serviceType }))
    .sort((left, right) => left.name.localeCompare(right.name))
}

export function providerByName(name: string): SelectableProvider | null {
  const normalized = name.trim().toLowerCase()
  if (!normalized || normalized === "other") return null
  return selectableProviders().find(provider => provider.name.toLowerCase() === normalized) ?? null
}

export function serviceNames(slug: string): readonly string[] {
  const guide = getProviderGuide(slug)
  if (!guide || guide.category === "device" || guide.directoryStatus !== "active") return []
  return guide.tariffs.map(tariff => tariff.name)
}

/** A supported tariff with a concrete published restoration. Restricted, unverified and generic notes stay on assistance. */
export function verifiedServiceGuidance(slug: string, serviceName: string): VerifiedServiceGuidance | null {
  const guide = getProviderGuide(slug)
  if (!guide || guide.directoryStatus !== "active" || guide.category === "device") return null
  const lineType = lineTypeFor(guide.category)
  if (!lineType) return null
  const tariff = guide.tariffs.find(item => item.name === serviceName)
  if (!tariff || tariff.compatibility !== "supported") return null
  if (!concreteRestoration(guide.restoration)) return null
  const unanswered = guide.actions.find(action => action.kind === "unanswered")
  const publishedCode = unanswered && !unanswered.confirmationRequired && unanswered.activate
    ? unanswered.activate
        .split(TELLOYA_NUMBER_PLACEHOLDER).join(NUMBER_TOKEN)
        .split(VODAFONE_NATIONAL_PLACEHOLDER).join(NUMBER_TOKEN)
    : null
  const setup = guide.setupSteps.find(step => /unanswered|missed-call|no-answer|not answered/i.test(step))
    ?? guide.recommendedForTelloya
  const activationTemplate = [
    `Follow the published ${guide.name} guide for ${tariff.name}.`,
    setup,
    publishedCode ? `The published unanswered-call code is ${publishedCode}.` : null,
    `Use the assigned answering number ${NUMBER_TOKEN}.`,
  ].filter((line): line is string => !!line).join(" ")
  if (activationTemplate.includes("**61*") && !publishedCode) return null
  return {
    slug: guide.slug,
    providerName: guide.name,
    serviceName: tariff.name,
    lineType,
    reviewedOn: guide.lastReviewed,
    activationTemplate,
    restoration: guide.restoration.trim(),
  }
}

export function verifiedServices(): readonly VerifiedServiceGuidance[] {
  const rows: VerifiedServiceGuidance[] = []
  for (const provider of selectableProviders()) {
    for (const serviceName of serviceNames(provider.slug)) {
      const guidance = verifiedServiceGuidance(provider.slug, serviceName)
      if (guidance) rows.push(guidance)
    }
  }
  return rows
}

export function applyAnsweringNumber(template: string, e164: string): string {
  return template.split(NUMBER_TOKEN).join(e164)
}

export function catalogueConnectionInstruction(guidance: VerifiedServiceGuidance, e164: string): {
  activationText: string
  restorationText: string
  instructionText: string
} {
  const activationText = applyAnsweringNumber(guidance.activationTemplate, e164)
  const restorationText = guidance.restoration
  return {
    activationText,
    restorationText,
    instructionText: `${activationText}\n\n${restorationText}\n\nForward unanswered calls to ${e164}.`,
  }
}

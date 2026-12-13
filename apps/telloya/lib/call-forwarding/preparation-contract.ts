/**
 * Evidence for a connection instruction comes from a published provider guide
 * and the customer's selected service. A provider name, a restricted plan, or
 * a generic "restore what you recorded" note is not enough to send instructions.
 * This module does not invent keypad codes.
 */

import { getProviderGuide, listProviderGuides } from "./catalogue"
import { TELLOYA_NUMBER_PLACEHOLDER, VODAFONE_NATIONAL_PLACEHOLDER } from "./types"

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

/**
 * One published setup sentence per service. These are not chosen by scanning
 * the guide for the first matching word, so a test-call sentence cannot
 * replace the setup, and a traditional line cannot inherit a digital-voice step.
 */
const SERVICE_TEMPLATES: Readonly<Record<string, { lineType: PreparationLineType; setup: string; code: string | null; restoration: string }>> = {
  "3cx:3CX service": {
    lineType: "voip",
    setup: "In the 3CX Web Client, open Settings and Call Forwarding. Select the relevant status and find the unanswered-call rule.",
    code: null,
    restoration: "Restore the original rule for the same extension and status. Ask your administrator to check that the business number still routes correctly.",
  },
  "eight-x-eight:8x8 service": {
    lineType: "voip",
    setup: "In 8x8 Work for Desktop, open Settings, then Account settings. In the browser, find the call forwarding rules and select the unanswered-call rule.",
    code: null,
    restoration: "Return to Account settings and restore the original unanswered-call rule and destination.",
  },
  "bt-business:Traditional business phone line": {
    lineType: "landline",
    setup: "For an eligible traditional line, use the missed-call code in this guide.",
    code: `*61*${NUMBER_TOKEN}#`,
    restoration: "For traditional lines, dial #61# to remove the unanswered rule, then restore its previous destination.",
  },
  "gamma:Gamma service": {
    lineType: "voip",
    setup: "In the Horizon portal, open Call Setup and Incoming Call Handling. Find the option for calls you do not answer after a specified number of rings.",
    code: null,
    restoration: "Restore the original no-answer destination and ring count in Horizon and save.",
  },
}

export function providerLineType(slug: string): PreparationLineType | null {
  const guide = getProviderGuide(slug)
  if (!guide || guide.directoryStatus !== "active" || guide.category === "device") return null
  if (guide.category === "mobile") return "mobile"
  if (guide.category === "landline") return "landline"
  if (guide.category === "business") return "voip"
  return null
}

/** Portal text for a shared guide. It names no answering number and does not ask the customer to turn forwarding on. */
export function connectionGuideText(providerName: string, serviceName: string | null): string {
  const provider = providerName.trim()
  const service = serviceName?.trim()
  const subject = service ? `${provider} ${service}` : provider
  return `Follow the published ${subject} guide. Keep the original settings and restore them yourself. Do not change call forwarding until Telloya confirms the connection is ready.`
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

/** A supported tariff with an explicit published setup and restoration. Restricted, unverified and generic notes stay off the release contract. */
export function verifiedServiceGuidance(slug: string, serviceName: string): VerifiedServiceGuidance | null {
  const guide = getProviderGuide(slug)
  if (!guide || guide.directoryStatus !== "active" || guide.category === "device") return null
  const tariff = guide.tariffs.find(item => item.name === serviceName)
  if (!tariff || tariff.compatibility !== "supported") return null
  const template = SERVICE_TEMPLATES[`${guide.slug}:${tariff.name}`]
  if (!template || !concreteRestoration(template.restoration)) return null
  if (!guide.setupSteps.some(step => step === template.setup || step.startsWith(`${template.setup} `))) return null
  if (template.code) {
    const unanswered = guide.actions.find(action => action.kind === "unanswered")
    const published = unanswered?.activate
      ?.split(TELLOYA_NUMBER_PLACEHOLDER).join(NUMBER_TOKEN)
      .split(VODAFONE_NATIONAL_PLACEHOLDER).join(NUMBER_TOKEN)
    if (!published || published !== template.code) return null
  }
  const activationTemplate = [
    `Follow the published ${guide.name} guide for ${tariff.name}.`,
    template.setup,
    template.code ? `The published unanswered-call code is ${template.code}.` : null,
    `Use the assigned answering number ${NUMBER_TOKEN}.`,
  ].filter((line): line is string => !!line).join(" ")
  return {
    slug: guide.slug,
    providerName: guide.name,
    serviceName: tariff.name,
    lineType: template.lineType,
    reviewedOn: guide.lastReviewed,
    activationTemplate,
    restoration: template.restoration,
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

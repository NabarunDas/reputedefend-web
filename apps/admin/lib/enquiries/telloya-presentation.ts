import { countryLabel } from "../../../../lib/countries"
import { classifyTelloyaProduct } from "../commercial/telloya-opportunities"
import type { EnquiryPayload } from "./model"

const PLAN_LABELS: Record<string, string> = {
  basic: "Basic",
  growth: "Growth",
  pro: "Pro",
  custom: "Custom",
}

const VOICE_LABELS: Record<string, string> = {
  female: "Female",
  male: "Male",
  "no-preference": "No preference",
}

const SPEAKING_STYLE_LABELS: Record<string, string> = {
  friendly: "Friendly",
  professional: "Professional",
  calm: "Calm",
  "no-preference": "No preference",
}

export function isTelloyaEnquiry(payload: Pick<EnquiryPayload, "source" | "product">): boolean {
  return classifyTelloyaProduct(payload.source, payload.product) !== null
}

export function telloyaEnquiryKindLabel(payload: Pick<EnquiryPayload, "source" | "product" | "subject">): string {
  if (isTelloyaEnquiry(payload)) return "Telloya enquiry"
  return payload.subject?.trim() || "General enquiry"
}

export function humanChoiceLabel(value: string | undefined | null, labels: Record<string, string>): string {
  const trimmed = (value ?? "").trim()
  if (!trimmed) return ""
  const mapped = labels[trimmed.toLowerCase()]
  if (mapped) return mapped
  return trimmed
    .split(/[-_]/)
    .map(part => (part ? `${part[0].toUpperCase()}${part.slice(1).toLowerCase()}` : part))
    .join(" ")
}

export function humanPlanLabel(planTier: string | undefined | null): string {
  const plan = (planTier ?? "").trim().toLowerCase()
  if (!plan) return "Plan to be confirmed"
  return PLAN_LABELS[plan] ?? plan
}

export function humanVoicePreference(value: string | undefined | null): string {
  return humanChoiceLabel(value, VOICE_LABELS)
}

export function humanSpeakingStyle(value: string | undefined | null): string {
  return humanChoiceLabel(value, SPEAKING_STYLE_LABELS)
}

export function humanCountryLabel(value: string | undefined | null): string {
  const trimmed = (value ?? "").trim()
  if (!trimmed) return ""
  return countryLabel(trimmed)
}

/** Enquiry `locations` is sometimes a count such as "1", not a place name. */
export function isNumericLocationCount(value: string | undefined | null): boolean {
  return /^\d+$/.test((value ?? "").trim())
}

export function operatingLocationPrefill(
  locationHint: string | undefined | null,
  businessName: string | undefined | null,
): string {
  const hint = (locationHint ?? "").trim()
  if (hint && !isNumericLocationCount(hint)) return hint
  const business = (businessName ?? "").trim()
  if (business) return business
  return "Primary location"
}

export function humanConnectionPreference(value: string | undefined | null): string {
  const trimmed = (value ?? "").trim().toLowerCase()
  if (trimmed === "managed") return "Dedicated business number"
  if (trimmed === "existing") return "Keep existing telephone number"
  if (trimmed === "unsure") return "Not sure — help me choose"
  return "Not recorded"
}

/** Recorded discussion outcome. Distinct from enquiry `connectionPreference`. */
export function humanAgreedConnectionMethod(value: string | undefined | null): string {
  const trimmed = (value ?? "").trim().toLowerCase()
  if (trimmed === "managed_business_number") return "Dedicated business number"
  if (trimmed === "existing_forwarding") return "Keep existing telephone number"
  return ""
}

export function telephoneConnectionAgreementCopy(input: {
  agreedConnectionMethod?: string | null
  connectionPreference?: string | null
}): string {
  const agreed = humanAgreedConnectionMethod(input.agreedConnectionMethod)
  if (agreed) return `Customer agreed connection method: ${agreed}.`
  return `Connection method not yet agreed. Initial enquiry preference: ${humanConnectionPreference(input.connectionPreference)}.`
}

/**
 * Rebuild the generated details summary stored for a Telloya enquiry.
 * Structured fields already present this information in Admin.
 */
export function generatedTelloyaDetailsSummary(payload: EnquiryPayload): string {
  const detailsParts: string[] = []
  if (payload.planTier) detailsParts.push(`Plan tier: ${payload.planTier}`)
  if (payload.guardInterested) {
    detailsParts.push(`Guard interested: Yes (${payload.guardLocationCount || 0} locations)`)
  }
  if (payload.connectionPreference) {
    detailsParts.push(`Connection preference: ${payload.connectionPreference}`)
  }
  if (payload.forwardingSupport) {
    detailsParts.push(`Forwarding support: ${payload.forwardingSupport}`)
  }
  if (payload.planTier === "custom") {
    const customParts: string[] = []
    if (payload.customMonthlyMinutes) customParts.push(`Minutes: ${payload.customMonthlyMinutes}/month`)
    if (payload.customMonthlyCalls) customParts.push(`Calls: ${payload.customMonthlyCalls}/month`)
    if (payload.customPhoneNumbers) customParts.push(`Phone numbers: ${payload.customPhoneNumbers}`)
    if (payload.customLocations) customParts.push(`Locations: ${payload.customLocations}`)
    if (payload.customLanguages) customParts.push(`Languages: ${payload.customLanguages}`)
    if (customParts.length) detailsParts.push(`Custom requirements:\n${customParts.join("\n")}`)
    if (payload.customRequirements) detailsParts.push(`Additional requirements:\n${payload.customRequirements}`)
  }
  if (payload.voicePreference || payload.voiceAccent || payload.primaryLanguage || payload.speakingStyle || payload.additionalLanguages) {
    const voiceParts: string[] = []
    if (payload.voicePreference) voiceParts.push(`Voice: ${payload.voicePreference}`)
    if (payload.voiceAccent) voiceParts.push(`Accent: ${payload.voiceAccent}`)
    if (payload.primaryLanguage) voiceParts.push(`Primary language: ${payload.primaryLanguage}`)
    if (payload.speakingStyle) voiceParts.push(`Speaking style: ${payload.speakingStyle}`)
    if (payload.additionalLanguages) voiceParts.push(`Additional languages: ${payload.additionalLanguages}`)
    detailsParts.push(`Voice preferences:\n${voiceParts.join("\n")}`)
  }
  if (payload.overageInterested) {
    const overageCap = payload.overageMonthlyCapGbp ? ` (cap: £${payload.overageMonthlyCapGbp}/month)` : ""
    detailsParts.push(`Overage interested: Yes${overageCap}`)
  }
  if (payload.missedCallProblem) detailsParts.push(`Missed call requirements:\n${payload.missedCallProblem}`)
  if (payload.phoneSetup) detailsParts.push(`Phone setup:\n${payload.phoneSetup}`)
  if (payload.contactPreference) detailsParts.push(`Contact preference:\n${payload.contactPreference}`)
  return detailsParts.join("\n\n") || "No additional details provided."
}

/** Remaining free text after removing the generated Telloya details summary. */
export function leftoverTelloyaDetails(details: string | undefined | null, payload: EnquiryPayload): string {
  const trimmed = (details ?? "").replaceAll("\r\n", "\n").trim()
  if (!trimmed || trimmed === "No additional details provided.") return ""
  const generated = generatedTelloyaDetailsSummary(payload)
  if (trimmed === generated) return ""
  let rest = trimmed
  if (generated && generated !== "No additional details provided.") {
    for (const part of generated.split("\n\n")) {
      const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      rest = rest.replace(new RegExp(`(?:^|\\n\\n)${escaped}(?=\\n\\n|$)`), "")
    }
  }
  return rest.replace(/\n{3,}/g, "\n\n").trim()
}

import { canonicalBusinessCountry } from "./countries"

export const ENQUIRY_SOURCES = ["homepage", "contact", "get-help"] as const
export type EnquirySource = (typeof ENQUIRY_SOURCES)[number]

export const CASE_SERVICES = [
  {
    value: "profile-recovery",
    query: "profile",
    label: "Business Profile Recovery",
    description: "Suspended, disabled or restricted profile",
  },
  {
    value: "profile-access",
    query: "access",
    label: "Business Profile / Verification / Access issue",
    description: "Verification, ownership or profile access",
  },
  {
    value: "review-protection",
    query: "review",
    label: "Review Protection",
    description: "Suspicious or potentially policy-breaching review",
  },
  {
    value: "general",
    query: "general",
    label: "General / not sure",
    description: "I'm not sure which route applies",
  },
] as const

export type CaseService = (typeof CASE_SERVICES)[number]["value"]

export const FORMAL_CASE_SERVICES = [
  CASE_SERVICES[0],
  CASE_SERVICES[1],
  CASE_SERVICES[2],
] as const

export type FormalCaseService = (typeof FORMAL_CASE_SERVICES)[number]["value"]

export const GENERAL_SERVICE_OPTIONS = [
  { value: "profile-recovery", label: "Business Profile recovery" },
  { value: "review-protection", label: "Review issue" },
  { value: "general", label: "Something else" },
] as const

export const CONTACT_SUBJECTS = [
  { value: "general-question", label: "General question" },
  { value: "service-question", label: "Service question" },
  { value: "partnership", label: "Partnership / business enquiry" },
  { value: "media", label: "Media / professional enquiry" },
  { value: "something-else", label: "Something else" },
] as const

export type ContactSubject = (typeof CONTACT_SUBJECTS)[number]["value"]

export const SUPPORT_MODELS = ["guided", "managed", "unsure"] as const
export type SupportModel = (typeof SUPPORT_MODELS)[number] | ""

export const SUPPORT_MODEL_OPTIONS = [
  { value: "guided", label: "Guided — we prepare it, you submit it" },
  { value: "managed", label: "Managed — you authorise us to manage the case" },
  { value: "unsure", label: "Not sure yet" },
] as const

export const enquiryLimits = {
  fullName: 100,
  email: 254,
  businessName: 160,
  country: 80,
  phone: 40,
  service: 64,
  subject: 64,
  websiteUrl: 1000,
  businessProfileUrl: 1000,
  reviewUrl: 1000,
  details: 5000,
  source: 32,
  supportModel: 16,
} as const

export type EnquiryInput = {
  fullName: string
  email: string
  businessName: string
  country: string
  phone: string
  service: CaseService | ""
  subject: string
  websiteUrl: string
  businessProfileUrl: string
  reviewUrl: string
  details: string
  informationAccurate: boolean
  privacyAccepted: boolean
  source: EnquirySource
  supportModel?: SupportModel
}

/**
 * Keys accepted by admin_private.valid_enquiry_v1 for homepage and contact.
 * Get Help uses create_case_intake_v1, not this allowlist. Telloya has its own branch.
 * Do not add supportModel here: an extra key fails the strict general-enquiry validator.
 */
export const GENERAL_ENQUIRY_PERSISTENCE_KEYS = [
  "fullName",
  "email",
  "phone",
  "businessName",
  "country",
  "service",
  "subject",
  "details",
  "websiteUrl",
  "businessProfileUrl",
  "reviewUrl",
  "informationAccurate",
  "privacyAccepted",
  "source",
] as const

export type GeneralEnquiryPersistencePayload = {
  fullName: string
  email: string
  phone: string
  businessName: string
  country: string
  service: string
  subject: string
  details: string
  websiteUrl: string
  businessProfileUrl: string
  reviewUrl: string
  informationAccurate: boolean
  privacyAccepted: boolean
  source: "homepage" | "contact"
}

export function isGeneralMarketingEnquirySource(
  source: string,
): source is "homepage" | "contact" {
  return source === "homepage" || source === "contact"
}

/** Strict JSON for create_general_enquiry_v1. Omits Get Help-only fields entirely. */
export function generalEnquiryPersistencePayload(
  data: EnquiryInput,
): GeneralEnquiryPersistencePayload {
  if (!isGeneralMarketingEnquirySource(data.source)) {
    throw new Error("generalEnquiryPersistencePayload is only for homepage and contact enquiries")
  }
  return {
    fullName: data.fullName,
    email: data.email,
    phone: data.phone,
    businessName: data.businessName,
    country: data.country,
    service: data.service,
    subject: data.subject,
    details: data.details,
    websiteUrl: data.websiteUrl,
    businessProfileUrl: data.businessProfileUrl,
    reviewUrl: data.reviewUrl,
    informationAccurate: data.informationAccurate,
    privacyAccepted: data.privacyAccepted,
    source: data.source,
  }
}

export type EnquiryField = keyof EnquiryInput
export type EnquiryFieldErrors = Partial<Record<EnquiryField, string>>

export type EnquiryValidation =
  | { valid: true; data: EnquiryInput }
  | { valid: false; error: string; errors?: EnquiryFieldErrors }

export type EnquiryResult = {
  ok: boolean
  message: string
  simulated?: boolean
  persisted?: boolean
  enquiryRef?: string
  caseRef?: string
  caseType?: string
  receiptEmailSent?: boolean
  /**
   * sent: the email provider accepted the message. That is not confirmed delivery.
   * suppressed: this preview does not send case email.
   * unavailable: a real send did not succeed.
   */
  receiptEmailStatus?: "sent" | "suppressed" | "unavailable"
  /** pending: the receipt includes a confirmation button. omitted: it does not. */
  emailConfirmation?: "pending" | "omitted"
}

const PROCESS_ERROR = "Unable to process this enquiry."
const STRING_FIELDS = [
  "fullName",
  "email",
  "businessName",
  "country",
  "phone",
  "service",
  "subject",
  "websiteUrl",
  "businessProfileUrl",
  "reviewUrl",
  "details",
  "source",
  "supportModel",
  "companyFax",
] as const
const BOOLEAN_FIELDS = ["informationAccurate", "privacyAccepted"] as const
const PHONE_PATTERN = /^[+]?[\d\s().-]{7,}$/
const EMAIL_PATTERN = /^\S+@\S+\.\S+$/

export function normalizeEnquiryText(value: string) {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim()
}

export function isEnquirySource(value: string): value is EnquirySource {
  return (ENQUIRY_SOURCES as readonly string[]).includes(value)
}

export function isCaseService(value: string): value is CaseService {
  return CASE_SERVICES.some((service) => service.value === value)
}

export function isFormalCaseService(value: string): value is FormalCaseService {
  return FORMAL_CASE_SERVICES.some((service) => service.value === value)
}

export function isContactSubject(value: string): value is ContactSubject {
  return CONTACT_SUBJECTS.some((subject) => subject.value === value)
}

export function caseServiceLabel(value: string) {
  return CASE_SERVICES.find((service) => service.value === value)?.label ?? value
}

export function parseServiceParam(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value
  if (!raw) return ""
  const match = CASE_SERVICES.find((service) => service.value === raw || service.query === raw)
  return match?.value ?? ""
}

export function parseFormalCaseService(value: string | string[] | undefined): FormalCaseService | "" {
  const parsed = parseServiceParam(value)
  return isFormalCaseService(parsed) ? parsed : ""
}

export function isSupportModel(value: string): value is Exclude<SupportModel, ""> {
  return (SUPPORT_MODELS as readonly string[]).includes(value)
}

export function parseSupportModelParam(value: string | string[] | undefined): SupportModel {
  const raw = Array.isArray(value) ? value[0] : value
  if (!raw) return ""
  const normalised = raw.trim().toLowerCase()
  return isSupportModel(normalised) ? normalised : ""
}

export function assessmentHref(service: "profile-recovery" | "review", mode?: SupportModel) {
  const params = new URLSearchParams({ service })
  if (mode === "guided" || mode === "managed") params.set("mode", mode)
  return `/get-help?${params.toString()}`
}

export function showsBusinessProfileUrl(service: string) {
  return service === "profile-recovery" || service === "profile-access" || service === "general"
}

export function showsReviewUrl(service: string) {
  return service === "review-protection" || service === "general"
}

function asString(value: unknown) {
  return typeof value === "string" ? value : ""
}

function asAccepted(value: unknown) {
  return value === true || value === "true" || value === "on" || value === "1"
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value)
    return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password
  } catch {
    return false
  }
}

function firstError(errors: EnquiryFieldErrors, fallback: string) {
  return Object.values(errors)[0] ?? fallback
}

export function validateEnquiry(raw: unknown): EnquiryValidation {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, error: PROCESS_ERROR }
  }

  const input = raw as Record<string, unknown>

  for (const key of STRING_FIELDS) {
    if (key in input && input[key] != null && typeof input[key] !== "string") {
      return { valid: false, error: PROCESS_ERROR }
    }
  }

  for (const key of BOOLEAN_FIELDS) {
    if (key in input && input[key] != null && typeof input[key] !== "boolean" && typeof input[key] !== "string") {
      return { valid: false, error: PROCESS_ERROR }
    }
  }

  if (normalizeEnquiryText(asString(input.companyFax))) {
    return { valid: false, error: PROCESS_ERROR }
  }

  const source = normalizeEnquiryText(asString(input.source))
  if (!isEnquirySource(source)) {
    return { valid: false, error: PROCESS_ERROR }
  }

  const data: EnquiryInput = {
    fullName: normalizeEnquiryText(asString(input.fullName)),
    email: normalizeEnquiryText(asString(input.email)),
    businessName: normalizeEnquiryText(asString(input.businessName)),
    country: normalizeEnquiryText(asString(input.country)),
    phone: normalizeEnquiryText(asString(input.phone)),
    service: normalizeEnquiryText(asString(input.service)) as CaseService | "",
    subject: normalizeEnquiryText(asString(input.subject)),
    websiteUrl: normalizeEnquiryText(asString(input.websiteUrl)),
    businessProfileUrl: normalizeEnquiryText(asString(input.businessProfileUrl)),
    reviewUrl: normalizeEnquiryText(asString(input.reviewUrl)),
    details: normalizeEnquiryText(asString(input.details)),
    informationAccurate: asAccepted(input.informationAccurate),
    privacyAccepted: asAccepted(input.privacyAccepted),
    source,
  }
  if (source === "get-help") {
    data.supportModel = parseSupportModelParam(asString(input.supportModel))
  }

  const errors = collectEnquiryErrors(data)
  if (Object.keys(errors).length) {
    return { valid: false, error: firstError(errors, "Please check the highlighted fields."), errors }
  }

  return { valid: true, data }
}

export function collectEnquiryErrors(data: EnquiryInput): EnquiryFieldErrors {
  const errors: EnquiryFieldErrors = {}
  const isCase = data.source === "get-help"
  const isContact = data.source === "contact"

  if (!data.fullName) errors.fullName = "Please enter your name."
  else if (data.fullName.length > enquiryLimits.fullName) errors.fullName = `Please keep your name within ${enquiryLimits.fullName} characters.`

  if (!data.email || !EMAIL_PATTERN.test(data.email) || data.email.length > enquiryLimits.email) {
    errors.email = "Please enter a valid email address."
  }

  if (isCase && !data.businessName) errors.businessName = "Please enter your business name."
  else if (data.businessName.length > enquiryLimits.businessName) {
    errors.businessName = `Please keep the business name within ${enquiryLimits.businessName} characters.`
  }

  if (isCase) {
    const countryCode = canonicalBusinessCountry(data.country)
    if (!countryCode) errors.country = "Please choose the country where your business is located."
    else data.country = countryCode
  } else if (data.country.length > enquiryLimits.country) {
    errors.country = `Please keep the country within ${enquiryLimits.country} characters.`
  }

  if (data.phone) {
    if (data.phone.length > enquiryLimits.phone || !PHONE_PATTERN.test(data.phone)) {
      errors.phone = "Please enter a valid phone number, or leave this field blank."
    }
  }

  if (isContact) {
    const validSubject = isContactSubject(data.subject)
    const validService = isCaseService(data.service)
    if (!validSubject && !validService) {
      errors.subject = "Please choose a subject."
      errors.service = "Please choose an enquiry type."
    } else if (data.subject && !validSubject) {
      errors.subject = "Please choose a subject."
    }
  } else if (isCase) {
    if (!isFormalCaseService(data.service)) {
      errors.service = "Please choose what you need help with."
    }
  } else if (!isCaseService(data.service)) {
    errors.service = isContact ? "Please choose an enquiry type." : "Please choose an enquiry type."
  }

  if (data.subject.length > enquiryLimits.subject) {
    errors.subject = `Please keep the subject within ${enquiryLimits.subject} characters.`
  }

  if (data.websiteUrl) {
    if (data.websiteUrl.length > enquiryLimits.websiteUrl || !isHttpUrl(data.websiteUrl)) {
      errors.websiteUrl = "Please enter a valid website URL, or leave this field blank."
    }
  }

  if (data.businessProfileUrl) {
    if (data.businessProfileUrl.length > enquiryLimits.businessProfileUrl || !isHttpUrl(data.businessProfileUrl)) {
      errors.businessProfileUrl = "Please enter a valid Business Profile URL, or leave this field blank."
    }
  }

  if (data.reviewUrl) {
    if (data.reviewUrl.length > enquiryLimits.reviewUrl || !isHttpUrl(data.reviewUrl)) {
      errors.reviewUrl = "Please enter a valid review URL, or leave this field blank."
    }
  }

  if (!data.details) {
    errors.details = isCase
      ? "Please tell us what happened."
      : isContact
        ? "Please enter your message."
        : "Please add a little more detail, within 5,000 characters."
  }
  else if (data.details.length > enquiryLimits.details) {
    errors.details = "Please add a little more detail, within 5,000 characters."
  }

  if (isCase && !data.informationAccurate) {
    errors.informationAccurate = "Please confirm that the information is accurate to the best of your knowledge."
  }

  if (isCase && !data.privacyAccepted) {
    errors.privacyAccepted = "Please confirm that you have read the privacy notice."
  }

  return errors
}

export function getCaseIntakeStepErrors(step: 1 | 2 | 3 | 4, values: Partial<EnquiryInput>): EnquiryFieldErrors {
  const draft: EnquiryInput = {
    fullName: values.fullName ?? "",
    email: values.email ?? "",
    businessName: values.businessName ?? "",
    country: values.country ?? "",
    phone: values.phone ?? "",
    service: (values.service ?? "") as CaseService | "",
    subject: values.subject ?? "",
    websiteUrl: values.websiteUrl ?? "",
    businessProfileUrl: values.businessProfileUrl ?? "",
    reviewUrl: values.reviewUrl ?? "",
    details: values.details ?? "",
    informationAccurate: values.informationAccurate === true,
    privacyAccepted: values.privacyAccepted === true,
    source: "get-help",
    supportModel: parseSupportModelParam(values.supportModel ?? ""),
  }

  const all = collectEnquiryErrors(draft)
  const stepThree: EnquiryField[] = ["details"]
  if (showsBusinessProfileUrl(draft.service)) stepThree.push("businessProfileUrl")
  if (showsReviewUrl(draft.service)) stepThree.push("reviewUrl")

  const keysByStep: Record<1 | 2 | 3 | 4, EnquiryField[]> = {
    1: ["service"],
    2: ["fullName", "email", "businessName", "country", "phone", "websiteUrl"],
    3: stepThree,
    4: ["informationAccurate", "privacyAccepted"],
  }

  const errors: EnquiryFieldErrors = {}
  for (const key of keysByStep[step]) {
    if (all[key]) errors[key] = all[key]
  }
  return errors
}

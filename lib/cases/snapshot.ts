import {
  isCaseService,
  isEnquirySource,
  parseSupportModelParam,
  type EnquiryInput,
  type SupportModel,
} from "@/lib/enquiry"

export type IntakeSnapshot = {
  service: EnquiryInput["service"]
  fullName: string
  /** Enquiry contact name as submitted. Distinct from the stored customer identity. */
  submittedContactName: string
  /** Enquiry contact phone as submitted. Distinct from the stored customer phone. */
  submittedContactPhone: string
  email: string
  businessName: string
  country: string
  phone: string
  websiteUrl: string
  businessProfileUrl: string
  reviewUrl: string
  details: string
  informationAccurate: boolean
  privacyAccepted: boolean
  source: EnquiryInput["source"]
  supportModel: SupportModel
}

export function buildIntakeSnapshot(data: EnquiryInput): IntakeSnapshot {
  return {
    service: data.service,
    fullName: data.fullName,
    submittedContactName: data.fullName,
    submittedContactPhone: data.phone,
    email: data.email,
    businessName: data.businessName,
    country: data.country,
    phone: data.phone,
    websiteUrl: data.websiteUrl,
    businessProfileUrl: data.businessProfileUrl,
    reviewUrl: data.reviewUrl,
    details: data.details,
    informationAccurate: data.informationAccurate,
    privacyAccepted: data.privacyAccepted,
    source: data.source,
    supportModel: parseSupportModelParam(data.supportModel ?? ""),
  }
}

function asTrimmedString(value: unknown) {
  return typeof value === "string" ? value.trim() : null
}

function asOptionalString(value: unknown) {
  return typeof value === "string" ? value : ""
}

/**
 * Reads a persisted intake snapshot. Returns null when the stored value
 * cannot safely drive transactional email.
 */
export function parseIntakeSnapshot(value: unknown): IntakeSnapshot | null {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>

  const service = asTrimmedString(raw.service)
  const fullName = asTrimmedString(raw.fullName)
  const email = asTrimmedString(raw.email)
  const businessName = asTrimmedString(raw.businessName)
  const country = asTrimmedString(raw.country)
  const details = asTrimmedString(raw.details)
  if (!service || !fullName || !email || !businessName || !country || !details) return null
  if (!isCaseService(service)) return null

  const sourceRaw = asTrimmedString(raw.source)
  const source = sourceRaw && isEnquirySource(sourceRaw) ? sourceRaw : "get-help"

  const submittedContactName = asTrimmedString(raw.submittedContactName) ?? fullName
  const submittedContactPhone = asTrimmedString(raw.submittedContactPhone) ?? asOptionalString(raw.phone)

  return {
    service,
    fullName,
    submittedContactName,
    submittedContactPhone,
    email,
    businessName,
    country,
    phone: asOptionalString(raw.phone),
    websiteUrl: asOptionalString(raw.websiteUrl),
    businessProfileUrl: asOptionalString(raw.businessProfileUrl),
    reviewUrl: asOptionalString(raw.reviewUrl),
    details,
    informationAccurate: raw.informationAccurate === true,
    privacyAccepted: raw.privacyAccepted === true,
    source,
    supportModel: parseSupportModelParam(asOptionalString(raw.supportModel)),
  }
}

export function enquiryInputFromSnapshot(snapshot: IntakeSnapshot): EnquiryInput {
  const { submittedContactName: _submittedContactName, submittedContactPhone: _submittedContactPhone, ...fields } = snapshot
  return {
    ...fields,
    subject: "",
  }
}

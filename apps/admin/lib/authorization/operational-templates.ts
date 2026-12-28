/**
 * Version-controlled operational agreement and permission drafts.
 *
 * These are not the commercial paid-service agreement accepted with a quotation.
 * They are not operative until an owner approves a specific version.
 * Meadow DEV wording is fictional test copy and is never a production template.
 */
export const OPERATIONAL_TEMPLATE_STATUSES = ["DRAFT_FOR_OWNER_REVIEW", "APPROVED_OPERATIVE", "DEV_ISOLATED_OPERATIVE", "RETIRED"] as const
export type OperationalTemplateStatus = (typeof OPERATIONAL_TEMPLATE_STATUSES)[number]
export const OPERATIONAL_TEMPLATE_KINDS = ["SERVICE_AGREEMENT", "CASE_MANAGEMENT_PERMISSION"] as const
export type OperationalTemplateKind = (typeof OPERATIONAL_TEMPLATE_KINDS)[number]

export type OperationalTemplate = {
  id: string
  kind: OperationalTemplateKind
  status: OperationalTemplateStatus
  version: string
  title: string
  body: string
  scope: string
  ownerReviewRequired: boolean
}

const SERVICE_AGREEMENT_DRAFT: OperationalTemplate = {
  id: "oa-managed-service-agreement-v1-draft",
  kind: "SERVICE_AGREEMENT",
  status: "DRAFT_FOR_OWNER_REVIEW",
  version: "OA-DRAFT-2026-12-26.1",
  title: "ProfileRelaunch operational service agreement",
  body: [
    "This operational service agreement is separate from the paid-service agreement accepted with the quotation.",
    "It authorises ProfileRelaunch to carry out the agreed operational work for case {case_ref} for {business_name}{location_clause}.",
    "It does not grant Google Manager access, collect a payment, or start a submission to Google.",
    "Google makes the final platform decision. ProfileRelaunch does not control Google's systems, decisions or timescales.",
    "This draft is for owner review. It is not an approved production contract.",
  ].join("\n\n"),
  scope: "Limited to the stored case, named business and named location on case {case_ref}. It does not cover other locations, other products, or Google account credentials.",
  ownerReviewRequired: true,
}

const SERVICE_AGREEMENT_DEV_ISOLATED: OperationalTemplate = {
  id: "oa-managed-service-agreement-v1-dev-isolated",
  kind: "SERVICE_AGREEMENT",
  status: "DEV_ISOLATED_OPERATIVE",
  version: "OA-DEV-ISOLATED-2026-12-26.1",
  title: "ProfileRelaunch operational service agreement (DEV isolated fixture)",
  body: [
    "This operational service agreement is separate from the paid-service agreement accepted with the quotation.",
    "It authorises ProfileRelaunch to carry out the agreed operational work for case {case_ref} for {business_name}{location_clause}.",
    "It does not grant Google Manager access, collect a payment, or start a submission to Google.",
    "Google makes the final platform decision. ProfileRelaunch does not control Google's systems, decisions or timescales.",
    "This wording is a DEV-only fictional agreement for the designated isolated fixture. It is not production wording and must not be issued on any other case.",
  ].join("\n\n"),
  scope: "Limited to the stored case, named business and named location on case {case_ref}. It does not cover other locations, other products, or Google account credentials.",
  ownerReviewRequired: false,
}

const CASE_PERMISSION_DEV_ISOLATED: OperationalTemplate = {
  id: "oa-managed-case-permission-v1-dev-isolated",
  kind: "CASE_MANAGEMENT_PERMISSION",
  status: "DEV_ISOLATED_OPERATIVE",
  version: "CMP-DEV-ISOLATED-2026-12-26.1",
  title: "ProfileRelaunch case-management permission (DEV isolated fixture)",
  body: [
    "This permission lets ProfileRelaunch carry out the authorised case-management work described here for case {case_ref} for {business_name}{location_clause}.",
    "It is specific to this case. It is not the quotation, the paid-service agreement, Google Manager access, or permission to submit.",
    "Accepting this permission does not grant Google access and does not ask for a Google password, one-time code or recovery code.",
    "This wording is a DEV-only fictional permission for the designated isolated fixture. It is not production wording and must not be issued on any other case.",
  ].join("\n\n"),
  scope: "Limited to case-management work on case {case_ref}. It does not authorise Google sign-in, password collection, or work on another case.",
  ownerReviewRequired: false,
}

const CASE_PERMISSION_DRAFT: OperationalTemplate = {
  id: "oa-managed-case-permission-v1-draft",
  kind: "CASE_MANAGEMENT_PERMISSION",
  status: "DRAFT_FOR_OWNER_REVIEW",
  version: "CMP-DRAFT-2026-12-26.1",
  title: "ProfileRelaunch case-management permission",
  body: [
    "This permission lets ProfileRelaunch carry out the authorised case-management work described here for case {case_ref} for {business_name}{location_clause}.",
    "It is specific to this case. It is not the quotation, the paid-service agreement, Google Manager access, or permission to submit.",
    "Accepting this permission does not grant Google access and does not ask for a Google password, one-time code or recovery code.",
    "This draft is for owner review. It is not an approved production permission.",
  ].join("\n\n"),
  scope: "Limited to case-management work on case {case_ref}. It does not authorise Google sign-in, password collection, or work on another case.",
  ownerReviewRequired: true,
}

export const OPERATIONAL_TEMPLATES: readonly OperationalTemplate[] = [
  SERVICE_AGREEMENT_DRAFT,
  CASE_PERMISSION_DRAFT,
  SERVICE_AGREEMENT_DEV_ISOLATED,
  CASE_PERMISSION_DEV_ISOLATED,
]

export const NO_OPERATIVE_TEMPLATE_NOTICE =
  "No approved operative template is available. Draft wording is for owner review only and must not be treated as production terms. Meadow DEV wording is never a production template."

export type TemplateFill = {
  caseRef: string
  businessName: string
  locationName: string | null
}

export function operativeTemplates(kind: OperationalTemplateKind): OperationalTemplate[] {
  return OPERATIONAL_TEMPLATES.filter(item => item.kind === kind && item.status === "APPROVED_OPERATIVE")
}

export function devIsolatedTemplates(kind: OperationalTemplateKind): OperationalTemplate[] {
  return OPERATIONAL_TEMPLATES.filter(item => item.kind === kind && item.status === "DEV_ISOLATED_OPERATIVE")
}

export function issuableTemplates(kind: OperationalTemplateKind, allowDevIsolated: boolean): OperationalTemplate[] {
  return [
    ...operativeTemplates(kind),
    ...(allowDevIsolated ? devIsolatedTemplates(kind) : []),
  ]
}

export function templateIssueFooter(template: OperationalTemplate): string {
  return `Issued operational template: ${template.id} ${template.version}`
}

export function draftTemplates(kind: OperationalTemplateKind): OperationalTemplate[] {
  return OPERATIONAL_TEMPLATES.filter(item => item.kind === kind && item.status === "DRAFT_FOR_OWNER_REVIEW")
}

export function templateById(id: string): OperationalTemplate | null {
  return OPERATIONAL_TEMPLATES.find(item => item.id === id) ?? null
}

function filled(source: string, fill: TemplateFill): string {
  const locationClause = fill.locationName ? `, ${fill.locationName}` : ""
  return source
    .replaceAll("{case_ref}", fill.caseRef)
    .replaceAll("{business_name}", fill.businessName)
    .replaceAll("{location_clause}", locationClause)
}

export function renderOperationalTemplate(template: OperationalTemplate, fill: TemplateFill): {
  title: string
  body: string
  scope: string
  version: string
  operative: boolean
} {
  const body = filled(template.body, fill)
  const issued = template.status === "APPROVED_OPERATIVE" || template.status === "DEV_ISOLATED_OPERATIVE"
  return {
    title: filled(template.title, fill),
    body: issued ? `${body}\n\n${templateIssueFooter(template)}` : body,
    scope: filled(template.scope, fill),
    version: template.version,
    operative: issued,
  }
}

export function meadowWordingForbidden(value: string): boolean {
  const lower = value.toLowerCase()
  return lower.includes("meadow test clinic") || lower.includes("rv-26-kvcr8e") || lower.includes("dev e2e")
}

export function unapprovedDraftWording(value: string): boolean {
  return /this draft is for owner review/i.test(value)
    || /not an approved production/i.test(value)
    || meadowWordingForbidden(value)
}

export function approvedOperativeTemplate(
  id: string,
  version: string,
  kind: OperationalTemplateKind,
): OperationalTemplate | null {
  const template = templateById(id)
  if (!template || template.status !== "APPROVED_OPERATIVE") return null
  if (template.version !== version || template.kind !== kind) return null
  return template
}

export function isDevIsolatedTemplateRequest(id: string, version: string, kind: string): boolean {
  const template = templateById(id)
  return !!template
    && template.status === "DEV_ISOLATED_OPERATIVE"
    && template.version === version
    && template.kind === kind
}

export function isIsolatedOperationalWording(value: string): boolean {
  return /DEV isolated fixture|DEV-only fictional agreement|DEV-only fictional permission/i.test(value)
}

export function agreementUsesIsolatedOperationalWording(agreement: { title?: string; body?: string } | null | undefined): boolean {
  if (!agreement) return false
  return isIsolatedOperationalWording(`${agreement.title ?? ""}\n${agreement.body ?? ""}`)
}

export function issuableTemplate(
  id: string,
  version: string,
  kind: OperationalTemplateKind,
  allowDevIsolated: boolean,
): OperationalTemplate | null {
  const approved = approvedOperativeTemplate(id, version, kind)
  if (approved) return approved
  if (!allowDevIsolated) return null
  const template = templateById(id)
  if (!template || template.status !== "DEV_ISOLATED_OPERATIVE") return null
  if (template.version !== version || template.kind !== kind) return null
  return template
}

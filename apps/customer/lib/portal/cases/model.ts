/**
 * Customer-facing presentation for a case list.
 *
 * This is not CaseFlow. It does not write case state, authorise an action,
 * or decide whether a case may progress. The order of attention codes is
 * display order only.
 */
import { verifiedSuccessPhrase } from "@/lib/portal/verified-success"
import { isPublicCaseReference, type AttentionCode, type AttentionItem, type CaseStatus, type CaseType, type CustomerCaseRow, type ServiceTrack, type WorkStage } from "./parse"

export type CustomerCaseState =
  | "ACTION_NEEDED"
  | "RECEIVED"
  | "IN_PROGRESS"
  | "SUBMITTED"
  | "WAITING_GOOGLE"
  | "COMPLETE"
  | "CANCELLED"

const CASE_TYPE_LABELS: Record<CaseType, string> = {
  PROFILE_RECOVERY: "Profile Recovery",
  REVIEW_PROTECTION: "Review Protection",
}

const STATUS_LABELS: Record<CustomerCaseState, string> = {
  ACTION_NEEDED: "Action needed",
  RECEIVED: "Received",
  IN_PROGRESS: "In progress",
  SUBMITTED: "Submitted",
  WAITING_GOOGLE: "Waiting for Google",
  COMPLETE: "Complete",
  CANCELLED: "Cancelled",
}

const ATTENTION_LABELS: Record<AttentionCode, string> = {
  EVIDENCE_REQUIRED: "Upload evidence",
  QUOTE_ACCEPTANCE: "Review your quote",
  SERVICE_AGREEMENT: "Accept your service agreement",
  CASE_PERMISSION: "Confirm case-management permission",
  GUIDED_PAYMENT: "Complete your payment",
  MANAGED_PAYMENT_SETUP: "Managed fee follows verified successful removal",
  PAYMENT_RECOVERY: "Complete payment authentication",
  INVOICE_PAYMENT: "Pay your invoice",
}

const EVIDENCE_SUPPORT = "Upload the requested evidence in your customer portal."

const ukDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/London",
})

const ukDateTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Europe/London",
})

const ukDay = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Europe/London",
})

export function formatPortalDate(iso: string): string {
  return ukDate.format(new Date(iso))
}

/** UK local date and time. A date-only value must not be passed here. */
export function formatPortalDateTime(iso: string): string {
  return ukDateTime.format(new Date(iso)).replace(/\s*(am|pm)$/i, "")
}

export function portalDayKey(iso: string): string {
  return ukDay.format(new Date(iso))
}

export function caseTypeLabel(caseType: CaseType): string {
  return CASE_TYPE_LABELS[caseType]
}

export function serviceLabel(track: ServiceTrack, caseType?: CaseType): string | null {
  if (track === "GUIDED") {
    if (caseType === "PROFILE_RECOVERY") return "Guided Relaunch"
    if (caseType === "REVIEW_PROTECTION") return "Guided Review"
    return "Guided service"
  }
  if (track === "MANAGED") {
    if (caseType === "PROFILE_RECOVERY") return "Managed Relaunch"
    if (caseType === "REVIEW_PROTECTION") return "Managed Review"
    return "Managed service"
  }
  return null
}

export function customerCaseState(status: CaseStatus, workStage: WorkStage, attentionCount: number): CustomerCaseState {
  if (status === "CANCELLED") return "CANCELLED"
  if (status === "CLOSED") return "COMPLETE"
  if (attentionCount > 0) return "ACTION_NEEDED"
  if (workStage === "WAITING_GOOGLE") return "WAITING_GOOGLE"
  if (workStage === "SUBMITTED") return "SUBMITTED"
  if (status === "RECEIVED" && workStage === "INITIAL_REVIEW") return "RECEIVED"
  return "IN_PROGRESS"
}

export function statusLabel(state: CustomerCaseState): string {
  return STATUS_LABELS[state]
}

const PORTAL_SERVICE_SUPPORT = {
  QUOTE_ACCEPTANCE: "Review your quote in the customer portal.",
  SERVICE_AGREEMENT: "Review your Service Agreement in the customer portal.",
  CASE_PERMISSION: "Review your case management permission in the customer portal.",
} as const

const PORTAL_PAYMENT_SUPPORT = {
  GUIDED_PAYMENT: "Complete your payment in the customer portal.",
  MANAGED_PAYMENT_SETUP: "The Managed success fee is invoiced only after the contractually defined and verified successful removal. No automatic card charge.",
  PAYMENT_RECOVERY: "Complete payment authentication in the customer portal.",
  INVOICE_PAYMENT: "Open your invoice from the customer portal.",
} as const

export type PresentedAttention = {
  label: string
  timing: string | null
  support: string
  href: string | null
  actionLabel: string | null
}

function managedPaymentSetupCopy(caseType?: CaseType): { label: string; support: string } {
  const phrase = caseType === "PROFILE_RECOVERY"
    ? verifiedSuccessPhrase("MANAGED_RELAUNCH")
    : verifiedSuccessPhrase("MANAGED_REVIEW")
  return {
    label: caseType === "PROFILE_RECOVERY"
      ? "Managed fee follows verified successful restoration"
      : ATTENTION_LABELS.MANAGED_PAYMENT_SETUP,
    support: `The Managed success fee is invoiced only after ${phrase}. No automatic card charge.`,
  }
}

export function presentAttention(item: AttentionItem, reference?: string, caseType?: CaseType): PresentedAttention {
  const destination = reference && isPublicCaseReference(reference) ? reference : null
  if (item.code === "EVIDENCE_REQUIRED") {
    return {
      label: ATTENTION_LABELS.EVIDENCE_REQUIRED,
      timing: item.dueAt ? `Requested by ${formatPortalDate(item.dueAt)}` : null,
      support: EVIDENCE_SUPPORT,
      href: destination ? `/portal/cases/${destination}/documents` : null,
      actionLabel: destination ? `Upload evidence for ${destination}` : null,
    }
  }
  if (item.code === "QUOTE_ACCEPTANCE" || item.code === "SERVICE_AGREEMENT" || item.code === "CASE_PERMISSION") {
    const actionLabel = !destination
      ? null
      : item.code === "SERVICE_AGREEMENT"
        ? `Accept the service agreement for ${destination}`
        : item.code === "CASE_PERMISSION"
          ? `Confirm case-management permission for ${destination}`
          : `Review your service for ${destination}`
    const fragment = item.code === "SERVICE_AGREEMENT" ? "#agreement" : item.code === "CASE_PERMISSION" ? "#permission" : "#quote"
    return {
      label: ATTENTION_LABELS[item.code],
      timing: `Available until ${formatPortalDate(item.expiresAt)}`,
      support: PORTAL_SERVICE_SUPPORT[item.code],
      href: destination ? `/portal/cases/${destination}/service${fragment}` : null,
      actionLabel,
    }
  }
  if (item.code === "GUIDED_PAYMENT" || item.code === "MANAGED_PAYMENT_SETUP" || item.code === "PAYMENT_RECOVERY" || item.code === "INVOICE_PAYMENT") {
    const managed = item.code === "MANAGED_PAYMENT_SETUP" ? managedPaymentSetupCopy(caseType) : null
    return {
      label: managed?.label ?? ATTENTION_LABELS[item.code],
      timing: `Available until ${formatPortalDate(item.expiresAt)}`,
      support: managed?.support ?? PORTAL_PAYMENT_SUPPORT[item.code],
      href: destination ? `/portal/cases/${destination}/payments` : null,
      actionLabel: destination ? `Open payments for ${destination}` : null,
    }
  }
  const unhandled: never = item.code
  return {
    label: ATTENTION_LABELS[unhandled],
    timing: null,
    support: "",
    href: null,
    actionLabel: null,
  }
}

export type PresentedCase = {
  reference: string
  caseTypeLabel: string
  serviceLabel: string | null
  businessName: string
  locationName: string | null
  state: CustomerCaseState
  statusLabel: string
  startedLabel: string
  attention: PresentedAttention[]
}

export function presentCase(row: CustomerCaseRow): PresentedCase {
  const state = customerCaseState(row.status, row.workStage, row.attentionItems.length)
  return {
    reference: row.reference,
    caseTypeLabel: caseTypeLabel(row.caseType),
    serviceLabel: serviceLabel(row.serviceTrack, row.caseType),
    businessName: row.businessName,
    locationName: row.locationName,
    state,
    statusLabel: statusLabel(state),
    startedLabel: `Started ${formatPortalDate(row.submittedAt)}`,
    attention: row.attentionItems.map(item => presentAttention(item, row.reference, row.caseType)),
  }
}

export function attentionIntro(count: number): string {
  return count === 1
    ? "One of your cases has a step for you."
    : "Some of your cases have steps for you."
}

export const TEAM_HANDLING_NEXT_STEP = "No action needed from you. Our team is handling the next step."

export function calmActiveCopy(activeCases: number): string {
  return activeCases === 1
    ? `We're working on your active case. ${TEAM_HANDLING_NEXT_STEP}`
    : `We're working on your active cases. ${TEAM_HANDLING_NEXT_STEP}`
}

export type DashboardHero = {
  eyebrow: string
  title: string
  body: string
  href: string | null
  actionLabel: string | null
  businessName: string | null
  badge: string | null
  statusLine: string | null
  kind: "action" | "setup" | "progress" | "pack" | "closed"
}

export type AmountDueToday = {
  amount: string
  due: boolean
  known: boolean
}

/** Amount due is never inferred from attention items. Callers must pass payments data. */
export function unknownAmountDueToday(): AmountDueToday {
  return { amount: "—", due: false, known: false }
}

export function emptyAmountDueToday(): AmountDueToday {
  return { amount: "£0.00", due: false, known: true }
}

export function featuredCaseReference(href: string | null | undefined): string | null {
  return href?.match(/\/portal\/cases\/((?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6})(?:\/|$|\?)/)?.[1] ?? null
}

function productKicker(row: CustomerCaseRow): string {
  return serviceLabel(row.serviceTrack, row.caseType) ?? caseTypeLabel(row.caseType)
}

function packHref(reference: string) {
  return `/portal/cases/${reference}/documents`
}

/** Published Guided pack files only. Status CLOSED/FINISHED is not enough. */
export function publishedPackReferences(
  documents: ReadonlyArray<{ reference: string; serviceTrack: ServiceTrack }>,
): string[] {
  return [...new Set(
    documents.filter(document => document.serviceTrack === "GUIDED").map(document => document.reference),
  )]
}

function uniqueRows(rows: CustomerCaseRow[]): CustomerCaseRow[] {
  const seen = new Set<string>()
  const unique: CustomerCaseRow[] = []
  for (const row of rows) {
    if (seen.has(row.reference)) continue
    seen.add(row.reference)
    unique.push(row)
  }
  return unique
}

function isActiveCase(row: CustomerCaseRow): boolean {
  return row.status !== "CLOSED" && row.status !== "CANCELLED"
}

function publishedPackAvailable(row: CustomerCaseRow, publishedPackRefs: ReadonlySet<string>): boolean {
  if (row.status === "CANCELLED") return false
  return publishedPackRefs.has(row.reference)
}

export function isServiceSetupStage(workStage: WorkStage): boolean {
  return workStage === "SERVICE_SELECTION" || workStage === "PAYMENT_REQUIRED" || workStage === "AUTHORIZATION_REQUIRED"
}

export function isPreActivationReview(workStage: WorkStage): boolean {
  return workStage === "INITIAL_REVIEW" || workStage === "EVIDENCE_COLLECTION" || workStage === "ASSESSMENT_READY"
}

function serviceSetupHero(row: CustomerCaseRow): DashboardHero {
  return {
    eyebrow: productKicker(row),
    title: "We're setting up your service",
    body: TEAM_HANDLING_NEXT_STEP,
    href: `/portal/cases/${row.reference}`,
    actionLabel: `View case ${row.reference}`,
    businessName: row.businessName,
    badge: "Service setup",
    statusLine: "Service setup is in progress. ProfileRelaunch is responsible for the next step.",
    kind: "setup",
  }
}

function packReadyHero(row: CustomerCaseRow): DashboardHero {
  return {
    eyebrow: "Pack ready",
    title: "Your submission pack is ready",
    body: "We have prepared your documents. Review and download them when you're ready.",
    href: packHref(row.reference),
    actionLabel: "View and download pack",
    businessName: row.businessName,
    badge: "Pack ready",
    statusLine: "Your submission pack is ready to download.",
    kind: "pack",
  }
}

export function presentDashboardHero(rows: {
  attention: CustomerCaseRow[]
  recent: CustomerCaseRow[]
  publishedPackRefs?: ReadonlySet<string>
}): DashboardHero | null {
  const publishedPackRefs = rows.publishedPackRefs ?? new Set<string>()
  const ordered = uniqueRows([...rows.attention, ...rows.recent])
  const attentionRow = rows.attention[0]
  if (attentionRow) {
    const presented = presentCase(attentionRow)
    const step = presented.attention[0]
    return {
      eyebrow: "Action needed",
      title: step?.label ?? "Open this case",
      body: step?.support || `${presented.businessName} needs a step from you.`,
      href: step?.href ?? `/portal/cases/${presented.reference}`,
      actionLabel: step?.actionLabel ?? `View case ${presented.reference}`,
      businessName: presented.businessName,
      badge: "Action needed",
      statusLine: step?.label ?? "A step is waiting for you.",
      kind: "action",
    }
  }
  const active = ordered.filter(isActiveCase)
  const activePack = active.find(row => publishedPackAvailable(row, publishedPackRefs))
  if (activePack) return packReadyHero(activePack)
  if (active[0] && isServiceSetupStage(active[0].workStage)) return serviceSetupHero(active[0])
  if (active[0] && isPreActivationReview(active[0].workStage)) {
    return {
      eyebrow: productKicker(active[0]),
      title: "We're reviewing your request",
      body: TEAM_HANDLING_NEXT_STEP,
      href: `/portal/cases/${active[0].reference}`,
      actionLabel: `View case ${active[0].reference}`,
      businessName: active[0].businessName,
      badge: "In review",
      statusLine: TEAM_HANDLING_NEXT_STEP,
      kind: "progress",
    }
  }
  if (active[0]) {
    return {
      eyebrow: productKicker(active[0]),
      title: "We're working on your case",
      body: TEAM_HANDLING_NEXT_STEP,
      href: `/portal/cases/${active[0].reference}`,
      actionLabel: `View case ${active[0].reference}`,
      businessName: active[0].businessName,
      badge: "In progress",
      statusLine: TEAM_HANDLING_NEXT_STEP,
      kind: "progress",
    }
  }
  const previous = ordered.filter(row => !isActiveCase(row))
  const previousPack = previous.find(row => row.status === "CLOSED" && publishedPackAvailable(row, publishedPackRefs))
  if (previousPack) return packReadyHero(previousPack)
  const historical = previous[0]
  if (historical) {
    const complete = historical.status === "CLOSED"
    return {
      eyebrow: complete ? "Completed" : "Closed",
      title: complete ? "View outcome and case summary" : "This case is closed",
      body: complete
        ? "Your previous ProfileRelaunch work stays available here."
        : "This case is no longer active.",
      href: `/portal/cases/${historical.reference}`,
      actionLabel: `View case ${historical.reference}`,
      businessName: historical.businessName,
      badge: complete ? "Completed" : "Closed",
      statusLine: complete ? "This case is complete." : "This case is no longer active.",
      kind: "closed",
    }
  }
  return null
}

export function dashboardHistoryCounts(rows: CustomerCaseRow[], previousCases: number): {
  completed: number
  cancelled: number
  complete: boolean
} {
  const previous = uniqueRows(rows).filter(row => !isActiveCase(row))
  const completed = previous.filter(row => row.status === "CLOSED").length
  const cancelled = previous.filter(row => row.status === "CANCELLED").length
  return {
    completed,
    cancelled,
    complete: completed + cancelled === previousCases,
  }
}

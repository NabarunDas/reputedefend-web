export const TEMPLATE_KEYS = ["EVIDENCE_REQUEST", "CASE_UPDATE", "CONVERSATION_REPLY", "GUARD_ALERT", "QUOTE_OFFER", "GUIDED_PAYMENT_REQUEST"] as const
export type TemplateKey = (typeof TEMPLATE_KEYS)[number]
export const LIFECYCLES = ["DRAFT", "REVIEWED", "QUEUED", "CANCELLED"] as const
export type CommunicationLifecycle = (typeof LIFECYCLES)[number]
export const DELIVERY_STATUSES = [
  "NONE", "ACCEPTANCE_UNKNOWN", "PROVIDER_ACCEPTED", "DELIVERED",
  "BOUNCED", "TRANSIENT_BOUNCE", "UNDETERMINED_BOUNCE", "COMPLAINED", "SUPPRESSED", "FAILED",
] as const
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number]

export type CommunicationEvent = {
  eventType: string
  occurredAt: string
  summary: string
  providerMessageId: string | null
}

export type CommunicationRow = {
  id: string
  caseId: string | null
  caseReference: string | null
  communicationType: string
  templateKey: string | null
  templateVersion: number | null
  lifecycle: CommunicationLifecycle | null
  deliveryStatus: DeliveryStatus | null
  legacyStatus: string | null
  recipient: string
  subject: string | null
  bodyText: string | null
  /** Stored HTML snapshot. Absent on reads that predate the branded snapshot. */
  bodyHtml?: string | null
  /** Snapshotted Reply-To. Absent when no monitored mailbox was confirmed. */
  replyToAddress?: string | null
  provider: string | null
  providerMessageId: string | null
  lastError: string | null
  contentLocked: boolean
  contentVersion: number
  version: number
  draftedAt: string
  reviewedAt: string | null
  queuedAt: string | null
  firstProviderAttemptAt: string | null
  providerAcceptedAt: string | null
  deliveredAt: string | null
  failedAt: string | null
  cancelledAt: string | null
  supersededBy: string | null
  events: CommunicationEvent[]
}

export type CommunicationList = {
  communications: CommunicationRow[]
  templates: Array<{ templateKey: string; version: number; name: string }>
}

/** A case-history row. `canReplace` is the address rule from the case read; the command checks it again. */
export type CaseCommunicationRow = CommunicationRow & {
  evidenceRequestId: string | null
  eventsTruncated: boolean
  canReplace: boolean
}

/**
 * Case-scoped outbound history.
 *
 * `complete` is false when the case has more communications than this read
 * returned. An incomplete read is not the case history.
 */
export type CaseCommunicationRead = {
  status: "success" | "invalid" | "unavailable"
  complete: boolean
  total: number
  returned: number
  verifiedEmail: string | null
  verifiedEmailSuppressed: boolean
  communications: CaseCommunicationRow[]
}

export function lifecycleLabel(value: string | null): string {
  if (value === "DRAFT") return "Draft"
  if (value === "REVIEWED") return "Reviewed"
  if (value === "QUEUED") return "Queued"
  if (value === "PROCESSING") return "Processing"
  if (value === "SENT") return "Sent"
  if (value === "CANCELLED") return "Cancelled"
  return "Legacy intake"
}

export function deliveryLabel(row: Pick<CommunicationRow, "deliveryStatus" | "legacyStatus"> & Partial<Pick<CommunicationRow, "contentLocked" | "lifecycle" | "templateKey">>): string {
  if (row.deliveryStatus === "DELIVERED") return "Delivered"
  if (row.deliveryStatus === "ACCEPTANCE_UNKNOWN") return "Provider acceptance unknown — check the email provider"
  if (row.deliveryStatus === "PROVIDER_ACCEPTED") return "Accepted by email provider"
  if (row.deliveryStatus === "BOUNCED") return "Permanently bounced"
  if (row.deliveryStatus === "TRANSIENT_BOUNCE") return "Temporarily bounced"
  if (row.deliveryStatus === "UNDETERMINED_BOUNCE") return "Bounce classification unknown"
  if (row.deliveryStatus === "COMPLAINED") return "Complained"
  if (row.deliveryStatus === "SUPPRESSED") return "Suppressed"
  if (row.deliveryStatus === "FAILED") return "Failed"
  if (
    row.deliveryStatus === "NONE"
    && row.contentLocked === false
    && row.lifecycle === "QUEUED"
    && row.templateKey === "SETUP_RECEPTIONIST_REVIEW"
  ) return "Branded notice not attached"
  if (row.deliveryStatus === "NONE") return "Not sent"
  if (row.legacyStatus === "SENT") return "Accepted by email provider (legacy)"
  if (row.legacyStatus === "FAILED") return "Failed (legacy)"
  if (row.legacyStatus === "PENDING") return "Pending (legacy)"
  return "Unknown"
}

/**
 * One customer-facing status. Delivery evidence outranks queueing, so a
 * delivered message is never described as queued.
 */
export function presentOutboundMailStatus(row: {
  lifecycle: string | null
  deliveryStatus?: DeliveryStatus | null
  legacyStatus?: string | null
  delivery?: string
}): string {
  const delivery = row.delivery ?? deliveryLabel({
    deliveryStatus: row.deliveryStatus ?? null,
    legacyStatus: row.legacyStatus ?? null,
  })
  if (delivery === "Delivered") return "Delivered."
  if (row.lifecycle === "DRAFT") return "This is a draft. It has not been approved, and it has not been sent."
  if (row.lifecycle === "REVIEWED" && (delivery === "Not sent" || delivery === "Unknown")) {
    return "The customer has not been sent this email."
  }
  if (delivery === "Accepted by email provider" || delivery.startsWith("Accepted by email provider")) {
    return "Accepted by email provider. Delivery is not confirmed."
  }
  if (delivery === "Failed" || delivery === "Failed (legacy)") return "This email was not delivered."
  if (row.lifecycle === "PROCESSING") return "Processing."
  if (row.lifecycle === "SENT") return "Sent. Waiting for delivery confirmation."
  if (row.lifecycle === "QUEUED") return "Queued. Waiting for delivery."
  if (row.lifecycle === "CANCELLED") return "Cancelled."
  return delivery.endsWith(".") ? delivery : `${delivery}.`
}

export function queuedEmailNeedsProcessing(row: Pick<CommunicationRow, "lifecycle" | "deliveryStatus">): boolean {
  if (row.lifecycle !== "QUEUED") return false
  const status = row.deliveryStatus
  if (status == null || status === "NONE" || status === "FAILED") return true
  return false
}

export function templateLabel(key: string | null): string {
  if (key === "EVIDENCE_REQUEST") return "Evidence request"
  if (key === "CASE_UPDATE") return "Case update"
  if (key === "CONVERSATION_REPLY") return "Conversation reply"
  if (key === "GUARD_ALERT") return "Guard alert"
  if (key === "QUOTE_OFFER") return "Quotation"
  if (key === "GUIDED_PAYMENT_REQUEST") return "Payment request"
  return key || "Intake"
}

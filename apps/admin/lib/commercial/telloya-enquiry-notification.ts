import { composeTelloyaEnquiryEmail } from "../../../../lib/email/telloya-enquiry"
import type { JobRpc } from "../jobs/model"
import { isUuid } from "../records/model"

export type OperationalIngestResult = {
  outcome?: string
  leadId?: string | null
  communicationId?: string | null
  notificationStatus?: string | null
  usageStatus?: string | null
  callScope?: string | null
}

type EnquiryMailContext = {
  status?: string
  customerName?: string | null
  businessName?: string
  locationName?: string | null
  callTimeLabel?: string
  callerName?: string | null
  callbackNumber?: string | null
  serviceRequested?: string | null
  jobLocation?: string | null
  callbackWindow?: string | null
  urgency?: string | null
  summary?: string
  followUpRequested?: boolean | null
  incomplete?: boolean
  enquirySelector?: string
  additionalAnswers?: Array<{ label?: string; value?: string }>
  communicationId?: string | null
}

type EnquiryQueueResult = {
  status?: string
  communicationId?: string
  deliveryStatus?: string | null
}

type PendingEnquiryMailList = {
  status?: string
  leads?: Array<{ leadId?: string; environment?: string }>
}

function additionalAnswerRows(value: EnquiryMailContext["additionalAnswers"]): { label: string; value: string }[] {
  if (!Array.isArray(value)) return []
  const rows: { label: string; value: string }[] = []
  for (const item of value) {
    if (!item || typeof item.label !== "string" || typeof item.value !== "string") continue
    const label = item.label.trim()
    const answer = item.value.trim()
    if (!label || !answer) continue
    rows.push({ label, value: answer })
  }
  return rows
}

export async function composeAndQueueEnquiryMail(
  rpc: JobRpc,
  leadId: string,
  origin: string,
): Promise<string | null> {
  const context = await rpc.rpc<EnquiryMailContext>("telloya_enquiry_mail_context_v1", {
    p_lead: leadId,
  })
  if (typeof context?.communicationId === "string" && isUuid(context.communicationId)) {
    return context.communicationId
  }
  if (context?.status !== "ready" || typeof context.enquirySelector !== "string") return null
  const composed = composeTelloyaEnquiryEmail({
    customerName: context.customerName ?? null,
    businessName: context.businessName ?? "",
    locationName: context.locationName ?? null,
    callTimeLabel: context.callTimeLabel ?? "",
    callerName: context.callerName ?? null,
    callbackNumber: context.callbackNumber ?? null,
    serviceRequested: context.serviceRequested ?? null,
    jobLocation: context.jobLocation ?? null,
    callbackWindow: context.callbackWindow ?? null,
    urgency: context.urgency ?? null,
    summary: context.summary ?? "",
    followUpRequested: context.followUpRequested ?? null,
    incomplete: context.incomplete === true,
    enquiryHref: `${origin}/portal/telloya/enquiries/${context.enquirySelector}`,
    additionalAnswers: additionalAnswerRows(context.additionalAnswers),
  })
  if (!composed) return null
  const queued = await rpc.rpc<EnquiryQueueResult>("telloya_enquiry_queue_mail_v1", {
    p_lead: leadId,
    p_origin: origin,
    p_subject: composed.subject,
    p_text: composed.text,
    p_html: composed.html,
  })
  if (
    (queued?.status === "queued" || queued?.status === "replay")
    && typeof queued.communicationId === "string"
    && isUuid(queued.communicationId)
  ) {
    return queued.communicationId
  }
  return null
}

/**
 * Reuses the existing job-worker start path. Lists pending enquiry intents that
 * have no communication yet, then composes and queues through the same RPCs as
 * the webhook. Production origin is not supplied in this phase, so Production
 * pending rows stay pending.
 */
export async function recoverPendingEnquiryMail(rpc: JobRpc, origin: string | null): Promise<void> {
  const pending = await rpc.rpc<PendingEnquiryMailList>("telloya_enquiry_list_pending_mail_v1", {})
  if (!origin) return
  for (const lead of pending?.leads ?? []) {
    if (typeof lead.leadId !== "string" || !isUuid(lead.leadId)) continue
    if (lead.environment && lead.environment !== "dev") continue
    await composeAndQueueEnquiryMail(rpc, lead.leadId, origin)
  }
}

export async function queueEnquiryNotification(
  rpc: JobRpc,
  result: OperationalIngestResult | null | undefined,
  origin: string | null,
): Promise<string | null> {
  if (!result) return null
  if (result.outcome !== "accepted" && result.outcome !== "duplicate") {
    await recoverPendingEnquiryMail(rpc, origin)
    return null
  }
  let communicationId = typeof result.communicationId === "string" && isUuid(result.communicationId)
    ? result.communicationId
    : null
  const status = result.notificationStatus ?? ""
  if (status === "pending" && typeof result.leadId === "string" && isUuid(result.leadId) && origin) {
    const queued = await composeAndQueueEnquiryMail(rpc, result.leadId, origin)
    if (queued) communicationId = queued
  }
  await recoverPendingEnquiryMail(rpc, origin)
  return communicationId
}

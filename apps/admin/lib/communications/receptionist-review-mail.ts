import "server-only"
import { composeTelloyaReceptionistReviewEmail } from "../../../../lib/email/telloya-receptionist-review"
import { backend } from "../auth/backend"
import { isUuid } from "../records/model"
import { devCustomerPortalOrigin } from "./dev-lane"

export const TELLOYA_RECEPTIONIST_REVIEW_ATTACH_FAILED =
  "Branded review notice could not be attached. The mail provider was not called."

export type ReceptionistReviewAttachStatus =
  | "attached"
  | "locked"
  | "skipped"
  | "failed"
  | "already_decided"
  | "not_queued"

type ReceptionistReviewMailContext = {
  status?: string
  locked?: boolean
  customerName?: string | null
  businessName?: string | null
  locationName?: string | null
  publicRef?: string | null
}

type AttachRpc = {
  status?: string
}

async function markAttachFailed(communicationId: string): Promise<void> {
  try {
    await backend().rpc("admin_receptionist_review_mail_mark_attach_failed_v1", {
      p_communication: communicationId,
    })
  } catch {
    // The existing unlocked notice stays queued for a later retry.
  }
}

export async function attachBrandedReceptionistReviewMail(
  communicationId: string,
): Promise<ReceptionistReviewAttachStatus> {
  if (!isUuid(communicationId)) return "skipped"
  let context: ReceptionistReviewMailContext
  try {
    context = await backend().rpc<ReceptionistReviewMailContext>("admin_receptionist_review_mail_context_v1", {
      p_communication: communicationId,
    })
  } catch {
    // Other queued templates still need Process queued email when this read fails.
    return "skipped"
  }
  if (context?.status === "missing") return "skipped"
  if (context?.status === "ready" && context.locked === true) return "locked"
  if (context?.status !== "ready") {
    await markAttachFailed(communicationId)
    return "failed"
  }
  const origin = devCustomerPortalOrigin()
  if (!origin || typeof context.publicRef !== "string" || typeof context.businessName !== "string") {
    await markAttachFailed(communicationId)
    return "failed"
  }
  const composed = composeTelloyaReceptionistReviewEmail({
    customerName: context.customerName ?? null,
    businessName: context.businessName,
    locationName: context.locationName ?? null,
    reviewHref: `${origin}/portal/onboarding/setup/${context.publicRef}/receptionist`,
  })
  if (!composed) {
    await markAttachFailed(communicationId)
    return "failed"
  }
  try {
    const attached = await backend().rpc<AttachRpc>("admin_receptionist_review_mail_attach_v1", {
      p_communication: communicationId,
      p_origin: origin,
      p_subject: composed.subject,
      p_text: composed.text,
      p_html: composed.html,
    })
    if (attached?.status === "attached") return "attached"
    if (attached?.status === "locked") return "locked"
    if (attached?.status === "already_decided") return "already_decided"
    if (attached?.status === "not_queued") return "not_queued"
    await markAttachFailed(communicationId)
    return "failed"
  } catch {
    await markAttachFailed(communicationId)
    return "failed"
  }
}

import "server-only"
import { cookies } from "next/headers"
import { backend, tokenHash, validToken } from "../auth/backend"
import { sessionCookie } from "../auth/config"
import { communicationsSendEnabled } from "../communications/gate"
import { confirmedReplyMailbox } from "../communications/brand-email"
import { mailFromAddress } from "../communications/mail"
import { requireStaff } from "../require-staff"
import {
  emptyTelloyaOfferMailFacts,
  type TelloyaOfferMailFacts,
} from "./telloya-offer-mail-readiness"

type OfferMailReadiness = {
  status?: unknown
  mailEnabled?: unknown
  templateApproved?: unknown
  recipientAuthorised?: unknown
}

/**
 * Load offer-email checklist facts through the staff-authorised read-only
 * readiness RPC. Opening the Admin enquiry page must never queue mail.
 * Application mail env is not treated as database mail enablement or an
 * approved TELLOYA_OFFER template. Exact customer recipient authorisation is
 * confirmed only when the onboarding customer id is supplied.
 */
export async function loadTelloyaOfferMailFacts(
  customerId?: string | null,
): Promise<TelloyaOfferMailFacts> {
  const facts = emptyTelloyaOfferMailFacts()
  facts.applicationMailConfigured = communicationsSendEnabled()
    && mailFromAddress() != null
    && confirmedReplyMailbox() != null
  try {
    await requireStaff()
    const token = (await cookies()).get(sessionCookie)?.value
    if (!validToken(token)) return facts
    const readiness = await backend().rpc<OfferMailReadiness | null>("telloya_offer_mail_readiness_v1", {
      p_token: tokenHash(token),
      p_customer: customerId ?? null,
    })
    if (!readiness || typeof readiness !== "object" || Array.isArray(readiness) || readiness.status !== "success") {
      return facts
    }
    facts.unavailable = false
    facts.mailEnabled = readiness.mailEnabled === true
    facts.templateApproved = readiness.templateApproved === true
    facts.recipientAuthorised = readiness.recipientAuthorised === true
  } catch {
    return facts
  }
  return facts
}

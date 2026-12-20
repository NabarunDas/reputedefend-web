import "server-only"
import { randomUUID } from "node:crypto"
import { cookies } from "next/headers"
import { backend, tokenHash, validToken } from "../auth/backend"
import { sessionCookie } from "../auth/config"
import { communicationsSendEnabled } from "../communications/gate"
import { confirmedReplyMailbox } from "../communications/brand-email"
import { mailFromAddress } from "../communications/mail"
import { requireStaff } from "../require-staff"
import {
  approvedTelloyaOfferTemplateListed,
  databaseMailEnabledFromProbe,
  emptyTelloyaOfferMailFacts,
  type TelloyaOfferMailFacts,
} from "./telloya-offer-mail-readiness"

const MAIL_PROBE_SUBSCRIPTION = "00000000-0000-4000-8000-00000000f001"

/**
 * Load offer-email checklist facts. Application mail env is not treated as
 * database mail enablement or an approved TELLOYA_OFFER template.
 *
 * DEV recipient authorisation is fail-closed here: no public read RPC reports
 * telloya_offer_mail_test_recipient_permitted_v1 without queueing mail. The
 * recipient checklist item stays distinct from application mail configuration.
 */
export async function loadTelloyaOfferMailFacts(): Promise<TelloyaOfferMailFacts> {
  const facts = emptyTelloyaOfferMailFacts()
  facts.applicationMailConfigured = communicationsSendEnabled()
    && mailFromAddress() != null
    && confirmedReplyMailbox() != null
  try {
    await requireStaff()
    const token = (await cookies()).get(sessionCookie)?.value
    if (!validToken(token)) return facts
    const hash = tokenHash(token)
    const store = backend()
    const listed = await store.rpc<unknown>("admin_template_list_v1", { p_token: hash })
    facts.templateApproved = approvedTelloyaOfferTemplateListed(listed)
    const probe = await store.rpc<unknown>("telloya_offer_mail_v1", {
      p_token: hash,
      p_request: randomUUID(),
      p_subscription: MAIL_PROBE_SUBSCRIPTION,
      p_expected_version: 1,
      p_origin: "https://localhost",
    })
    facts.mailEnabled = databaseMailEnabledFromProbe(probe)
  } catch {
    return facts
  }
  return facts
}

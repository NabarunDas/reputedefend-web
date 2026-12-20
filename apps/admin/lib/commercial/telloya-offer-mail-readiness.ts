/**
 * Offer-email checklist facts. General application mail configuration is not
 * the same as database mail enablement, an approved TELLOYA_OFFER template,
 * or DEV recipient authorisation.
 */

export type TelloyaOfferMailFacts = {
  applicationMailConfigured: boolean
  mailEnabled: boolean
  templateApproved: boolean
  recipientAuthorised: boolean
  unavailable: boolean
}

const closedFacts: TelloyaOfferMailFacts = {
  applicationMailConfigured: false,
  mailEnabled: false,
  templateApproved: false,
  recipientAuthorised: false,
  unavailable: true,
}

export function emptyTelloyaOfferMailFacts(): TelloyaOfferMailFacts {
  return { ...closedFacts }
}

export function offerEmailControlsApproved(facts: TelloyaOfferMailFacts): boolean {
  return facts.unavailable !== true && facts.mailEnabled === true && facts.templateApproved === true
}

export function approvedTelloyaOfferTemplateListed(listed: unknown): boolean {
  if (!listed || typeof listed !== "object" || Array.isArray(listed)) return false
  const approved = (listed as { approved?: unknown }).approved
  if (!Array.isArray(approved)) return false
  return approved.some(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return false
    const key = (row as { key?: unknown; templateKey?: unknown }).key
      ?? (row as { templateKey?: unknown }).templateKey
    const status = (row as { status?: unknown }).status
    return key === "TELLOYA_OFFER" && (status === "APPROVED" || status === undefined)
  })
}

/**
 * telloya_offer_mail_v1 checks mail_enabled before looking up the subscription.
 * A missing subscription therefore reports offer_not_open only when mail is on.
 * mail_disabled, unauthorized, and invalid stay fail-closed.
 */
export function databaseMailEnabledFromProbe(result: unknown): boolean {
  if (!result || typeof result !== "object" || Array.isArray(result)) return false
  const status = (result as { status?: unknown }).status
  if (typeof status !== "string" || status === "") return false
  if (status === "mail_disabled" || status === "unauthorized" || status === "invalid") return false
  return true
}

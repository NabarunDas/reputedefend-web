/**
 * Mobile-leg metering for Managed Business Number.
 *
 * Asterisk CDR and CEL stay disabled.
 *
 * Customer allowance: accepted press-1 conversation only. That is the agreed
 * 1,000-minute included routing policy.
 *
 * Carrier-billable duration: ANSWEREDTIME of the VoIPline B-leg, including
 * answered voicemail and unaccepted DTMF. Those seconds are recorded for
 * reconcile. Whether they later count against the customer allowance is
 * commercially unresolved; they are not assumed to cost zero at the carrier.
 *
 * One stable event identity per mobile leg: evt_<callId>_mobile.
 * Human conversations are never recorded.
 */

export type MobileDialStatus =
  | "ANSWER"
  | "NOANSWER"
  | "BUSY"
  | "CANCEL"
  | "CONGESTION"
  | "CHANUNAVAIL"
  | "DONTCALL"
  | "TORTURE"
  | "INVALIDARGS"
  | "UNKNOWN"

export type MobileLegOutcome =
  | "accepted"
  | "no_answer"
  | "rejected"
  | "voicemail_or_unaccepted"
  | "invalid_dtmf"
  | "missing_dtmf"

export function mobileLegOutcome(input: {
  dialStatus: string
  dtmf: string | null
}): MobileLegOutcome {
  const status = input.dialStatus.trim().toUpperCase()
  if (status === "BUSY" || status === "DONTCALL") return "rejected"
  if (status !== "ANSWER") return "no_answer"
  const digit = (input.dtmf ?? "").trim()
  if (digit === "") return "missing_dtmf"
  if (digit === "1") return "accepted"
  return "invalid_dtmf"
}

/** Whole seconds of an accepted mobile conversation. Everything else is zero against the customer allowance. */
export function mobileBillableSeconds(input: {
  outcome: MobileLegOutcome
  answeredAtMs: number | null
  endedAtMs: number | null
}): number {
  if (input.outcome !== "accepted") return 0
  if (input.answeredAtMs == null || input.endedAtMs == null) return 0
  if (!Number.isFinite(input.answeredAtMs) || !Number.isFinite(input.endedAtMs)) return 0
  if (input.endedAtMs < input.answeredAtMs) return 0
  return Math.min(86_400, Math.floor((input.endedAtMs - input.answeredAtMs) / 1000))
}

/** Asterisk ANSWEREDTIME after an accepted Dial. CDR stays off. Customer allowance only. */
export function mobileBillableSecondsFromAnsweredTime(input: {
  outcome: MobileLegOutcome
  answeredTime: number | null
}): number {
  if (input.outcome !== "accepted" || input.answeredTime == null || !Number.isInteger(input.answeredTime) || input.answeredTime < 0) {
    return 0
  }
  return Math.min(86_400, input.answeredTime)
}

/** VoIPline B-leg answered time, including voicemail and unaccepted DTMF. */
export function mobileCarrierSecondsFromAnsweredTime(answeredTime: number | null): number {
  if (answeredTime == null || !Number.isInteger(answeredTime) || answeredTime < 0) return 0
  return Math.min(86_400, answeredTime)
}

export function routingEventId(callId: string, _outcome?: MobileLegOutcome): string {
  const safeCall = callId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80)
  return `evt_${safeCall}_mobile`.slice(0, 128)
}

export function routingCallId(asteriskUniqueId: string): string {
  const safe = asteriskUniqueId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 120)
  const id = `call_${safe}`
  return id.length >= 8 ? id.slice(0, 128) : `call_${safe}00000000`.slice(0, 128)
}

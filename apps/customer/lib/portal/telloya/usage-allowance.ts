import type { TelloyaUsageView } from "./types"

const ACCEPTED_OVERAGE_RATE_MINOR = 25

type AllowanceFields = Pick<
  TelloyaUsageView,
  "includedMinutes" | "usedMinutes" | "overageOptIn" | "overageRateMinor" | "overageCapMinor"
>

/** Whole extra minutes the accepted cap can authorise at the catalogue rate. */
export function authorisedExtraMinutes(data: AllowanceFields): number | null {
  if (data.overageOptIn == null) return null
  if (!data.overageOptIn) return 0
  const cap = data.overageCapMinor
  if (data.overageRateMinor !== ACCEPTED_OVERAGE_RATE_MINOR || cap == null || !Number.isInteger(cap) || cap < 1) return 0
  return Math.floor(cap / ACCEPTED_OVERAGE_RATE_MINOR)
}

/**
 * What the rounded minute display can honestly say about the next call.
 * The portal read returns whole minutes, so a displayed total that sits on
 * an allowance boundary does not decide admission.
 */
export function usageAllowanceNote(data: AllowanceFields): string | null {
  const included = data.includedMinutes
  const used = data.usedMinutes
  if (included == null || used == null || data.overageOptIn == null) {
    return "This page cannot tell whether another call can start. A call already connected can finish. No charge is taken here."
  }
  if (used < included) return null
  const extra = authorisedExtraMinutes(data) ?? 0
  const finish = "A call already connected can finish. No charge is taken here."
  const review = "A review of minutes above the included allowance is a proposed figure, and it is not a charge from this page."
  if (used === included) {
    if (data.overageOptIn && extra > 0) {
      const label = extra === 1 ? "1 extra minute" : `${extra} extra minutes`
      return `The included allowance is shown as used. Accepted additional minutes may still be available, up to ${label}. This page counts whole minutes, so it does not decide whether the next call can start. ${finish} ${review}`
    }
    return `The included allowance is shown as used. This page counts whole minutes, so it cannot tell whether a few unused seconds remain. ${finish}`
  }
  if (!data.overageOptIn || extra === 0) {
    return `Recorded use is above the included allowance. Another call waits for a new allowance. ${finish}`
  }
  const authorised = included + extra
  if (used < authorised) {
    return `Recorded use is above the included allowance and still inside the accepted additional minutes. Another call can start while completed use stays under that accepted limit. ${finish} ${review}`
  }
  if (used === authorised) {
    return `Recorded use is shown at the accepted additional limit. This page counts whole minutes, so it cannot tell whether the next call can start. ${finish} ${review}`
  }
  return `Recorded use is above the accepted additional limit. Another call waits until a new allowance or an accepted limit is available. ${finish} ${review}`
}

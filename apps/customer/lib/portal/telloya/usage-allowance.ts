import type { TelloyaUsageView } from "./types"

const ACCEPTED_OVERAGE_RATE_MINOR = 25

/** Whole extra minutes the accepted cap can authorise at the catalogue rate. */
export function authorisedExtraMinutes(data: TelloyaUsageView): number | null {
  if (data.overageOptIn == null) return null
  if (!data.overageOptIn) return 0
  const cap = data.overageCapMinor
  if (data.overageRateMinor !== ACCEPTED_OVERAGE_RATE_MINOR || cap == null || !Number.isInteger(cap) || cap < 1) return 0
  return Math.floor(cap / ACCEPTED_OVERAGE_RATE_MINOR)
}

function includedSeconds(data: TelloyaUsageView): number | null {
  if (data.includedSeconds != null) return data.includedSeconds
  if (data.includedMinutes == null) return null
  return data.includedMinutes * 60
}

function usedSeconds(data: TelloyaUsageView): number | null {
  if (data.usedSeconds != null) return data.usedSeconds
  return null
}

/**
 * What the usage page can honestly say about the next call.
 * Seconds are used when the projection supplied them. Minute-only totals
 * are not converted into invented leftover seconds.
 */
export function usageAllowanceNote(data: TelloyaUsageView): string | null {
  const included = includedSeconds(data)
  const used = usedSeconds(data)
  const finish = "A call already connected can finish. No charge is taken here."
  const review = "A review of minutes above the included allowance is a proposed figure, and it is not a charge from this page."
  if (included == null || data.overageOptIn == null) {
    return "This page cannot tell whether another call can start. A call already connected can finish. No charge is taken here."
  }
  if (used == null) {
    const includedMinutes = data.includedMinutes
    const usedMinutes = data.usedMinutes
    if (includedMinutes == null || usedMinutes == null) {
      return "This page cannot tell whether another call can start. A call already connected can finish. No charge is taken here."
    }
    if (usedMinutes < includedMinutes) return null
    const extra = authorisedExtraMinutes(data) ?? 0
    if (usedMinutes === includedMinutes) {
      if (data.overageOptIn && extra > 0) {
        const label = extra === 1 ? "1 extra minute" : `${extra} extra minutes`
        return `The included allowance is shown as used. Accepted additional minutes may still be available, up to ${label}. This page does not decide whether the next call can start. ${finish} ${review}`
      }
      return `The included allowance is shown as used. This page cannot tell whether a few unused seconds remain. ${finish}`
    }
    if (!data.overageOptIn || extra === 0) {
      return `Recorded use is above the included allowance. Another call waits for a new allowance. ${finish}`
    }
    const authorised = includedMinutes + extra
    if (usedMinutes < authorised) {
      return `Recorded use is above the included allowance and still inside the accepted additional minutes. Another call can start while completed use stays under that accepted limit. ${finish} ${review}`
    }
    if (usedMinutes === authorised) {
      return `Recorded use is shown at the accepted additional limit. This page cannot tell whether the next call can start. ${finish} ${review}`
    }
    return `Recorded use is above the accepted additional limit. Another call waits until a new allowance or an accepted limit is available. ${finish} ${review}`
  }
  if (used < included) return null
  const extra = authorisedExtraMinutes(data) ?? 0
  const extraSeconds = extra * 60
  if (used === included) {
    if (data.overageOptIn && extraSeconds > 0) {
      const label = extra === 1 ? "1 extra minute" : `${extra} extra minutes`
      return `The included allowance is used. Accepted additional minutes may still be available, up to ${label}. ${finish} ${review}`
    }
    return `The included allowance is used. ${finish}`
  }
  if (!data.overageOptIn || extraSeconds === 0) {
    return `Recorded use is above the included allowance. Another call waits for a new allowance. ${finish}`
  }
  const authorised = included + extraSeconds
  if (used < authorised) {
    return `Recorded use is above the included allowance and still inside the accepted additional minutes. Another call can start while completed use stays under that accepted limit. ${finish} ${review}`
  }
  if (used === authorised) {
    return `Recorded use is at the accepted additional limit. ${finish} ${review}`
  }
  return `Recorded use is above the accepted additional limit. Another call waits until a new allowance or an accepted limit is available. ${finish} ${review}`
}

/**
 * Additional AI receptionist minutes are a separate opt-in, not routing minutes.
 * A recorded overage rate with overageOptIn false means the subscription has not authorised that opt-in.
 * A missing rate with overageOptIn false is treated as plan exclusion.
 */
export function additionalAiMinutesCopy(data: Pick<TelloyaUsageView, "overageOptIn" | "overageRateMinor">): string {
  if (data.overageOptIn == null) return "Additional usage settings are unavailable right now."
  if (data.overageOptIn) {
    return "Additional minutes are recorded only when this rate and limit were accepted. Any amount above the included AI receptionist allowance stays a review of recorded minutes. No payment is taken on this page."
  }
  if (data.overageRateMinor == null) {
    return "Additional minutes are not accepted on this plan. Minutes recorded above the AI receptionist allowance are not charged."
  }
  return "Additional AI minutes have not been authorised for this subscription. Minutes recorded above the AI receptionist allowance are not charged."
}

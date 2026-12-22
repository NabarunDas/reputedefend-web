import { OFFER_REF } from "../onboarding/offer-types"
import { moneyLabel } from "./model"

export type CommercialBillingState =
  | "ACTIVE"
  | "PAST_DUE"
  | "PAUSED"
  | "CANCEL_AT_PERIOD_END"
  | "CANCELED"
  | "ENDED"

export type CommercialBillingSubscription = {
  offerRef: string
  product: "Telloya" | "Complete"
  planTier: "Basic" | "Growth" | "Pro" | "Custom" | null
  businessName: string
  amountMinor: number
  currency: "GBP"
  cadence: "MONTH" | "YEAR" | "ONCE"
  state: CommercialBillingState
  requestedCancelAtPeriodEnd: boolean
  cancelAtPeriodEnd: boolean
  periodStart: string | null
  periodEnd: string | null
}

const PLAN_TIERS = new Set(["Basic", "Growth", "Pro", "Custom"])
const STATES = new Set<CommercialBillingState>([
  "ACTIVE",
  "PAST_DUE",
  "PAUSED",
  "CANCEL_AT_PERIOD_END",
  "CANCELED",
  "ENDED",
])

function instant(value: unknown): string | null | undefined {
  if (value === null) return null
  if (typeof value !== "string") return undefined
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return undefined
  return parsed.toISOString()
}

/** Session-owned billing posture. Invalid payloads are dropped rather than shown as paid. */
export function parseCommercialBilling(value: unknown): CommercialBillingSubscription[] | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const body = value as Record<string, unknown>
  if (!Array.isArray(body.subscriptions)) return null
  const subscriptions: CommercialBillingSubscription[] = []
  for (const item of body.subscriptions) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null
    const row = item as Record<string, unknown>
    if (typeof row.offerRef !== "string" || !OFFER_REF.test(row.offerRef)) return null
    if (row.product !== "Telloya" && row.product !== "Complete") return null
    if (row.planTier !== null && (typeof row.planTier !== "string" || !PLAN_TIERS.has(row.planTier))) return null
    const planTier = row.planTier as CommercialBillingSubscription["planTier"]
    if (typeof row.businessName !== "string" || row.businessName.trim().length === 0) return null
    if (!Number.isInteger(row.amountMinor) || (row.amountMinor as number) < 1) return null
    if (row.currency !== "GBP") return null
    if (row.cadence !== "MONTH" && row.cadence !== "YEAR" && row.cadence !== "ONCE") return null
    if (typeof row.state !== "string" || !STATES.has(row.state as CommercialBillingState)) return null
    if (typeof row.requestedCancelAtPeriodEnd !== "boolean") return null
    if (typeof row.cancelAtPeriodEnd !== "boolean") return null
    const periodStart = instant(row.periodStart)
    const periodEnd = instant(row.periodEnd)
    if (periodStart === undefined || periodEnd === undefined) return null
    subscriptions.push({
      offerRef: row.offerRef,
      product: row.product,
      planTier,
      businessName: row.businessName.trim(),
      amountMinor: row.amountMinor as number,
      currency: "GBP",
      cadence: row.cadence,
      state: row.state as CommercialBillingState,
      requestedCancelAtPeriodEnd: row.requestedCancelAtPeriodEnd,
      cancelAtPeriodEnd: row.cancelAtPeriodEnd,
      periodStart,
      periodEnd,
    })
  }
  return subscriptions
}

export function commercialBillingDate(value: string | null): string | null {
  if (!value) return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return null
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed)
}

function planLabel(item: CommercialBillingSubscription): string {
  if (item.product === "Complete") return "Complete"
  return item.planTier ? `Telloya ${item.planTier}` : "Telloya"
}

function cadenceLabel(cadence: CommercialBillingSubscription["cadence"]): string {
  if (cadence === "MONTH") return "monthly"
  if (cadence === "YEAR") return "yearly"
  return "one-off"
}

export type CommercialBillingCopy = {
  title: string
  detail: string
  action: "messages" | null
  actionLabel: string | null
}

/**
 * Status copy for the existing payments page.
 * Cancellation stays a message to ProfileRelaunch. The accepted agreement
 * says a self-service cancellation command is not enabled.
 */
export function commercialBillingCopy(item: CommercialBillingSubscription): CommercialBillingCopy {
  const plan = planLabel(item)
  const amount = `${moneyLabel(item.amountMinor, item.currency)} ${cadenceLabel(item.cadence)}`
  const paidThrough = commercialBillingDate(item.periodEnd)
  const paid = paidThrough ? `Paid through ${paidThrough}.` : "A paid-through date is not recorded on this subscription."
  const agreed = `${plan} for ${item.businessName}. Agreed amount ${amount}.`

  const confirmedCancellation = item.cancelAtPeriodEnd || item.state === "CANCEL_AT_PERIOD_END"
  const cancellation = confirmedCancellation
    ? "The provider has confirmed cancellation at the end of the paid period."
    : item.requestedCancelAtPeriodEnd
      ? "ProfileRelaunch has a cancellation request. The provider has not confirmed an end date."
      : null

  if (item.state === "CANCELED" || item.state === "ENDED") {
    return {
      title: "Subscription ended",
      detail: `${agreed} This subscription has ended. ${paid} Receipts already recorded stay available.`,
      action: null,
      actionLabel: null,
    }
  }
  const supportName = item.product === "Telloya" ? "Telloya" : "ProfileRelaunch"
  if (item.state === "PAST_DUE") {
    return {
      title: "Payment needs attention",
      detail: `${agreed} The last confirmed payment still stands. ${paid} ${cancellation ?? "This is not a cancellation."} Contact ${supportName} through Messages. A new checkout is not started from this page.`,
      action: "messages",
      actionLabel: `Contact ${supportName}`,
    }
  }
  if (confirmedCancellation) {
    return {
      title: "Cancellation confirmed",
      detail: `${agreed} ${cancellation} ${paid}`,
      action: null,
      actionLabel: null,
    }
  }
  if (item.requestedCancelAtPeriodEnd) {
    return {
      title: "Cancellation requested",
      detail: `${agreed} ${cancellation} ${paid}`,
      action: "messages",
      actionLabel: "View messages",
    }
  }
  if (item.state === "PAUSED") {
    return {
      title: "Subscription paused",
      detail: `${agreed} ${paid} Contact ${supportName} through Messages.`,
      action: "messages",
      actionLabel: `Contact ${supportName}`,
    }
  }
  return {
    title: "Subscription active",
    detail: `${agreed} ${paid}`,
    action: "messages",
    actionLabel: "Request cancellation",
  }
}

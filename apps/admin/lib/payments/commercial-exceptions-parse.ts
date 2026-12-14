export type CommercialExceptionKind =
  | "payment_needs_attention"
  | "cancellation_requested"
  | "cancellation_confirmed"
  | "subscription_ended"
  | "service_suspended"
  | "reconciliation"

export type CommercialBillingException = {
  kind: CommercialExceptionKind
  offerRef: string | null
  businessName: string | null
  state: string | null
  amountMinor: number | null
  currency: string | null
  periodEnd: string | null
  requestedCancelAtPeriodEnd: boolean | null
  cancelAtPeriodEnd: boolean | null
  locationName: string | null
  deadLetterCount: number | null
}

const KINDS = new Set<CommercialExceptionKind>([
  "payment_needs_attention",
  "cancellation_requested",
  "cancellation_confirmed",
  "subscription_ended",
  "service_suspended",
  "reconciliation",
])

function optionalText(value: unknown): string | null | undefined {
  if (value === null) return null
  if (typeof value !== "string" || value.trim().length === 0) return undefined
  return value
}

function optionalBool(value: unknown): boolean | null | undefined {
  if (value === null) return null
  if (typeof value !== "boolean") return undefined
  return value
}

function optionalInt(value: unknown): number | null | undefined {
  if (value === null) return null
  if (!Number.isInteger(value)) return undefined
  return value as number
}

/** Staff exception rows. A malformed payload is refused rather than shown as clear. */
export function parseCommercialBillingExceptions(value: unknown): CommercialBillingException[] | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const body = value as Record<string, unknown>
  if (!Array.isArray(body.exceptions)) return null
  const exceptions: CommercialBillingException[] = []
  for (const item of body.exceptions) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null
    const row = item as Record<string, unknown>
    if (typeof row.kind !== "string" || !KINDS.has(row.kind as CommercialExceptionKind)) return null
    const offerRef = optionalText(row.offerRef)
    const businessName = optionalText(row.businessName)
    const state = optionalText(row.state)
    const currency = optionalText(row.currency)
    const periodEnd = optionalText(row.periodEnd)
    const locationName = optionalText(row.locationName)
    const amountMinor = optionalInt(row.amountMinor)
    const deadLetterCount = optionalInt(row.deadLetterCount)
    const requestedCancelAtPeriodEnd = optionalBool(row.requestedCancelAtPeriodEnd)
    const cancelAtPeriodEnd = optionalBool(row.cancelAtPeriodEnd)
    if (
      offerRef === undefined || businessName === undefined || state === undefined
      || currency === undefined || periodEnd === undefined || locationName === undefined
      || amountMinor === undefined || deadLetterCount === undefined
      || requestedCancelAtPeriodEnd === undefined || cancelAtPeriodEnd === undefined
    ) return null
    if (row.kind !== "reconciliation" && (offerRef === null || businessName === null || state === null)) return null
    if (row.kind === "reconciliation" && (deadLetterCount === null || deadLetterCount < 1)) return null
    if (currency !== null && currency !== "GBP") return null
    exceptions.push({
      kind: row.kind as CommercialExceptionKind,
      offerRef,
      businessName,
      state,
      amountMinor,
      currency: currency as "GBP" | null,
      periodEnd,
      requestedCancelAtPeriodEnd,
      cancelAtPeriodEnd,
      locationName,
      deadLetterCount,
    })
  }
  return exceptions
}


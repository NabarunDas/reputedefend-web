/**
 * Admin presentation of recorded call and allowance duration.
 * Seconds are authoritative. Do not invent leftover seconds from rounded minutes.
 */

export function formatAllowanceDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isInteger(seconds) || seconds < 0) return "—"
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  if (minutes === 0) return `${remainder} sec`
  if (remainder === 0) return `${minutes} min`
  return `${minutes} min ${remainder} sec`
}

export function formatIncludedMinutes(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isInteger(minutes) || minutes < 0) return "—"
  return `${minutes} min`
}

export function formatProviderBillingMinutes(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isInteger(minutes) || minutes < 0) return "—"
  return `${minutes} provider min`
}

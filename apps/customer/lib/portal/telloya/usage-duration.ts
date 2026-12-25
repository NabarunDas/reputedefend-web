/**
 * Customer-facing allowance duration. Seconds are authoritative.
 * Do not invent leftover seconds from a previously rounded minute total.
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

export function allowancePercent(usedSeconds: number, includedSeconds: number): number {
  if (!Number.isInteger(usedSeconds) || usedSeconds < 0) return 0
  if (!Number.isInteger(includedSeconds) || includedSeconds <= 0) return usedSeconds > 0 ? 100 : 0
  return Math.min(100, Math.round((usedSeconds / includedSeconds) * 100))
}

export function warningThresholdSeconds(includedSeconds: number): { warn: number; exhausted: number } {
  return {
    warn: Math.floor(includedSeconds * 0.8),
    exhausted: includedSeconds,
  }
}

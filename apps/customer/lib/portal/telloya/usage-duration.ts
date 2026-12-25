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

/**
 * Displayed progress. Floor, not round, so 7,199 of 7,200 never reads as 100%
 * and 47,999 of 60,000 never reads as the 80% warning.
 */
export function allowancePercent(usedSeconds: number, includedSeconds: number): number {
  if (!Number.isInteger(usedSeconds) || usedSeconds < 0) return 0
  if (!Number.isInteger(includedSeconds) || includedSeconds <= 0) return usedSeconds > 0 ? 100 : 0
  if (usedSeconds >= includedSeconds) return 100
  if (usedSeconds === 0) return 0
  const warn = Math.floor(includedSeconds * 0.8)
  let percent = Math.floor((usedSeconds / includedSeconds) * 100)
  if (usedSeconds < warn) percent = Math.min(percent, 79)
  if (percent === 0) percent = 1
  return Math.min(percent, 99)
}

/**
 * Minute-only legacy totals. Do not invent leftover seconds or claim that the
 * 80% warning or exact exhaustion has been reached.
 */
export function allowancePercentFromMinutes(usedMinutes: number, includedMinutes: number): number {
  if (!Number.isInteger(usedMinutes) || usedMinutes < 0) return 0
  if (!Number.isInteger(includedMinutes) || includedMinutes <= 0) return usedMinutes > 0 ? 100 : 0
  if (usedMinutes > includedMinutes) return 100
  if (usedMinutes === 0) return 0
  const includedSeconds = includedMinutes * 60
  const warn = Math.floor(includedSeconds * 0.8)
  const lowestPossibleSeconds = Math.max(0, usedMinutes * 60 - 59)
  let percent = Math.floor((usedMinutes / includedMinutes) * 100)
  if (lowestPossibleSeconds < warn) percent = Math.min(percent, 79)
  if (usedMinutes >= includedMinutes) percent = Math.min(percent, 99)
  if (percent === 0) percent = 1
  return Math.min(percent, 99)
}

export function warningThresholdSeconds(includedSeconds: number): { warn: number; exhausted: number } {
  return {
    warn: Math.floor(includedSeconds * 0.8),
    exhausted: includedSeconds,
  }
}

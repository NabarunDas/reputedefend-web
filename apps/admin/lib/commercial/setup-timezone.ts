/** IANA timezone conversion for Admin consultation times. Never uses the browser zone as the appointment zone. */

export const ADMIN_CONSULTATION_TIMEZONES = [
  "Europe/London",
  "Europe/Dublin",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Amsterdam",
  "Europe/Brussels",
  "Europe/Madrid",
  "Europe/Rome",
  "Europe/Lisbon",
  "Atlantic/Canary",
  "UTC",
] as const

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/

export function isIanaTimeZone(value: string): boolean {
  if (!value || value.length > 64) return false
  try {
    Intl.DateTimeFormat("en-GB", { timeZone: value }).format(new Date())
    return true
  } catch {
    return false
  }
}

export function parseZonedLocalDateTime(value: string): {
  year: number
  month: number
  day: number
  hour: number
  minute: number
} | null {
  const match = LOCAL.exec(value)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null
  return { year, month, day, hour, minute }
}

function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date)
  const map: Record<string, string> = {}
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value
  }
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
  }
}

function pad(value: number) {
  return String(value).padStart(2, "0")
}

/**
 * Convert a datetime-local value in the selected IANA zone to a UTC ISO string.
 * Rejects malformed values, unknown timezones, and times that do not exist (DST gaps).
 */
export function zonedLocalToUtcIso(local: string, timeZone: string): string | null {
  if (!isIanaTimeZone(timeZone)) return null
  const parsed = parseZonedLocalDateTime(local)
  if (!parsed) return null
  const utcGuess = Date.UTC(parsed.year, parsed.month - 1, parsed.day, parsed.hour, parsed.minute)
  const asZoned = zonedParts(new Date(utcGuess), timeZone)
  const asZonedUtc = Date.UTC(asZoned.year, asZoned.month - 1, asZoned.day, asZoned.hour, asZoned.minute, asZoned.second)
  const first = utcGuess - (asZonedUtc - utcGuess)
  const asZoned2 = zonedParts(new Date(first), timeZone)
  const asZonedUtc2 = Date.UTC(asZoned2.year, asZoned2.month - 1, asZoned2.day, asZoned2.hour, asZoned2.minute, asZoned2.second)
  const final = utcGuess - (asZonedUtc2 - first)
  const check = zonedParts(new Date(final), timeZone)
  if (
    check.year !== parsed.year
    || check.month !== parsed.month
    || check.day !== parsed.day
    || check.hour !== parsed.hour
    || check.minute !== parsed.minute
  ) {
    return null
  }
  return new Date(final).toISOString()
}

export function utcIsoToZonedLocal(iso: string, timeZone: string): string | null {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime()) || !isIanaTimeZone(timeZone)) return null
  const parts = zonedParts(date, timeZone)
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`
}

/**
 * Billing-period labels for the Telloya usage page. Uses Europe/London calendar
 * dates and keeps the start month/year when the period crosses a month or year.
 * Midnight-exclusive ends keep the stored end date so a 21 Dec–21 Jan range is
 * not collapsed to a single January day.
 */

const EN_DASH = "\u2013"

function londonParts(iso: string): { day: number; month: number; year: number; monthLabel: string } | null {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatToParts(date)
  const day = Number(parts.find(part => part.type === "day")?.value)
  const year = Number(parts.find(part => part.type === "year")?.value)
  const monthLabel = parts.find(part => part.type === "month")?.value
  if (!Number.isInteger(day) || !Number.isInteger(year) || !monthLabel) return null
  const month = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", month: "numeric" }).format(date))
  if (!Number.isInteger(month)) return null
  return { day, month, year, monthLabel }
}

export function formatTelloyaPeriodLabel(start: string | null | undefined, end: string | null | undefined): string | null {
  if (!start || !end) return null
  const from = londonParts(start)
  const to = londonParts(end)
  if (!from || !to) return null
  if (from.year === to.year && from.month === to.month && from.day === to.day) {
    return `${from.day} ${from.monthLabel} ${from.year}`
  }
  if (from.year === to.year && from.month === to.month) {
    return `${from.day}${EN_DASH}${to.day} ${to.monthLabel} ${to.year}`
  }
  if (from.year === to.year) {
    return `${from.day} ${from.monthLabel}${EN_DASH}${to.day} ${to.monthLabel} ${to.year}`
  }
  return `${from.day} ${from.monthLabel} ${from.year}${EN_DASH}${to.day} ${to.monthLabel} ${to.year}`
}

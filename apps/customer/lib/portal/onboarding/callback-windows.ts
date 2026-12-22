/** Preferred callback windows for the customer questionnaire. Not appointments. */

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const
const DAY_SET = new Set<string>(DAYS)
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/

export type CallbackDay = (typeof DAYS)[number]

export type CallbackWindow = {
  day: CallbackDay
  starts: string
  ends: string
}

export const CALLBACK_DAYS: CallbackDay[] = [...DAYS]

export const CALLBACK_DAY_LABELS: Record<CallbackDay, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
}

export function formatCallbackWindows(windows: CallbackWindow[] | null | undefined): string | null {
  if (!windows || windows.length === 0) return null
  return windows
    .map(window => `${CALLBACK_DAY_LABELS[window.day] ?? window.day} ${window.starts}–${window.ends}`)
    .join("; ")
}

export type CallbackWindowAppendResult =
  | { ok: true; windows: CallbackWindow[] }
  | { ok: false; reason: "time" | "days" | "limit" }

export function appendCallbackWindows(
  existing: CallbackWindow[] | null | undefined,
  days: readonly CallbackDay[],
  starts: string,
  ends: string,
): CallbackWindowAppendResult {
  if (!TIME.test(starts) || !TIME.test(ends) || ends <= starts) return { ok: false, reason: "time" }
  const uniqueDays = [...new Set(days.filter(day => DAY_SET.has(day)))]
  if (uniqueDays.length === 0) return { ok: false, reason: "days" }
  const windows = [...(existing ?? [])]
  for (const day of uniqueDays) {
    if (windows.some(window => window.day === day && window.starts === starts && window.ends === ends)) continue
    windows.push({ day, starts, ends })
  }
  if (windows.length > 14) return { ok: false, reason: "limit" }
  return { ok: true, windows }
}

export function removeCallbackWindow(
  existing: CallbackWindow[] | null | undefined,
  index: number,
): CallbackWindow[] | null {
  const windows = [...(existing ?? [])]
  if (index < 0 || index >= windows.length) return existing ?? null
  windows.splice(index, 1)
  return windows.length === 0 ? null : windows
}

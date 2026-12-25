import { describe, expect, it } from "vitest"
import { allowancePercent, formatAllowanceDuration, formatIncludedMinutes, warningThresholdSeconds } from "./usage-duration"

describe("allowance duration display", () => {
  it("formats the approved seconds examples without rounding up", () => {
    expect(formatAllowanceDuration(0)).toBe("0 sec")
    expect(formatAllowanceDuration(1)).toBe("1 sec")
    expect(formatAllowanceDuration(15)).toBe("15 sec")
    expect(formatAllowanceDuration(59)).toBe("59 sec")
    expect(formatAllowanceDuration(60)).toBe("1 min")
    expect(formatAllowanceDuration(61)).toBe("1 min 1 sec")
    expect(formatAllowanceDuration(90)).toBe("1 min 30 sec")
    expect(formatAllowanceDuration(93)).toBe("1 min 33 sec")
    expect(formatIncludedMinutes(120)).toBe("120 min")
    expect(formatAllowanceDuration(7200 - 90)).toBe("118 min 30 sec")
    expect(formatAllowanceDuration(60_000 - 15)).toBe("999 min 45 sec")
  })

  it("keeps three 20-second calls as one minute, not three", () => {
    expect(formatAllowanceDuration(20 + 20 + 20)).toBe("1 min")
    expect(allowancePercent(60, 7200)).toBe(1)
  })

  it("uses exact seconds for the 80 percent warning", () => {
    expect(warningThresholdSeconds(7200)).toEqual({ warn: 5760, exhausted: 7200 })
    expect(warningThresholdSeconds(60_000)).toEqual({ warn: 48_000, exhausted: 60_000 })
    expect(allowancePercent(5760, 7200)).toBe(80)
    expect(allowancePercent(47_999, 60_000)).toBe(80)
    expect(allowancePercent(48_000, 60_000)).toBe(80)
  })
})

import { describe, expect, it } from "vitest"
import {
  allowancePercent,
  allowancePercentFromMinutes,
  formatAllowanceDuration,
  formatIncludedMinutes,
  warningThresholdSeconds,
} from "./usage-duration"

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
    expect(allowancePercent(5759, 7200)).toBe(79)
    expect(allowancePercent(5760, 7200)).toBe(80)
    expect(allowancePercent(47_999, 60_000)).toBe(79)
    expect(allowancePercent(48_000, 60_000)).toBe(80)
  })

  it("does not round one remaining second up to exhausted", () => {
    expect(allowancePercent(7199, 7200)).toBe(99)
    expect(allowancePercent(7200, 7200)).toBe(100)
    expect(allowancePercent(59_999, 60_000)).toBe(99)
    expect(allowancePercent(60_000, 60_000)).toBe(100)
  })

  it("does not claim warning or exhaustion from minute-only totals", () => {
    expect(allowancePercentFromMinutes(48, 60)).toBe(79)
    expect(allowancePercentFromMinutes(120, 120)).toBe(99)
    expect(allowancePercentFromMinutes(121, 120)).toBe(100)
    expect(allowancePercentFromMinutes(26, 120)).toBe(21)
  })
})

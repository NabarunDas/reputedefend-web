import { describe, expect, it } from "vitest"
import { formatTelloyaPeriodLabel } from "./period-label"

describe("Telloya usage period labels", () => {
  it("keeps the start month when a billing period crosses months", () => {
    expect(formatTelloyaPeriodLabel("2026-12-21T00:00:00.000Z", "2027-01-21T00:00:00.000Z"))
      .toBe("21 Dec 2026–21 Jan 2027")
  })

  it("keeps both days in the same month", () => {
    expect(formatTelloyaPeriodLabel("2026-12-01T00:00:00.000Z", "2026-12-31T00:00:00.000Z"))
      .toBe("1–31 Dec 2026")
  })

  it("does not collapse a same-day range to an empty label", () => {
    expect(formatTelloyaPeriodLabel("2026-12-21T00:00:00.000Z", "2026-12-21T00:00:00.000Z"))
      .toBe("21 Dec 2026")
  })

  it("returns null when either bound is missing", () => {
    expect(formatTelloyaPeriodLabel("2026-12-21T00:00:00.000Z", null)).toBeNull()
    expect(formatTelloyaPeriodLabel(undefined, "2027-01-21T00:00:00.000Z")).toBeNull()
  })
})

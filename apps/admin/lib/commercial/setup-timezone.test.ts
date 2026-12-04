import { describe, expect, it } from "vitest"
import {
  isIanaTimeZone,
  utcIsoToZonedLocal,
  zonedLocalToUtcIso,
} from "./setup-timezone"

describe("setup timezone conversion", () => {
  it("accepts IANA names and rejects malformed zones", () => {
    expect(isIanaTimeZone("Europe/London")).toBe(true)
    expect(isIanaTimeZone("UTC")).toBe(true)
    expect(isIanaTimeZone("Not/AZone")).toBe(false)
    expect(isIanaTimeZone("Europe/London; DROP TABLE")).toBe(false)
    expect(isIanaTimeZone("")).toBe(false)
  })

  it("converts winter and summer London local times without using the host timezone", () => {
    expect(zonedLocalToUtcIso("2026-12-10T15:00", "Europe/London")).toBe("2026-12-10T15:00:00.000Z")
    expect(zonedLocalToUtcIso("2026-07-10T15:00", "Europe/London")).toBe("2026-07-10T14:00:00.000Z")
    expect(utcIsoToZonedLocal("2026-07-10T14:00:00.000Z", "Europe/London")).toBe("2026-07-10T15:00")
  })

  it("rejects malformed local datetimes", () => {
    expect(zonedLocalToUtcIso("not-a-date", "Europe/London")).toBeNull()
    expect(zonedLocalToUtcIso("2026-13-40T99:99", "Europe/London")).toBeNull()
    expect(zonedLocalToUtcIso("2026-12-10T15:00", "Not/AZone")).toBeNull()
    expect(utcIsoToZonedLocal("nope", "Europe/London")).toBeNull()
  })
})

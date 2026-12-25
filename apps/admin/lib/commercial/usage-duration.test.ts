import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { formatAllowanceDuration, formatIncludedMinutes, formatProviderBillingMinutes } from "./usage-duration"

const root = new URL("../../../../", import.meta.url)

function read(path: string): string {
  return readFileSync(new URL(path, root), "utf8")
}

describe("Admin usage duration presentation", () => {
  it("formats allowance and call duration from seconds, not rounded minutes", () => {
    expect(formatAllowanceDuration(0)).toBe("0 sec")
    expect(formatAllowanceDuration(15)).toBe("15 sec")
    expect(formatAllowanceDuration(40)).toBe("40 sec")
    expect(formatAllowanceDuration(48)).toBe("48 sec")
    expect(formatAllowanceDuration(90)).toBe("1 min 30 sec")
    expect(formatIncludedMinutes(120)).toBe("120 min")
    expect(formatProviderBillingMinutes(2)).toBe("2 provider min")
  })

  it("keeps Admin call-duration surfaces on recorded seconds", () => {
    const voiceHealth = read("apps/admin/app/operations/telloya/voice-health.tsx")
    const setup = read("apps/admin/app/commercial/setup/managed-number-setup.tsx")
    const decisionHttp = read("apps/admin/lib/commercial/managed-routing-http.ts")
    expect(voiceHealth).toContain("formatAllowanceDuration(call.durationSeconds)")
    expect(setup).toContain("formatAllowanceDuration(call.durationSeconds)")
    expect(decisionHttp).toContain("usedSeconds")
    expect(decisionHttp).not.toMatch(/usedSeconds:\s*usedMinutes\s*\*\s*60/)
    expect(voiceHealth).not.toContain("${call.durationSeconds}s")
    expect(setup).not.toContain("${call.durationSeconds}s")
  })

  it("does not treat offer included minutes as consumption", () => {
    const offerWorkspace = read("apps/admin/app/enquiries/telloya-offer-workspace.tsx")
    expect(offerWorkspace).toContain("includedMinutes")
    expect(offerWorkspace).not.toContain("usedSeconds")
    expect(offerWorkspace).not.toContain("usedMinutes")
  })
})

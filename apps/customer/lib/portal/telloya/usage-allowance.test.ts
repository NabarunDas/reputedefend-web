import { describe, expect, it } from "vitest"
import { telloyaUsageFixture } from "./fixtures"
import { additionalAiMinutesCopy, authorisedExtraMinutes, usageAllowanceNote } from "./usage-allowance"

const base = telloyaUsageFixture("active")

describe("usage allowance wording", () => {
  it("keeps an accepted extra allowance open when the included seconds are used", () => {
    const note = usageAllowanceNote({
      ...base,
      usedMinutes: 120,
      remainingMinutes: 0,
      usedSeconds: 7200,
      remainingSeconds: 0,
    })
    expect(authorisedExtraMinutes(base)).toBe(40)
    expect(note).toMatch(/Accepted additional minutes may still be available, up to 40 extra minutes/i)
    expect(note).toMatch(/The included allowance is used/i)
    expect(note).toMatch(/A call already connected can finish/i)
    expect(note).toMatch(/No charge is taken here/i)
    expect(note).toMatch(/proposed figure/i)
    expect(note).not.toMatch(/waits for a new allowance/i)
  })

  it("says another call can start while completed use is inside the accepted extra minutes", () => {
    const note = usageAllowanceNote({
      ...base,
      usedMinutes: 121,
      remainingMinutes: 0,
      usedSeconds: 7260,
      remainingSeconds: 0,
    })
    expect(note).toMatch(/still inside the accepted additional minutes/i)
    expect(note).toMatch(/Another call can start/i)
    expect(note).toMatch(/No charge is taken here/i)
    expect(note).not.toMatch(/waits/i)
  })

  it("withholds a decision on the extra-minute boundary", () => {
    const note = usageAllowanceNote({
      ...base,
      usedMinutes: 121,
      remainingMinutes: 0,
      usedSeconds: 7260,
      remainingSeconds: 0,
      overageCapMinor: 25,
    })
    expect(authorisedExtraMinutes({ ...base, overageCapMinor: 25 })).toBe(1)
    expect(note).toMatch(/at the accepted additional limit/i)
    expect(note).toMatch(/proposed figure/i)
    expect(note).not.toMatch(/waits/i)
  })

  it("blocks the next call once recorded use is past the accepted limit", () => {
    const note = usageAllowanceNote({
      ...base,
      usedMinutes: 122,
      remainingMinutes: 0,
      usedSeconds: 7320,
      remainingSeconds: 0,
      overageCapMinor: 25,
    })
    expect(note).toMatch(/above the accepted additional limit/i)
    expect(note).toMatch(/waits until a new allowance or an accepted limit is available/i)
    expect(note).toMatch(/A call already connected can finish/i)
    expect(note).toMatch(/No charge is taken here/i)
  })

  it("waits for a new allowance when additional minutes were not accepted", () => {
    const note = usageAllowanceNote({
      ...base,
      usedMinutes: 124,
      remainingMinutes: 0,
      usedSeconds: 7440,
      remainingSeconds: 0,
      overageOptIn: false,
      overageCapMinor: null,
    })
    expect(note).toMatch(/above the included allowance/i)
    expect(note).toMatch(/Another call waits for a new allowance/i)
    expect(note).toMatch(/No charge is taken here/i)
    expect(note).not.toMatch(/proposed figure/i)
  })

  it("withholds a decision when only whole minutes are known", () => {
    const note = usageAllowanceNote({
      ...base,
      usedMinutes: 120,
      remainingMinutes: 0,
      usedSeconds: null,
      remainingSeconds: null,
      overageOptIn: false,
      overageCapMinor: null,
    })
    expect(note).toMatch(/cannot tell whether a few unused seconds remain/i)
    expect(note).toMatch(/A call already connected can finish/i)
    expect(note).not.toMatch(/waits for a new allowance/i)
  })

  it("withholds a decision when additional usage settings are unknown", () => {
    const note = usageAllowanceNote({
      ...base,
      usedMinutes: 120,
      remainingMinutes: 0,
      usedSeconds: 7200,
      remainingSeconds: 0,
      overageOptIn: null,
      overageRateMinor: null,
      overageCapMinor: null,
    })
    expect(note).toMatch(/cannot tell whether another call can start/i)
    expect(note).not.toMatch(/waits/i)
    expect(note).not.toMatch(/can start while/i)
  })

  it("does not infer plan exclusion from a missing or unauthorised rate", () => {
    expect(additionalAiMinutesCopy({ overageOptIn: false, overageRateMinor: 25 })).toMatch(
      /Additional AI minutes have not been authorised for this subscription/,
    )
    expect(additionalAiMinutesCopy({ overageOptIn: false, overageRateMinor: null })).toMatch(
      /Additional AI minutes have not been authorised for this subscription/,
    )
    expect(additionalAiMinutesCopy({ overageOptIn: false, overageRateMinor: null })).not.toMatch(/not accepted on this plan/)
    expect(additionalAiMinutesCopy({ overageOptIn: null, overageRateMinor: 25 })).toMatch(/unavailable right now/)
    expect(additionalAiMinutesCopy({ overageOptIn: true, overageRateMinor: 25 })).toMatch(/AI receptionist allowance/)
  })
})

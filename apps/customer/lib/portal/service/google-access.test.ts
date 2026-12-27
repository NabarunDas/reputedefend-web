import { describe, expect, it } from "vitest"
import { googleAccessStatusLabel, presentGoogleAccess } from "./google-access"

describe("Google Manager access presentation", () => {
  it("does not invent current access from a missing record or a later work stage", () => {
    expect(presentGoogleAccess({
      serviceTrack: "GUIDED",
      loaded: true,
      locationName: "High Street",
      permissionRecorded: false,
    })).toBe("not_applicable")
    expect(presentGoogleAccess({
      serviceTrack: "MANAGED",
      loaded: false,
      locationName: "High Street",
      permissionRecorded: true,
    })).toBe("unknown")
    expect(presentGoogleAccess({
      serviceTrack: "MANAGED",
      loaded: true,
      locationName: null,
      permissionRecorded: true,
    })).toBe("unavailable")
    expect(presentGoogleAccess({
      serviceTrack: "MANAGED",
      loaded: true,
      locationName: "High Street",
      permissionRecorded: false,
    })).toBe("not_yet_required")
    expect(presentGoogleAccess({
      serviceTrack: "MANAGED",
      loaded: true,
      locationName: "High Street",
      permissionRecorded: false,
      historicalActivation: true,
    })).toBe("unknown")
    expect(presentGoogleAccess({
      serviceTrack: "MANAGED",
      loaded: true,
      locationName: "High Street",
      permissionRecorded: false,
      historicalActivation: true,
      google: { status: "unverified" },
    })).toBe("unverified")
    expect(presentGoogleAccess({
      serviceTrack: "MANAGED",
      loaded: true,
      locationName: "High Street",
      permissionRecorded: false,
      google: { status: "unverified" },
    })).toBe("not_yet_required")
    expect(presentGoogleAccess({
      serviceTrack: "MANAGED",
      loaded: true,
      locationName: "High Street",
      permissionRecorded: false,
      historicalActivation: true,
      google: { status: "verified" },
    })).toBe("verified")
    expect(presentGoogleAccess({
      serviceTrack: "MANAGED",
      loaded: true,
      locationName: "High Street",
      permissionRecorded: true,
    })).toBe("unknown")
    expect(presentGoogleAccess({
      serviceTrack: "MANAGED",
      loaded: true,
      locationName: "High Street",
      permissionRecorded: true,
      google: { status: "verified" },
    })).toBe("verified")
    expect(presentGoogleAccess({
      serviceTrack: "MANAGED",
      loaded: true,
      locationName: "High Street",
      permissionRecorded: true,
      google: { status: "revoked" },
    })).toBe("revoked")
    expect(googleAccessStatusLabel("unknown")).toBe("Status not yet confirmed")
    expect(googleAccessStatusLabel("not_yet_required")).toBe("Not required yet")
  })
})

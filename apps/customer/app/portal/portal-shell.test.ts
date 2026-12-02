import { describe, expect, it } from "vitest"
import { selectPortalShell, workspaceHeading } from "./portal-shell"

describe("portal shells", () => {
  it("keeps setup progress out of the Recovery navigation", () => {
    expect(selectPortalShell("/portal/onboarding", true)).toBe("telloya")
    expect(selectPortalShell("/portal/onboarding", false)).toBe("legacy")
    expect(workspaceHeading("/portal/onboarding", "telloya")).toEqual({ product: "Telloya", destination: "Setup progress" })
    expect(selectPortalShell("/portal/onboarding/offer/VC-26-W6WUPJ", true)).toBe("telloya")
    expect(workspaceHeading("/portal/onboarding/offer/VC-26-W6WUPJ", "telloya")).toEqual({ product: "Telloya", destination: "Your offer" })
    expect(selectPortalShell("/portal/onboarding/setup", true)).toBe("telloya")
    expect(selectPortalShell("/portal/recovery", true)).toBe("recovery")
    expect(selectPortalShell("/portal/cases", true)).toBe("recovery")
    expect(selectPortalShell("/portal/guard", true)).toBe("guard")
    expect(selectPortalShell("/portal/account", true)).toBe("account")
    expect(selectPortalShell("/portal/products", true)).toBe("launcher")
    expect(selectPortalShell("/portal/telloya", true)).toBe("telloya")
    expect(selectPortalShell("/portal/telloya/calls", true)).toBe("telloya")
    expect(workspaceHeading("/portal/telloya", "telloya")).toEqual({ product: "Telloya", destination: "Dashboard" })
    expect(workspaceHeading("/portal/telloya/enquiries", "telloya")).toEqual({ product: "Telloya", destination: "Enquiries" })
    expect(workspaceHeading("/portal/telloya/usage", "telloya")).toEqual({ product: "Telloya", destination: "Usage" })
    expect(workspaceHeading("/portal/telloya/settings", "telloya")).toEqual({ product: "Telloya", destination: "Settings" })
  })
})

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
  })
})

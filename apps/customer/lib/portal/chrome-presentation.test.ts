import { describe, expect, it } from "vitest"
import { chromeRequestedProduct, mergePortalChromeDecision, presentPortalChrome, recoveryWorkspaceChrome, sharedLinkProduct, telloyaWorkspaceChrome, type PortalChromeDecision } from "./chrome-presentation"

function decision(patch: Partial<PortalChromeDecision> = {}): PortalChromeDecision {
  return {
    pathname: "/portal/messages",
    requestedProduct: null,
    telloyaResolved: false,
    telloyaEntitled: false,
    phase: "unknown",
    setupReferences: [],
    dashboardPreview: false,
    ...patch,
  }
}

describe("portal chrome presentation", () => {
  it("uses one predicate for the Telloya header and compact footer", () => {
    expect(telloyaWorkspaceChrome("/portal/telloya/usage", null, false)).toBe(true)
    expect(telloyaWorkspaceChrome("/portal/messages", "telloya", true)).toBe(true)
    expect(telloyaWorkspaceChrome("/portal/messages", "telloya", false)).toBe(false)
    expect(telloyaWorkspaceChrome("/portal/account/visual", "telloya", false)).toBe(true)
    expect(telloyaWorkspaceChrome("/portal/payments", "recovery", true)).toBe(false)
    expect(telloyaWorkspaceChrome("/portal/cases", null, true)).toBe(false)
    expect(telloyaWorkspaceChrome("/portal/onboarding/setup", null, false)).toBe(true)
    expect(telloyaWorkspaceChrome("/portal/onboarding", null, false)).toBe(false)
    expect(telloyaWorkspaceChrome("/portal/onboarding", "telloya", false)).toBe(true)
    expect(telloyaWorkspaceChrome("/portal/onboarding/offer/VC-26-W6WUPJ", null, false)).toBe(false)
    expect(telloyaWorkspaceChrome("/portal/onboarding/offer/VC-26-W6WUPJ", "telloya", false)).toBe(true)
    expect(recoveryWorkspaceChrome("/portal/recovery", null)).toBe(true)
    expect(recoveryWorkspaceChrome("/portal/cases", null)).toBe(true)
    expect(recoveryWorkspaceChrome("/portal/permissions", null)).toBe(true)
    expect(recoveryWorkspaceChrome("/portal/payments", "recovery")).toBe(true)
    expect(recoveryWorkspaceChrome("/portal/payments", "telloya")).toBe(false)
    expect(recoveryWorkspaceChrome("/portal/account", null)).toBe(false)
    expect(recoveryWorkspaceChrome("/portal/messages", "guard")).toBe(false)
  })

  it("uses the loaded offer product when a Telloya proposal URL has no query", () => {
    expect(chromeRequestedProduct({
      pathname: "/portal/onboarding/offer/VC-26-W6WUPJ",
      explicitQuery: false,
      queryProduct: null,
      snapshotProduct: "telloya",
      snapshotPathname: "/portal/onboarding/offer/VC-26-W6WUPJ",
    })).toBe("telloya")
    expect(chromeRequestedProduct({
      pathname: "/portal/onboarding/offer/VC-26-W6WUPJ",
      explicitQuery: false,
      queryProduct: null,
      snapshotProduct: null,
      snapshotPathname: "/portal/onboarding/offer/VC-26-W6WUPJ",
    })).toBeNull()
    expect(chromeRequestedProduct({
      pathname: "/portal/onboarding/offer/VC-26-W6WUPJ",
      explicitQuery: true,
      queryProduct: "recovery",
      snapshotProduct: "telloya",
      snapshotPathname: "/portal/onboarding/offer/VC-26-W6WUPJ",
    })).toBe("recovery")
    expect(chromeRequestedProduct({
      pathname: "/portal/messages",
      explicitQuery: false,
      queryProduct: null,
      snapshotProduct: "telloya",
      snapshotPathname: "/portal/onboarding/offer/VC-26-W6WUPJ",
    })).toBeNull()
  })

  it("carries Telloya from an authoritative proposal onto Account without a query", () => {
    expect(sharedLinkProduct("/portal/onboarding/offer/VC-26-W6WUPJ", "telloya", false)).toBe("telloya")
    expect(sharedLinkProduct("/portal/onboarding/offer/VC-26-W6WUPJ", null, false)).toBeNull()
    expect(sharedLinkProduct("/portal/messages", null, false)).toBeNull()
    expect(sharedLinkProduct("/portal/telloya/usage", null, false)).toBe("telloya")
  })

  it("paints an entitled shared URL as Telloya and a denial as the account shell", () => {
    const granted = decision({ pathname: "/portal/account", requestedProduct: "telloya", telloyaResolved: true, telloyaEntitled: true, phase: "operational" })
    const entitled = presentPortalChrome({
      pathname: "/portal/account",
      requested: "telloya",
      decision: granted,
      held: granted,
    })
    expect(entitled.product).toBe("telloya")
    expect(entitled.phase).toBe("operational")
    expect(entitled.pendingVerification).toBe(false)

    const refusal = decision({ pathname: "/portal/account", requestedProduct: "telloya", telloyaResolved: true })
    const denied = presentPortalChrome({
      pathname: "/portal/account",
      requested: "telloya",
      decision: refusal,
      held: refusal,
    })
    expect(denied.product).toBeNull()
    expect(denied.pendingVerification).toBe(false)
  })

  it("keeps a verified Telloya phase across a shared URL before the next server decision", () => {
    const presented = presentPortalChrome({
      pathname: "/portal/messages",
      requested: "telloya",
      decision: decision({ pathname: "/portal/telloya/usage", telloyaResolved: true, telloyaEntitled: true, phase: "setup", setupReferences: ["VC-26-W6WUPJ"] }),
      held: decision({ pathname: "/portal/telloya/usage", telloyaResolved: true, telloyaEntitled: true, phase: "setup", setupReferences: ["VC-26-W6WUPJ"] }),
    })
    expect(presented.shellPath).toBe("/portal/messages")
    expect(presented.product).toBe("telloya")
    expect(presented.phase).toBe("setup")
    expect(presented.setupReferences).toEqual(["VC-26-W6WUPJ"])
    expect(presented.pendingVerification).toBe(true)
  })

  it("holds the previous shell while an unverified Telloya query is checked", () => {
    const presented = presentPortalChrome({
      pathname: "/portal/messages",
      requested: "telloya",
      decision: decision({ pathname: "/portal/cases" }),
      held: decision({ pathname: "/portal/cases" }),
    })
    expect(presented.pendingVerification).toBe(true)
    expect(presented.shellPath).toBe("/portal/cases")
    expect(presented.product).toBeNull()
  })

  it("leaves Telloya immediately for Recovery and does not let an unchecked page erase a grant", () => {
    const left = presentPortalChrome({
      pathname: "/portal/cases",
      requested: null,
      decision: decision({ pathname: "/portal/telloya", telloyaResolved: true, telloyaEntitled: true, phase: "operational" }),
      held: decision({ pathname: "/portal/telloya", telloyaResolved: true, telloyaEntitled: true, phase: "operational" }),
    })
    expect(left.shellPath).toBe("/portal/cases")
    expect(left.product).toBeNull()

    const merged = mergePortalChromeDecision(
      decision({ pathname: "/portal/telloya", telloyaResolved: true, telloyaEntitled: true, phase: "operational", setupReferences: ["VC-26-W6WUPJ"] }),
      decision({ pathname: "/portal/cases" }),
    )
    expect(merged.telloyaEntitled).toBe(true)
    expect(merged.phase).toBe("operational")
    expect(merged.pathname).toBe("/portal/cases")

    const denied = mergePortalChromeDecision(
      merged,
      decision({ pathname: "/portal/messages", requestedProduct: "telloya", telloyaResolved: true }),
    )
    expect(denied.telloyaEntitled).toBe(false)
  })

  it("does not inherit Telloya on a neutral shared URL", () => {
    const granted = decision({ pathname: "/portal/telloya", telloyaResolved: true, telloyaEntitled: true, phase: "operational" })
    const presented = presentPortalChrome({
      pathname: "/portal/messages",
      requested: null,
      decision: granted,
      held: granted,
    })
    expect(presented.product).toBeNull()
    expect(presented.shellPath).toBe("/portal/messages")
    expect(presented.pendingVerification).toBe(false)
  })

  it("revalidates a native Telloya URL instead of reusing the layout's first decision", () => {
    const original = decision({ pathname: "/portal/telloya", telloyaResolved: true, telloyaEntitled: true, phase: "operational" })
    const newer = decision({
      pathname: "/portal/onboarding/setup",
      telloyaResolved: true,
      telloyaEntitled: true,
      phase: "setup",
      setupReferences: ["VC-26-W6WUPJ"],
    })
    const presented = presentPortalChrome({
      pathname: "/portal/telloya",
      requested: null,
      decision: original,
      held: newer,
    })
    expect(presented.phase).toBe("setup")
    expect(presented.setupReferences).toEqual(["VC-26-W6WUPJ"])
    expect(presented.pendingVerification).toBe(true)
    expect(presented.shellPath).toBe("/portal/telloya")
  })

  it("asks for a phase when Recovery opens native Telloya without a grant", () => {
    const cases = decision({ pathname: "/portal/cases" })
    const presented = presentPortalChrome({
      pathname: "/portal/telloya",
      requested: null,
      decision: cases,
      held: cases,
    })
    expect(presented.pendingVerification).toBe(true)
    expect(presented.shellPath).toBe("/portal/cases")
  })

  it("keeps Telloya chrome after activation and suspension across workspace and shared URLs", () => {
    for (const phase of ["operational", "history"] as const) {
      for (const pathname of ["/portal/telloya", "/portal/telloya/calls", "/portal/telloya/enquiries", "/portal/telloya/usage"]) {
        const granted = decision({ pathname, telloyaResolved: true, telloyaEntitled: true, phase })
        const presented = presentPortalChrome({
          pathname,
          requested: null,
          decision: granted,
          held: granted,
        })
        expect(presented.phase).toBe(phase)
        expect(presented.shellPath).toBe(pathname)
        expect(presented.pendingVerification).toBe(false)
      }
      const messages = decision({ pathname: "/portal/messages", requestedProduct: "telloya", telloyaResolved: true, telloyaEntitled: true, phase })
      const shared = presentPortalChrome({
        pathname: "/portal/messages",
        requested: "telloya",
        decision: messages,
        held: messages,
      })
      expect(shared.product).toBe("telloya")
      expect(shared.phase).toBe(phase)
      const account = decision({ pathname: "/portal/account", requestedProduct: "telloya", telloyaResolved: true, telloyaEntitled: true, phase })
      const accountChrome = presentPortalChrome({
        pathname: "/portal/account",
        requested: "telloya",
        decision: account,
        held: account,
      })
      expect(accountChrome.product).toBe("telloya")
      expect(accountChrome.phase).toBe(phase)
    }
  })

  it("does not fall back to the generic account shell when a Telloya read is still unresolved", () => {
    const unresolved = presentPortalChrome({
      pathname: "/portal/telloya",
      requested: null,
      decision: decision({ pathname: "/portal/telloya" }),
      held: decision({ pathname: "/portal/telloya" }),
    })
    expect(unresolved.shellPath).toBe("/portal/telloya")
    expect(unresolved.pendingVerification).toBe(true)
  })

  it("clears Telloya chrome when the fresh read denies it", () => {
    const denied = presentPortalChrome({
      pathname: "/portal/telloya",
      requested: null,
      decision: decision({ pathname: "/portal/cases" }),
      held: decision({ pathname: "/portal/telloya", telloyaResolved: true, telloyaEntitled: false }),
    })
    expect(denied.product).toBeNull()
    expect(denied.shellPath).toBe("/portal/account")
    expect(denied.pendingVerification).toBe(false)
  })
})

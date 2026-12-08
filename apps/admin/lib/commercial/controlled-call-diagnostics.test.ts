import { describe, expect, it } from "vitest"
import { classifyControlledCallFault, controlledCallFaultMessage, staffControlledCallMessage } from "./controlled-call-diagnostics"

describe("controlled call failure messages", () => {
  it("keeps security, signalling, audio-path and microphone failures distinct", () => {
    expect(classifyControlledCallFault(new TypeError("Failed to fetch"), { contentSecurityBlocked: true, iceFailed: false })).toBe("csp")
    expect(classifyControlledCallFault(new Error("gateway WHIP POST failed: 401 no"), { contentSecurityBlocked: false, iceFailed: false })).toBe("signalling")
    expect(classifyControlledCallFault(new Error("closed"), { contentSecurityBlocked: false, iceFailed: true })).toBe("ice")
    const denied = new Error("Permission denied")
    denied.name = "NotAllowedError"
    expect(classifyControlledCallFault(denied, { contentSecurityBlocked: false, iceFailed: false })).toBe("microphone")
    expect(controlledCallFaultMessage("csp")).not.toBe(controlledCallFaultMessage("signalling"))
    expect(controlledCallFaultMessage("signalling")).not.toBe(controlledCallFaultMessage("ice"))
    expect(controlledCallFaultMessage("ice")).not.toBe(controlledCallFaultMessage("microphone"))
  })

  it("does not repeat a provider body or a connection token", () => {
    const secret = "join-token-value-123456"
    const error = new Error(`gateway WHIP POST failed: 500 Bearer ${secret}`)
    const message = staffControlledCallMessage(error, { contentSecurityBlocked: false, iceFailed: false })
    expect(message).toMatch(/audio signalling/)
    expect(message).not.toContain(secret)
    expect(message).not.toContain("Bearer")
    expect(message).not.toContain("500")
  })
})

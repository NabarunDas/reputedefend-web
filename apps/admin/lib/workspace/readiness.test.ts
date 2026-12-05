import { describe, expect, it } from "vitest"
import { classifySwitch } from "./readiness"

describe("integration readiness classification", () => {
  it("distinguishes a missing switch, an explicit off, and an enabled switch", () => {
    expect(classifySwitch(undefined, false)).toBe("missing_configuration")
    expect(classifySwitch("false", false)).toBe("intentionally_disabled")
    expect(classifySwitch("true", true)).toBe("enabled")
  })

  it("does not call a true switch healthy when a prerequisite is still missing", () => {
    expect(classifySwitch("true", false, false)).toBe("missing_prerequisites")
  })

  it("does not treat an unrecognised value as off or on", () => {
    expect(classifySwitch("yes", false)).toBe("unknown")
  })
})

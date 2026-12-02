import { describe, expect, it } from "vitest"
import { telloyaCallbackHref } from "./callback"

describe("telloyaCallbackHref", () => {
  it("accepts digit telephone targets and rejects opaque provider-looking values", () => {
    expect(telloyaCallbackHref("+44 7700 900123")).toBe("tel:+447700900123")
    expect(telloyaCallbackHref("07700 900123")).toBe("tel:07700900123")
    expect(telloyaCallbackHref("call_abc123")).toBeNull()
    expect(telloyaCallbackHref("not-a-number")).toBeNull()
    expect(telloyaCallbackHref(null)).toBeNull()
  })
})

import { describe, expect, it } from "vitest"
import {
  ACCOUNT_UNAVAILABLE_PAGE_COPY,
  accountDestinationFromLoadedStatus,
} from "./account-unavailable"

describe("accountDestinationFromLoadedStatus", () => {
  it("keeps login fail-closed and uses the same unavailable destination for missing and unauthorised", () => {
    expect(accountDestinationFromLoadedStatus("unauthenticated")).toBe("login")
    expect(accountDestinationFromLoadedStatus("ready")).toBe("ready")
    expect(accountDestinationFromLoadedStatus("unavailable")).toBe("unavailable")
    expect(accountDestinationFromLoadedStatus("forbidden")).toBe("unavailable")
    expect(accountDestinationFromLoadedStatus("unknown")).toBe("unavailable")
  })

  it("uses one neutral sentence that does not disclose another account", () => {
    expect(ACCOUNT_UNAVAILABLE_PAGE_COPY).toBe(
      "This page isn’t available for your account. You can return to your setup or contact support.",
    )
    expect(ACCOUNT_UNAVAILABLE_PAGE_COPY).not.toMatch(/Willowbrook|Hawthorn|VC-|TY-|exists|unauthorised|unauthorized/i)
  })
})

import { describe, expect, it } from "vitest"

import { unavailableStorageError } from "./backend"

describe("storage RPC errors", () => {
  it("keeps the generic message and a short PostgREST code", () => {
    const error = unavailableStorageError("PGRST202")
    expect(error.message).toBe("Admin authentication storage unavailable")
    expect(error.code).toBe("PGRST202")
    expect(error.message).not.toContain("PGRST202")
  })

  it("drops a provider message that is not a short code", () => {
    const error = unavailableStorageError("dial +447700900123 failed")
    expect(error.message).toBe("Admin authentication storage unavailable")
    expect(error.code).toBe("rpc_error")
    expect(error.message).not.toContain("+447700900123")
  })
})

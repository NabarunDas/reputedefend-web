import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { GENERIC_RESTORATION, verifiedServices } from "./preparation-contract"

const sql = readFileSync(new URL("../../../../supabase/migrations/20261212240000_telloya_connection_preparation_contract_v1.sql", import.meta.url), "utf8")

describe("connection preparation contract", () => {
  it("uses only published services with a concrete restoration", () => {
    expect(verifiedServices().map(service => `${service.slug}:${service.serviceName}`).sort()).toEqual([
      "3cx:3CX service",
      "bt-business:Traditional business phone line",
      "eight-x-eight:8x8 service",
      "gamma:Gamma service",
    ])
    for (const service of verifiedServices()) {
      expect(service.restoration).not.toBe(GENERIC_RESTORATION)
      expect(service.restoration.startsWith("Ask your current provider")).toBe(false)
      expect(service.activationTemplate).toContain("{number}")
      expect(sql).toContain(service.slug)
      expect(sql).toContain(service.serviceName)
      expect(sql).toContain(service.restoration)
    }
    expect(sql).not.toContain(GENERIC_RESTORATION)
    expect(sql).not.toMatch(/turn forwarding off\|disable forwarding\|revert forwarding/)
    expect(sql).toContain("originalSettingsKept")
    expect(sql).toContain("restorationKnown")
    expect(sql).toContain("'forwardingVerified', false")
    expect(sql).toContain("provision.state = 'LIVE'")
  })
})

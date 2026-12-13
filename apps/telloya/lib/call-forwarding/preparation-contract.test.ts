import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { applyAnsweringNumber, GENERIC_RESTORATION, verifiedServices } from "./preparation-contract"

const sql = readFileSync(new URL("../../../../supabase/migrations/20261213000000_telloya_connection_preparation_contract_v1.sql", import.meta.url), "utf8")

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
    const gamma = verifiedServices().find(service => service.slug === "gamma")
    const bt = verifiedServices().find(service => service.slug === "bt-business")
    expect(gamma?.activationTemplate).not.toMatch(/test call/i)
    expect(gamma?.activationTemplate).toContain("Incoming Call Handling")
    expect(bt?.lineType).toBe("landline")
    expect(bt?.activationTemplate).not.toMatch(/Digital Voice|Call Director/)
    expect(bt?.restoration).not.toMatch(/digital services/i)
    const formatted = applyAnsweringNumber(bt?.activationTemplate ?? "", "+441632960111")
    expect(formatted).toContain("*61*+441632960111#")
    expect(formatted).not.toContain("**61*")
    expect(formatted).not.toContain("{number}")
    expect(sql).toContain("evidence_basis = 'guide'")
    expect(sql).toContain("evidence_basis IS DISTINCT FROM 'assisted'")
  })
})

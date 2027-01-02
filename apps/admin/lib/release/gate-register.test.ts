import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { GATE_REGISTER, gateRegisterByStatus, hostedOrOwnerItems, type GateVerdict } from "./gate-register"
import { item } from "./readiness"

const registerDoc = readFileSync(
  new URL("../../../../docs/admin/production-readiness-gates.md", import.meta.url),
  "utf8",
)

describe("issue #672 remaining-gates register", () => {
  it("accounts for every item exactly once and keeps Gate A/B/C unpassed in the readiness model", () => {
    const ids = GATE_REGISTER.map(entry => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(GATE_REGISTER.every(entry => entry.evidence.trim().length > 20)).toBe(true)
    expect(GATE_REGISTER.every(entry => entry.nextAction.trim().length > 10)).toBe(true)
    expect(item("isolation.infra-verification")?.status).toBe("ACTION_REQUIRED")
    expect(item("security.source-runtime-audit")?.status).toBe("ACTION_REQUIRED")
    expect(item("ux.journey-audit")?.status).toBe("ACTION_REQUIRED")
    expect(item("security.source-runtime-audit")?.evidence).toContain("production-readiness-gates.md")
  })

  it("separates source PASS items from hosted and owner work", () => {
    const sourcePass = GATE_REGISTER.filter(entry => entry.evidenceClass === "source" && entry.status === "PASS")
    expect(sourcePass.map(entry => entry.id)).toEqual([
      "G-A-01",
      "G-B-01",
      "G-B-02",
      "G-B-03",
      "G-B-04",
      "G-B-05",
      "G-B-06",
      "G-B-15",
      "G-B-18",
      "G-B-19",
      "G-C-01",
    ])
    expect(GATE_REGISTER.find(entry => entry.id === "G-B-03")?.title).toMatch(/Limited first-party SAST/)
    expect(GATE_REGISTER.find(entry => entry.id === "G-B-04")?.title).toMatch(/Limited first-party credential-shape/)
    expect(GATE_REGISTER.find(entry => entry.id === "G-B-15")?.status).toBe("PASS")
    expect(GATE_REGISTER.find(entry => entry.id === "G-B-18")?.status).toBe("PASS")
    expect(GATE_REGISTER.find(entry => entry.id === "G-B-18")?.title).toMatch(/Comprehensive SAST/)
    expect(GATE_REGISTER.find(entry => entry.id === "G-B-18")?.evidence).toMatch(/Semgrep/)
    expect(GATE_REGISTER.find(entry => entry.id === "G-B-19")?.title).toMatch(/Gitleaks/)
    expect(gateRegisterByStatus("BLOCKED").map(entry => entry.id)).toEqual([
      "G-B-16",
      "G-B-17",
      "G-C-05",
      "G-C-06",
    ])
    expect(hostedOrOwnerItems().every(entry => entry.status !== "PASS" || entry.id === "G-B-07")).toBe(true)
    expect(GATE_REGISTER.find(entry => entry.id === "G-B-07")?.status).toBe("PASS")
    expect(GATE_REGISTER.find(entry => entry.id === "G-B-12")?.nextAction).toContain("Do not restore again")
    expect(GATE_REGISTER.find(entry => entry.id === "G-C-05")?.nextAction).toContain("#697")
    const privilegeOverlay = GATE_REGISTER.find(entry => entry.id === "G-B-06")
    expect(privilegeOverlay?.status).toBe("PASS")
    expect(privilegeOverlay?.evidence).toContain("Dated hosted-201 privilege-overlay checkpoint")
    expect(privilegeOverlay?.evidence).toContain("hosted 208")
    expect(privilegeOverlay?.evidence).toContain("not a claim that the current hosted ledger is still 201")
    const rpcReview = GATE_REGISTER.find(entry => entry.id === "G-B-09")
    expect(rpcReview?.status).toBe("ACTION_REQUIRED")
    expect(rpcReview?.evidenceClass).toBe("hosted")
    expect(rpcReview?.evidence).toContain("Independently verified 1 Jan 2027 overlay apply of 20270101180000")
    expect(rpcReview?.evidence).toContain("Per-function RPC scope remains REVIEW_REQUIRED")
    expect(rpcReview?.evidence).toContain("Never replay 20270101180000")
    expect(rpcReview?.nextAction).toContain("provider-inhibition")
    const browserWalks = GATE_REGISTER.find(entry => entry.id === "G-C-02")
    expect(browserWalks?.status).toBe("ACTION_REQUIRED")
    expect(browserWalks?.evidenceClass).toBe("hosted")
    expect(browserWalks?.evidence).toContain("Independently verified DEV apply of 20261231230000")
    expect(browserWalks?.evidence).toContain("hosted ledger 203 = 202 applied")
    expect(browserWalks?.evidence).toContain("Independently verified 2 January 2027 DEV apply of 20270102160000")
    expect(browserWalks?.evidence).toContain("hosted ledger 208 = 207 applied")
    expect(browserWalks?.evidence).toContain("Historical enquiry review on the ABC Plumbing DEV fixture is PASS")
    expect(browserWalks?.evidence).toContain("not entire G-C-02")
    expect(browserWalks?.evidence).toContain("Remaining signed-in walks still outstanding")
    expect(browserWalks?.evidence).not.toContain("source-only until hosted DEV apply")
  })

  it("lists every register row in the operator document with matching verdicts", () => {
    expect(registerDoc).toContain("issue #672")
    expect(registerDoc).toContain("Do not repeat the completed database restore")
    expect(registerDoc).toContain("Do not start issue #697")
    const counts: Record<GateVerdict, number> = { PASS: 0, BLOCKED: 0, ACTION_REQUIRED: 0 }
    for (const entry of GATE_REGISTER) {
      expect(registerDoc).toContain(`| \`${entry.id}\``)
      expect(registerDoc).toContain(`| ${entry.status} |`)
      counts[entry.status] += 1
    }
    expect(counts.PASS).toBe(12)
    expect(counts.BLOCKED).toBe(4)
    expect(counts.ACTION_REQUIRED).toBe(12)
  })
})

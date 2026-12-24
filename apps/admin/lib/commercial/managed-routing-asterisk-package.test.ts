import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const dialplan = readFileSync(new URL("../../../../infra/asterisk/telloya-managed-routing/dialplan/extensions_telloya_mbn.conf", import.meta.url), "utf8")
const decisionAgi = readFileSync(new URL("../../../../infra/asterisk/telloya-managed-routing/agi/telloya_routing_decision.py", import.meta.url), "utf8")
const timer = readFileSync(new URL("../../../../infra/asterisk/telloya-managed-routing/systemd/telloya-routing-drain.timer", import.meta.url), "utf8")
const pythonRoot = new URL("../../../../infra/asterisk/telloya-managed-routing", import.meta.url)

describe("Asterisk Managed Business Number package", () => {
  it("runs the Python routing tests", () => {
    const result = spawnSync("python3", ["-m", "unittest", "tests.test_routing"], {
      cwd: pythonRoot.pathname,
      encoding: "utf8",
    })
    expect(result.stderr + result.stdout).toMatch(/OK\s*$/)
    expect(result.status).toBe(0)
  })

  it("removes Echo() and keeps mobile ringing, press-1, and a 600-second AI cap", () => {
    expect(dialplan).not.toContain("Echo()")
    expect(dialplan).toContain("Playback(ss-noservice)")
    expect(dialplan).toContain(",15,")
    expect(dialplan).toContain("Read(TELLOYA_DTMF,telloya-rd/accept,1,,1,8)")
    expect(dialplan).not.toContain("Read(TELLOYA_DTMF,beep,")
    expect(dialplan).toContain("U(telloya-mbn-confirm^s^1)")
    expect(dialplan).toContain("Dial(${TELLOYA_MOBILE_DIAL},15,")
    expect(dialplan).toContain("Dial(${TELLOYA_RETELL_DIAL},20,L(600000))")
    expect(dialplan).not.toContain(",180)")
    expect(dialplan).toContain("telloya_routing_decision.py")
    expect(dialplan).toContain("telloya_admit_ai.py")
    expect(dialplan).toContain("telloya_routing_hangup.py")
    expect(dialplan).not.toMatch(/\+\d{10,}/)
    expect(decisionAgi).not.toContain('os.environ.get("TELLOYA_ASSIGNED_NUMBER")')
    expect(decisionAgi).not.toContain("TELLOYA_ROUTING_PURPOSE")
    expect(timer).toContain("telloya-routing-drain.service")
  })
})

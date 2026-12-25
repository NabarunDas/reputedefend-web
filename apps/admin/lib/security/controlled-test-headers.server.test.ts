import { spawn } from "node:child_process"
import { createRequire } from "node:module"
import { once } from "node:events"
import { readFile, rm, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const probeMarker = "/tmp/reputedefend-admin-header-probe-dist"

const require = createRequire(import.meta.url)
const nextBin = require.resolve("next/dist/bin/next")

describe("Next response headers for the controlled test", () => {
  it("serves the signalling origin only on the controlled test documents", async () => {
    const port = 4317
    const origin = `http://127.0.0.1:${port}`
    const root = fileURLToPath(new URL("../..", import.meta.url))
    const tsconfigPath = fileURLToPath(new URL("../../tsconfig.json", import.meta.url))
    const tsconfig = await readFile(tsconfigPath, "utf8")
    await writeFile(probeMarker, ".next/header-probe")
    const server = spawn(process.execPath, [nextBin, "dev", "--hostname", "127.0.0.1", "--port", String(port)], {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", ADMIN_AUTH_ENABLED: "false" },
    })
    let log = ""
    server.stdout?.on("data", chunk => { log += chunk })
    server.stderr?.on("data", chunk => { log += chunk })
    try {
      let ready = false
      for (let attempt = 0; attempt < 90; attempt += 1) {
        if (server.exitCode !== null) throw new Error(`Admin dev server exited: ${log.slice(-2000)}`)
        try {
          ready = (await fetch(`${origin}/login`, { redirect: "manual" })).status > 0
        } catch { /* The dev server is still booting. */ }
        if (ready) break
        await new Promise(resolve => setTimeout(resolve, 1000))
      }
      expect(ready, log.slice(-2000)).toBe(true)
      const login = await fetch(`${origin}/login`, { redirect: "manual" })
      const loginPolicy = login.headers.get("content-security-policy") ?? ""
      expect(loginPolicy).toContain("connect-src 'self' https://*.amazonaws.com")
      expect(loginPolicy).not.toContain("retellai")
      expect(login.headers.get("permissions-policy")).toBe("camera=(), microphone=(), geolocation=()")
      expect((loginPolicy.match(/connect-src/g) ?? []).length).toBe(1)
      for (const path of ["/commercial/setup", "/telloya/setup", "/workspace/preview/telloya/setup"]) {
        const response = await fetch(`${origin}${path}`, { redirect: "manual" })
        const policy = response.headers.get("content-security-policy") ?? ""
        expect(policy, path).toContain("connect-src 'self' https://*.amazonaws.com https://challenges.cloudflare.com https://api.retellai.com")
        expect(policy, path).not.toMatch(/wss:|stun:|turn:|https:\/\/\*\.retellai/)
        expect((policy.match(/connect-src/g) ?? []).length, path).toBe(1)
        expect(response.headers.get("permissions-policy"), path).toBe("camera=(), microphone=(self), geolocation=()")
        expect(policy, path).toContain("default-src 'self'")
        expect(policy, path).toContain("frame-ancestors 'none'")
        expect(policy, path).toContain("frame-src https://challenges.cloudflare.com")
        expect(policy, path).toContain("https://challenges.cloudflare.com")
        expect(policy, path).not.toContain("*.cloudflare.com")
      }
    } finally {
      if (server.exitCode === null) {
        const stopped = once(server, "exit")
        server.kill("SIGTERM")
        await Promise.race([stopped, new Promise(resolve => setTimeout(resolve, 5000))])
      }
      await rm(probeMarker, { force: true }).catch(() => undefined)
      await rm(new URL("../../.next/header-probe", import.meta.url), { recursive: true, force: true }).catch(() => undefined)
      await writeFile(tsconfigPath, tsconfig).catch(() => undefined)
    }
  }, 120000)
})

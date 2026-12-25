import { describe, expect, it } from "vitest"
import { retellSignallingOrigin, turnstileChallengeOrigin } from "../../lib/security/content-security-policy.mjs"

type NextConfigLike = {
  poweredByHeader: boolean
  headers(): Promise<Array<{ source: string; headers: Array<{ key: string; value: string }> }>>
}

/** The configs are plain ESM with no types of their own, so they are loaded by URL. */
async function loadConfig(relativePath: string): Promise<NextConfigLike> {
  const loaded = await import(/* @vite-ignore */ new URL(relativePath, import.meta.url).href)
  return loaded.default as NextConfigLike
}

const adminConfig = await loadConfig("./next.config.mjs")
const customerConfig = await loadConfig("../customer/next.config.mjs")

async function headerMap(config: NextConfigLike) {
  const rules = await config.headers()
  const baseline = rules.find(rule => rule.source === "/:path*")
  expect(baseline).toBeTruthy()
  return Object.fromEntries(baseline!.headers.map(header => [header.key, header.value]))
}

describe("Admin response headers", () => {
  it("keeps every response out of search indexes and out of shared caches", async () => {
    const headers = await headerMap(adminConfig)
    expect(headers["X-Robots-Tag"]).toBe("noindex, nofollow, noarchive")
    expect(headers["Cache-Control"]).toBe("private, no-store, max-age=0")
  })

  it("sets the transport and framing protections a privileged workspace needs", async () => {
    const headers = await headerMap(adminConfig)
    expect(headers["X-Content-Type-Options"]).toBe("nosniff")
    expect(headers["X-Frame-Options"]).toBe("DENY")
    expect(headers["Referrer-Policy"]).toBe("no-referrer")
    expect(headers["Strict-Transport-Security"]).toMatch(/^max-age=\d{8,}$/)
    expect(headers["Permissions-Policy"]).toBe("camera=(), microphone=(), geolocation=()")
  })

  it("allows the microphone only on the controlled test pages", async () => {
    const rules = await adminConfig.headers()
    const customer = await customerConfig.headers()
    expect(customer).toHaveLength(1)
    expect(customer[0].headers.find(header => header.key === "Permissions-Policy")?.value).toBe("camera=(), microphone=(), geolocation=()")
    const allowed = rules.filter(rule => rule.headers.some(header => header.value.includes("microphone=(self)")))
    expect(allowed.map(rule => rule.source)).toEqual([
      "/telloya/setup",
      "/telloya/setup/:path*",
      "/commercial/setup",
      "/commercial/setup/:path*",
      "/workspace/preview/telloya/setup",
      "/workspace/preview/telloya/setup/:path*",
    ])
    for (const rule of allowed) {
      expect(rule.headers.map(header => header.key)).toEqual(["Permissions-Policy", "Content-Security-Policy"])
      expect(rule.headers[0]).toEqual({ key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" })
      const policy = rule.headers[1]?.value ?? ""
      expect(policy).toContain(`connect-src 'self' https://*.amazonaws.com ${turnstileChallengeOrigin} ${retellSignallingOrigin}`)
      expect(policy).not.toContain("wss:")
      expect(policy).not.toContain("stun:")
      expect(policy.match(/https:\/\/api\.retellai\.com/g)).toEqual(["https://api.retellai.com"])
    }
    const baseline = rules.find(rule => rule.source === "/:path*")
    expect(baseline?.headers.find(header => header.key === "Permissions-Policy")?.value).toBe("camera=(), microphone=(), geolocation=()")
    const baselinePolicy = baseline?.headers.find(header => header.key === "Content-Security-Policy")?.value ?? ""
    expect(baselinePolicy).toContain("default-src 'self'")
    expect(baselinePolicy).not.toContain("retellai")
    const customerPolicy = customer[0].headers.find(header => header.key === "Content-Security-Policy")?.value ?? ""
    expect(customerPolicy).not.toContain("retellai")
  })

  it("restricts content to the same origin, with upload, logo and Turnstile as the only exceptions", async () => {
    // Every directive except images must match the customer app. Admin also
    // allows the public ProfileRelaunch logo so a sandboxed email preview can
    // show the stored HTML. No other external image host is permitted.
    // Turnstile is allowed on both apps as an exact challenge origin.
    const admin = await headerMap(adminConfig)
    const customer = await headerMap(customerConfig)
    const directives = Object.fromEntries(
      admin["Content-Security-Policy"].split(";").map(part => part.trim()).filter(Boolean)
        .map(part => [part.split(" ")[0], part]),
    )
    const customerDirectives = Object.fromEntries(
      customer["Content-Security-Policy"].split(";").map(part => part.trim()).filter(Boolean)
        .map(part => [part.split(" ")[0], part]),
    )
    expect(customerDirectives["img-src"]).toBe("img-src 'self' data:")
    expect(directives["img-src"]).toBe("img-src 'self' data: https://profilerelaunch.com")
    for (const [name, value] of Object.entries(customerDirectives)) {
      if (name === "img-src") continue
      expect(directives[name]).toBe(value)
    }
    expect(directives["default-src"]).toBe("default-src 'self'")
    expect(directives["connect-src"]).toBe(`connect-src 'self' https://*.amazonaws.com ${turnstileChallengeOrigin}`)
    expect(directives["frame-src"]).toBe(`frame-src ${turnstileChallengeOrigin}`)
    expect(directives["frame-ancestors"]).toBe("frame-ancestors 'none'")
    expect(directives["object-src"]).toBe("object-src 'none'")
    expect(directives["form-action"]).toBe("form-action 'self'")
    expect(directives["script-src"]).toBe(`script-src 'self' 'unsafe-inline' ${turnstileChallengeOrigin}`)
    expect(directives["script-src-attr"]).toBe("script-src-attr 'none'")
    expect(admin["Content-Security-Policy"]).not.toContain("unsafe-eval")
    expect(admin["Content-Security-Policy"]).not.toContain("*.cloudflare.com")
    expect(admin["Content-Security-Policy"]).not.toMatch(/google|stripe|unsafe-eval/)
  })

  it("does not advertise the framework version", async () => {
    expect(adminConfig.poweredByHeader).toBe(false)
  })
})

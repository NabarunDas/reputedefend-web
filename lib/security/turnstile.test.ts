import { afterEach, describe, expect, it, vi } from "vitest"
import {
  TURNSTILE_ACTIONS,
  TURNSTILE_DUMMY_SECRETS,
  TURNSTILE_DUMMY_SITE_KEYS,
  TURNSTILE_MAX_TOKEN_LENGTH,
  TURNSTILE_SITEVERIFY_URL,
  TURNSTILE_TOKEN_FIELD,
  TURNSTILE_USER_MESSAGE,
} from "./turnstile-public"
import {
  readTurnstileToken,
  turnstileBrowserConfig,
  turnstileProtection,
  verifyTurnstileToken,
  withoutTurnstileToken,
} from "./turnstile"

const readyEnv = {
  NODE_ENV: "test",
  VITEST: "true",
  TELLOYA_TURNSTILE_ENABLED: "true",
  TELLOYA_TURNSTILE_SITE_KEY: "site-telloya-live",
  TELLOYA_TURNSTILE_SECRET_KEY: "secret-telloya-live",
  TELLOYA_TURNSTILE_HOSTNAMES: "telloya.com, www.telloya.com",
  ADMIN_TURNSTILE_ENABLED: "true",
  ADMIN_TURNSTILE_SITE_KEY: "site-admin-live",
  ADMIN_TURNSTILE_SECRET_KEY: "secret-admin-live",
  ADMIN_TURNSTILE_HOSTNAMES: "admin.profilerelaunch.com",
  CUSTOMER_TURNSTILE_ENABLED: "true",
  CUSTOMER_TURNSTILE_SITE_KEY: "site-customer-live",
  CUSTOMER_TURNSTILE_SECRET_KEY: "secret-customer-live",
  CUSTOMER_TURNSTILE_HOSTNAMES: "customer.profilerelaunch.com",
  MARKETING_TURNSTILE_ENABLED: "true",
  MARKETING_TURNSTILE_SITE_KEY: "site-marketing-live",
  MARKETING_TURNSTILE_SECRET_KEY: "secret-marketing-live",
  MARKETING_TURNSTILE_HOSTNAMES: "profilerelaunch.com, www.profilerelaunch.com",
}

function siteverify(body: unknown, ok = true) {
  return vi.fn().mockResolvedValue({
    ok,
    json: async () => body,
  })
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("turnstileProtection", () => {
  it("stays disabled until the app flag is exactly true", () => {
    expect(turnstileProtection("telloya", {})).toEqual({ status: "disabled" })
    expect(turnstileProtection("telloya", { TELLOYA_TURNSTILE_ENABLED: "yes" })).toEqual({ status: "disabled" })
    expect(turnstileBrowserConfig("admin", {})).toEqual({ enabled: false })
  })

  it("fails closed when enabled without a site key, secret, or hostname", () => {
    expect(turnstileProtection("telloya", { TELLOYA_TURNSTILE_ENABLED: "true" })).toEqual({ status: "misconfigured" })
    expect(turnstileProtection("admin", {
      ADMIN_TURNSTILE_ENABLED: "true",
      ADMIN_TURNSTILE_SITE_KEY: "site",
      ADMIN_TURNSTILE_SECRET_KEY: "secret",
    })).toEqual({ status: "misconfigured" })
    expect(turnstileBrowserConfig("customer", { CUSTOMER_TURNSTILE_ENABLED: "true" })).toEqual({ enabled: false })
  })

  it("rejects every official Cloudflare dummy sitekey and secret in production", () => {
    for (const siteKey of TURNSTILE_DUMMY_SITE_KEYS) {
      expect(turnstileProtection("telloya", {
        VERCEL_ENV: "production",
        TELLOYA_TURNSTILE_ENABLED: "true",
        TELLOYA_TURNSTILE_SITE_KEY: siteKey,
        TELLOYA_TURNSTILE_SECRET_KEY: "secret-telloya-live",
        TELLOYA_TURNSTILE_HOSTNAMES: "telloya.com",
      }), siteKey).toEqual({ status: "misconfigured" })
    }
    for (const secret of TURNSTILE_DUMMY_SECRETS) {
      expect(turnstileProtection("admin", {
        VERCEL_ENV: "production",
        ADMIN_TURNSTILE_ENABLED: "true",
        ADMIN_TURNSTILE_SITE_KEY: "site-admin-live",
        ADMIN_TURNSTILE_SECRET_KEY: secret,
        ADMIN_TURNSTILE_HOSTNAMES: "admin.profilerelaunch.com",
      }), secret).toEqual({ status: "misconfigured" })
    }
  })

  it("fails closed for wildcard or URL hostnames when enabled", () => {
    expect(turnstileProtection("telloya", {
      TELLOYA_TURNSTILE_ENABLED: "true",
      TELLOYA_TURNSTILE_SITE_KEY: "site-telloya-live",
      TELLOYA_TURNSTILE_SECRET_KEY: "secret-telloya-live",
      TELLOYA_TURNSTILE_HOSTNAMES: "*.telloya.com",
    })).toEqual({ status: "misconfigured" })
    expect(turnstileProtection("telloya", {
      TELLOYA_TURNSTILE_ENABLED: "true",
      TELLOYA_TURNSTILE_SITE_KEY: "site-telloya-live",
      TELLOYA_TURNSTILE_SECRET_KEY: "secret-telloya-live",
      TELLOYA_TURNSTILE_HOSTNAMES: "https://telloya.com",
    })).toEqual({ status: "misconfigured" })
  })

  it("rejects localhost hostnames in production", () => {
    expect(turnstileProtection("admin", {
      VERCEL_ENV: "production",
      ADMIN_TURNSTILE_ENABLED: "true",
      ADMIN_TURNSTILE_SITE_KEY: "site-admin-live",
      ADMIN_TURNSTILE_SECRET_KEY: "secret-admin-live",
      ADMIN_TURNSTILE_HOSTNAMES: "localhost, admin.profilerelaunch.com",
    })).toEqual({ status: "misconfigured" })
  })

  it("allows dummy keys only in an isolated test runtime", () => {
    expect(turnstileProtection("customer", {
      NODE_ENV: "development",
      CUSTOMER_TURNSTILE_ENABLED: "true",
      CUSTOMER_TURNSTILE_SITE_KEY: TURNSTILE_DUMMY_SITE_KEYS[0],
      CUSTOMER_TURNSTILE_SECRET_KEY: TURNSTILE_DUMMY_SECRETS[0],
      CUSTOMER_TURNSTILE_HOSTNAMES: "customer.profilerelaunch.com",
    })).toEqual({ status: "misconfigured" })
    const testRuntime = turnstileProtection("customer", {
      NODE_ENV: "test",
      CUSTOMER_TURNSTILE_ENABLED: "true",
      CUSTOMER_TURNSTILE_SITE_KEY: TURNSTILE_DUMMY_SITE_KEYS[0],
      CUSTOMER_TURNSTILE_SECRET_KEY: TURNSTILE_DUMMY_SECRETS[0],
      CUSTOMER_TURNSTILE_HOSTNAMES: "customer.profilerelaunch.com",
    })
    expect(testRuntime.status).toBe("ready")
  })

  it("exposes only the public site key to the browser", () => {
    const browser = turnstileBrowserConfig("telloya", readyEnv)
    expect(browser).toEqual({ enabled: true, siteKey: "site-telloya-live" })
    expect(JSON.stringify(browser)).not.toMatch(/secret/i)
  })

  it("lets each app disable Turnstile independently of the others", () => {
    const telloyaOff = { ...readyEnv, TELLOYA_TURNSTILE_ENABLED: "false" }
    expect(turnstileBrowserConfig("telloya", telloyaOff)).toEqual({ enabled: false })
    expect(turnstileProtection("telloya", telloyaOff).status).toBe("disabled")
    expect(turnstileBrowserConfig("admin", telloyaOff)).toEqual({ enabled: true, siteKey: "site-admin-live" })
    expect(turnstileBrowserConfig("customer", telloyaOff)).toEqual({ enabled: true, siteKey: "site-customer-live" })
    expect(turnstileBrowserConfig("marketing", telloyaOff)).toEqual({ enabled: true, siteKey: "site-marketing-live" })

    const adminOff = { ...readyEnv, ADMIN_TURNSTILE_ENABLED: "false" }
    expect(turnstileBrowserConfig("admin", adminOff)).toEqual({ enabled: false })
    expect(turnstileProtection("admin", adminOff).status).toBe("disabled")
    expect(turnstileBrowserConfig("telloya", adminOff)).toEqual({ enabled: true, siteKey: "site-telloya-live" })
    expect(turnstileBrowserConfig("customer", adminOff)).toEqual({ enabled: true, siteKey: "site-customer-live" })
    expect(turnstileBrowserConfig("marketing", adminOff)).toEqual({ enabled: true, siteKey: "site-marketing-live" })

    const customerOff = { ...readyEnv, CUSTOMER_TURNSTILE_ENABLED: "false" }
    expect(turnstileBrowserConfig("customer", customerOff)).toEqual({ enabled: false })
    expect(turnstileProtection("customer", customerOff).status).toBe("disabled")
    expect(turnstileBrowserConfig("telloya", customerOff)).toEqual({ enabled: true, siteKey: "site-telloya-live" })
    expect(turnstileBrowserConfig("admin", customerOff)).toEqual({ enabled: true, siteKey: "site-admin-live" })
    expect(turnstileBrowserConfig("marketing", customerOff)).toEqual({ enabled: true, siteKey: "site-marketing-live" })

    const marketingOff = { ...readyEnv, MARKETING_TURNSTILE_ENABLED: "false" }
    expect(turnstileBrowserConfig("marketing", marketingOff)).toEqual({ enabled: false })
    expect(turnstileProtection("marketing", marketingOff).status).toBe("disabled")
    expect(turnstileBrowserConfig("telloya", marketingOff)).toEqual({ enabled: true, siteKey: "site-telloya-live" })
    expect(turnstileBrowserConfig("admin", marketingOff)).toEqual({ enabled: true, siteKey: "site-admin-live" })
    expect(turnstileBrowserConfig("customer", marketingOff)).toEqual({ enabled: true, siteKey: "site-customer-live" })
  })
})

describe("verifyTurnstileToken", () => {
  it("skips Siteverify when protection is disabled", async () => {
    const fetchImpl = siteverify({ success: true })
    await expect(verifyTurnstileToken({
      app: "telloya",
      action: TURNSTILE_ACTIONS.telloyaEnquiry,
      token: undefined,
      env: {},
      fetchImpl,
    })).resolves.toEqual({ ok: true })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("skips Siteverify for an explicitly disabled app without affecting the others", async () => {
    const cases = [
      { app: "telloya" as const, action: TURNSTILE_ACTIONS.telloyaEnquiry, flag: "TELLOYA_TURNSTILE_ENABLED" },
      { app: "admin" as const, action: TURNSTILE_ACTIONS.adminLogin, flag: "ADMIN_TURNSTILE_ENABLED" },
      { app: "customer" as const, action: TURNSTILE_ACTIONS.customerLogin, flag: "CUSTOMER_TURNSTILE_ENABLED" },
      { app: "marketing" as const, action: TURNSTILE_ACTIONS.marketingEnquiry, flag: "MARKETING_TURNSTILE_ENABLED" },
    ]
    for (const disabled of cases) {
      const env = { ...readyEnv, [disabled.flag]: "false" }
      const fetchImpl = siteverify({
        success: true,
        hostname: "admin.profilerelaunch.com",
        action: TURNSTILE_ACTIONS.adminLogin,
      })
      await expect(verifyTurnstileToken({
        app: disabled.app,
        action: disabled.action,
        token: "token",
        env,
        fetchImpl,
      })).resolves.toEqual({ ok: true })
      expect(fetchImpl, disabled.app).not.toHaveBeenCalled()

      const other = cases.find(item => item.app !== disabled.app)!
      const otherHost = other.app === "telloya"
        ? "telloya.com"
        : other.app === "admin"
          ? "admin.profilerelaunch.com"
          : other.app === "marketing"
            ? "profilerelaunch.com"
            : "customer.profilerelaunch.com"
      fetchImpl.mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, hostname: otherHost, action: other.action }),
      })
      await expect(verifyTurnstileToken({
        app: other.app,
        action: other.action,
        token: "token",
        env,
        fetchImpl,
      })).resolves.toEqual({ ok: true })
      expect(fetchImpl, `${disabled.app} off / ${other.app} on`).toHaveBeenCalled()
      fetchImpl.mockClear()
    }
  })

  it("fails closed when enabled configuration is missing", async () => {
    const fetchImpl = siteverify({ success: true })
    await expect(verifyTurnstileToken({
      app: "admin",
      action: TURNSTILE_ACTIONS.adminLogin,
      token: "token",
      env: { ADMIN_TURNSTILE_ENABLED: "true" },
      fetchImpl,
    })).resolves.toEqual({
      ok: false,
      status: 503,
      message: TURNSTILE_USER_MESSAGE.unavailable,
      reason: "misconfigured",
    })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("rejects a missing, empty, or oversized token without calling Cloudflare", async () => {
    const fetchImpl = siteverify({ success: true })
    for (const token of [undefined, "", "x".repeat(TURNSTILE_MAX_TOKEN_LENGTH + 1)]) {
      await expect(verifyTurnstileToken({
        app: "telloya",
        action: TURNSTILE_ACTIONS.telloyaEnquiry,
        token,
        env: readyEnv,
        fetchImpl,
      })).resolves.toMatchObject({ ok: false, reason: "missing", status: 403 })
    }
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("accepts a successful Siteverify response for the expected hostname and action", async () => {
    const fetchImpl = siteverify({
      success: true,
      hostname: "www.telloya.com",
      action: TURNSTILE_ACTIONS.telloyaEnquiry,
      "error-codes": [],
    })
    await expect(verifyTurnstileToken({
      app: "telloya",
      action: TURNSTILE_ACTIONS.telloyaEnquiry,
      token: "ok-token",
      env: readyEnv,
      fetchImpl,
    })).resolves.toEqual({ ok: true })
    expect(fetchImpl).toHaveBeenCalledWith(TURNSTILE_SITEVERIFY_URL, expect.objectContaining({
      method: "POST",
    }))
    const body = String((fetchImpl.mock.calls[0][1] as RequestInit).body)
    expect(body).toContain("secret=secret-telloya-live")
    expect(body).toContain("response=ok-token")
  })

  it("rejects a failed, expired, mismatched hostname, or mismatched action token", async () => {
    const failed = await verifyTurnstileToken({
      app: "telloya",
      action: TURNSTILE_ACTIONS.telloyaEnquiry,
      token: "bad",
      env: readyEnv,
      fetchImpl: siteverify({ success: false, "error-codes": ["invalid-input-response"] }),
    })
    expect(failed).toMatchObject({ ok: false, reason: "rejected", status: 403 })

    const expired = await verifyTurnstileToken({
      app: "telloya",
      action: TURNSTILE_ACTIONS.telloyaEnquiry,
      token: "stale",
      env: readyEnv,
      fetchImpl: siteverify({ success: false, "error-codes": ["timeout-or-duplicate"] }),
    })
    expect(expired).toEqual({
      ok: false,
      status: 403,
      message: TURNSTILE_USER_MESSAGE.expired,
      reason: "expired",
    })

    const hostname = await verifyTurnstileToken({
      app: "telloya",
      action: TURNSTILE_ACTIONS.telloyaEnquiry,
      token: "ok",
      env: readyEnv,
      fetchImpl: siteverify({
        success: true,
        hostname: "evil.example",
        action: TURNSTILE_ACTIONS.telloyaEnquiry,
      }),
    })
    expect(hostname).toMatchObject({ ok: false, reason: "hostname" })

    const action = await verifyTurnstileToken({
      app: "telloya",
      action: TURNSTILE_ACTIONS.telloyaEnquiry,
      token: "ok",
      env: readyEnv,
      fetchImpl: siteverify({
        success: true,
        hostname: "telloya.com",
        action: TURNSTILE_ACTIONS.telloyaDemo,
      }),
    })
    expect(action).toMatchObject({ ok: false, reason: "action" })
  })

  it("fails closed when Siteverify times out or returns a non-OK status", async () => {
    const timeout = await verifyTurnstileToken({
      app: "admin",
      action: TURNSTILE_ACTIONS.adminLogin,
      token: "ok",
      env: readyEnv,
      fetchImpl: vi.fn().mockRejectedValue(Object.assign(new Error("aborted"), { name: "TimeoutError" })),
    })
    expect(timeout).toEqual({
      ok: false,
      status: 503,
      message: TURNSTILE_USER_MESSAGE.unavailable,
      reason: "timeout",
    })

    const provider = await verifyTurnstileToken({
      app: "customer",
      action: TURNSTILE_ACTIONS.customerLogin,
      token: "ok",
      env: readyEnv,
      fetchImpl: siteverify({ success: true }, false),
    })
    expect(provider).toMatchObject({ ok: false, reason: "provider", status: 503 })
  })

  it("returns a controlled 503 for null, array, or non-JSON Siteverify bodies", async () => {
    for (const body of [null, [], "yes"]) {
      const decision = await verifyTurnstileToken({
        app: "telloya",
        action: TURNSTILE_ACTIONS.telloyaEnquiry,
        token: "ok",
        env: readyEnv,
        fetchImpl: siteverify(body),
      })
      expect(decision, JSON.stringify(body)).toMatchObject({
        ok: false,
        status: 503,
        reason: "provider",
        message: TURNSTILE_USER_MESSAGE.unavailable,
      })
    }

    const unexpected = await verifyTurnstileToken({
      app: "telloya",
      action: TURNSTILE_ACTIONS.telloyaEnquiry,
      token: "ok",
      env: readyEnv,
      fetchImpl: siteverify({ success: "true", hostname: "telloya.com", action: TURNSTILE_ACTIONS.telloyaEnquiry }),
    })
    expect(unexpected).toMatchObject({ ok: false, status: 403, reason: "rejected" })

    const malformed = await verifyTurnstileToken({
      app: "telloya",
      action: TURNSTILE_ACTIONS.telloyaEnquiry,
      token: "ok",
      env: readyEnv,
      fetchImpl: vi.fn().mockResolvedValue({
        ok: true,
        json: async () => { throw new SyntaxError("Unexpected token") },
      }),
    })
    expect(malformed).toEqual({
      ok: false,
      status: 503,
      message: TURNSTILE_USER_MESSAGE.unavailable,
      reason: "provider",
    })
  })

  it("does not put tokens, secrets, or emails into the decision", async () => {
    const decision = await verifyTurnstileToken({
      app: "customer",
      action: TURNSTILE_ACTIONS.customerLogin,
      token: "secret-visitor-token",
      env: readyEnv,
      fetchImpl: siteverify({ success: false, "error-codes": ["invalid-input-response"] }),
    })
    expect(JSON.stringify(decision)).not.toMatch(/secret-visitor-token|secret-customer-live|@/)
  })
})

describe("turnstile token field", () => {
  it("reads and strips the token without retaining it on the rest of the body", () => {
    const body = { email: "ada@example.com", [TURNSTILE_TOKEN_FIELD]: "  widget-token  " }
    expect(readTurnstileToken(body)).toBe("widget-token")
    expect(withoutTurnstileToken(body)).toEqual({ email: "ada@example.com" })
    expect(readTurnstileToken({ [TURNSTILE_TOKEN_FIELD]: "x".repeat(TURNSTILE_MAX_TOKEN_LENGTH + 1) })).toBeNull()
  })
})

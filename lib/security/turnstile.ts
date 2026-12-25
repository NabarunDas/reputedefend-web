import "server-only"
import {
  TURNSTILE_ACTIONS_BY_APP,
  TURNSTILE_DUMMY_SECRETS,
  TURNSTILE_DUMMY_SITE_KEYS,
  TURNSTILE_MAX_TOKEN_LENGTH,
  TURNSTILE_SITEVERIFY_URL,
  TURNSTILE_TOKEN_FIELD,
  TURNSTILE_USER_MESSAGE,
  TURNSTILE_VERIFY_TIMEOUT_MS,
  type TurnstileAction,
  type TurnstileApp,
} from "./turnstile-public"

export {
  TURNSTILE_ACTIONS,
  TURNSTILE_ACTIONS_BY_APP,
  TURNSTILE_MAX_TOKEN_LENGTH,
  TURNSTILE_TOKEN_FIELD,
  TURNSTILE_USER_MESSAGE,
  isTurnstileAction,
  marketingTurnstileAction,
} from "./turnstile-public"
export type { TurnstileAction, TurnstileApp } from "./turnstile-public"

export type TurnstileProtection =
  | { status: "disabled" }
  | { status: "misconfigured" }
  | {
      status: "ready"
      siteKey: string
      secret: string
      hostnames: ReadonlySet<string>
    }

export type TurnstileBrowserConfig =
  | { enabled: false }
  | { enabled: true; siteKey: string }

export type TurnstileDecision =
  | { ok: true }
  | { ok: false; status: 400 | 403 | 503; message: string; reason: string }

type EnvMap = Record<string, string | undefined>

function trim(value: string | undefined) {
  return value?.trim() ?? ""
}

function dummyCredentials(siteKey: string, secret: string) {
  return (
    (TURNSTILE_DUMMY_SITE_KEYS as readonly string[]).includes(siteKey)
    || (TURNSTILE_DUMMY_SECRETS as readonly string[]).includes(secret)
  )
}

function localHostname(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "0.0.0.0"
}

function validHostname(hostname: string) {
  if (localHostname(hostname)) return true
  if (hostname.includes("*") || hostname.includes("/") || hostname.includes(":") || hostname.includes(" ")) return false
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(hostname)
}

function parseHostnames(value: string) {
  const hostnames = new Set<string>()
  for (const part of value.split(",")) {
    const hostname = part.trim().toLowerCase()
    if (!hostname) continue
    if (!validHostname(hostname)) return null
    hostnames.add(hostname)
  }
  return hostnames
}

export function turnstileProtection(app: TurnstileApp, env: EnvMap = process.env): TurnstileProtection {
  let values: { enabled?: string; siteKey?: string; secret?: string; hostnames?: string }
  switch (app) {
    case "telloya":
      values = {
        enabled: env.TELLOYA_TURNSTILE_ENABLED,
        siteKey: env.TELLOYA_TURNSTILE_SITE_KEY,
        secret: env.TELLOYA_TURNSTILE_SECRET_KEY,
        hostnames: env.TELLOYA_TURNSTILE_HOSTNAMES,
      }
      break
    case "admin":
      values = {
        enabled: env.ADMIN_TURNSTILE_ENABLED,
        siteKey: env.ADMIN_TURNSTILE_SITE_KEY,
        secret: env.ADMIN_TURNSTILE_SECRET_KEY,
        hostnames: env.ADMIN_TURNSTILE_HOSTNAMES,
      }
      break
    case "customer":
      values = {
        enabled: env.CUSTOMER_TURNSTILE_ENABLED,
        siteKey: env.CUSTOMER_TURNSTILE_SITE_KEY,
        secret: env.CUSTOMER_TURNSTILE_SECRET_KEY,
        hostnames: env.CUSTOMER_TURNSTILE_HOSTNAMES,
      }
      break
    case "marketing":
      values = {
        enabled: env.MARKETING_TURNSTILE_ENABLED,
        siteKey: env.MARKETING_TURNSTILE_SITE_KEY,
        secret: env.MARKETING_TURNSTILE_SECRET_KEY,
        hostnames: env.MARKETING_TURNSTILE_HOSTNAMES,
      }
      break
  }
  if (trim(values.enabled) !== "true") return { status: "disabled" }

  const siteKey = trim(values.siteKey)
  const secret = trim(values.secret)
  const hostnames = parseHostnames(trim(values.hostnames))
  if (!siteKey || !secret || !hostnames || hostnames.size === 0) return { status: "misconfigured" }

  const production = trim(env.VERCEL_ENV) === "production"
  if (production && dummyCredentials(siteKey, secret)) return { status: "misconfigured" }
  if (production && [...hostnames].some(localHostname)) return { status: "misconfigured" }
  if (dummyCredentials(siteKey, secret) && trim(env.NODE_ENV) !== "test") return { status: "misconfigured" }

  return { status: "ready", siteKey, secret, hostnames }
}

export function turnstileBrowserConfig(app: TurnstileApp, env: EnvMap = process.env): TurnstileBrowserConfig {
  const protection = turnstileProtection(app, env)
  if (protection.status !== "ready") return { enabled: false }
  return { enabled: true, siteKey: protection.siteKey }
}

export function readTurnstileToken(body: Record<string, unknown> | null | undefined) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null
  const value = body[TURNSTILE_TOKEN_FIELD]
  if (typeof value !== "string") return null
  const token = value.trim()
  if (!token || token.length > TURNSTILE_MAX_TOKEN_LENGTH) return null
  return token
}

export function withoutTurnstileToken(body: Record<string, unknown>) {
  if (!(TURNSTILE_TOKEN_FIELD in body)) return body
  const rest = { ...body }
  delete rest[TURNSTILE_TOKEN_FIELD]
  return rest
}

function tokenShape(token: unknown) {
  return typeof token === "string" && token.trim().length > 0 && token.trim().length <= TURNSTILE_MAX_TOKEN_LENGTH
}

type SiteverifyPayload = {
  success?: unknown
  hostname?: unknown
  action?: unknown
  "error-codes"?: unknown
}

function errorCodes(payload: SiteverifyPayload) {
  return Array.isArray(payload["error-codes"])
    ? payload["error-codes"].filter((code): code is string => typeof code === "string")
    : []
}

function expiredOrDuplicate(codes: string[]) {
  return codes.includes("timeout-or-duplicate")
}

export async function verifyTurnstileToken(input: {
  app: TurnstileApp
  action: TurnstileAction
  token: unknown
  env?: EnvMap
  fetchImpl?: typeof fetch
}): Promise<TurnstileDecision> {
  const env = input.env ?? process.env
  const protection = turnstileProtection(input.app, env)
  if (protection.status === "disabled") return { ok: true }
  if (protection.status === "misconfigured") {
    return { ok: false, status: 503, message: TURNSTILE_USER_MESSAGE.unavailable, reason: "misconfigured" }
  }
  if (!(TURNSTILE_ACTIONS_BY_APP[input.app] as readonly string[]).includes(input.action)) {
    return { ok: false, status: 403, message: TURNSTILE_USER_MESSAGE.retry, reason: "action" }
  }
  if (!tokenShape(input.token)) {
    return { ok: false, status: 403, message: TURNSTILE_USER_MESSAGE.retry, reason: "missing" }
  }

  const token = (input.token as string).trim()
  const fetchImpl = input.fetchImpl ?? fetch
  let payload: SiteverifyPayload
  try {
    const response = await fetchImpl(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret: protection.secret, response: token }),
      signal: AbortSignal.timeout(TURNSTILE_VERIFY_TIMEOUT_MS),
    })
    if (!response.ok) {
      return { ok: false, status: 503, message: TURNSTILE_USER_MESSAGE.unavailable, reason: "provider" }
    }
    const raw: unknown = await response.json()
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, status: 503, message: TURNSTILE_USER_MESSAGE.unavailable, reason: "provider" }
    }
    payload = raw as SiteverifyPayload
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
    return { ok: false, status: 503, message: TURNSTILE_USER_MESSAGE.unavailable, reason: timedOut ? "timeout" : "provider" }
  }

  if (payload.success !== true) {
    const codes = errorCodes(payload)
    if (expiredOrDuplicate(codes)) {
      return { ok: false, status: 403, message: TURNSTILE_USER_MESSAGE.expired, reason: "expired" }
    }
    return { ok: false, status: 403, message: TURNSTILE_USER_MESSAGE.retry, reason: "rejected" }
  }

  const hostname = typeof payload.hostname === "string" ? payload.hostname.trim().toLowerCase() : ""
  if (!hostname || !protection.hostnames.has(hostname)) {
    return { ok: false, status: 403, message: TURNSTILE_USER_MESSAGE.retry, reason: "hostname" }
  }
  if (payload.action !== input.action) {
    return { ok: false, status: 403, message: TURNSTILE_USER_MESSAGE.retry, reason: "action" }
  }
  return { ok: true }
}

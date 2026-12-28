import "server-only"

import {
  CLEAN_DEV_SUPABASE_PROJECT_REF,
  PROD_SUPABASE_PROJECT_REF,
  ROLLBACK_DEV_SUPABASE_PROJECT_REF,
  isDevSupabaseHostname,
  isProdSupabaseHostname,
} from "../../../../lib/supabase/projects"

export const ADMIN_EMAIL = "admin@profilerelaunch.com"
export { ROLLBACK_DEV_SUPABASE_PROJECT_REF, CLEAN_DEV_SUPABASE_PROJECT_REF, PROD_SUPABASE_PROJECT_REF }
export const PROD_ADMIN_ORIGIN = "https://admin.profilerelaunch.com"
export const isProductionAdminEnvironment = () => process.env.VERCEL_ENV === "production"
const PROD_CUSTOMER_ORIGIN = "https://customer.profilerelaunch.com"

function previewOrigins(): string[] {
  if (process.env.VERCEL_ENV !== "preview") return []
  return [...new Set([process.env.VERCEL_BRANCH_URL, process.env.VERCEL_URL]
    .filter((host): host is string => !!host && /^[A-Za-z0-9.-]+$/.test(host) && host.endsWith(".vercel.app"))
    .map(host => `https://${host}`))]
}

function adminOrigins(): string[] {
  if (process.env.VERCEL_ENV === "production") return [PROD_ADMIN_ORIGIN]
  if (process.env.VERCEL_ENV === "preview") return previewOrigins()
  const origin = parseOrigin(process.env.ADMIN_ORIGIN)
  return origin ? [origin] : []
}

export function customerPortalOrigin(): string | null {
  if (process.env.VERCEL_ENV === "production") return PROD_CUSTOMER_ORIGIN
  return parseOrigin(process.env.CUSTOMER_ORIGIN)
}

/**
 * Legacy Preview-only opt-in from OPS-DEV-R2 (#519).
 * After OPS-DEV-R3, Preview Auth accepts clean DEV (and rollback DEV for
 * emergency remaps) without this flag. Kept for env-contract inventory and
 * any still-set Vercel Preview variables; it no longer gates authConfig().
 */
export function cleanDevPreviewAuthEnabled(): boolean {
  if (process.env.ADMIN_CLEAN_DEV_PREVIEW_AUTH !== "true") return false
  if (process.env.VERCEL_ENV !== "preview") return false
  const allowedBranch = process.env.ADMIN_CLEAN_DEV_PREVIEW_BRANCH?.trim() ?? ""
  const deployBranch = process.env.VERCEL_GIT_COMMIT_REF?.trim() ?? ""
  if (!allowedBranch || !deployBranch) return false
  // Reject glob/wildcard forms and anything outside a conservative git-ref charset.
  if (allowedBranch.includes("*") || allowedBranch.includes("?")) return false
  if (!/^[A-Za-z0-9._/-]+$/.test(allowedBranch)) return false
  return allowedBranch === deployBranch
}

function supabaseMatchesVercelEnvironment(url: URL) {
  if (process.env.NODE_ENV === "test" && url.hostname === "example.supabase.co") return true
  if (isProdSupabaseHostname(url.hostname)) return process.env.VERCEL_ENV === "production"
  const environment = process.env.VERCEL_ENV
  if (environment === "production") return false
  if (environment === "preview" || environment === "development") {
    return isDevSupabaseHostname(url.hostname)
  }
  return true
}

export function authConfig() {
  const { ADMIN_AUTH_ENABLED, SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_PUBLISHABLE_KEY } = process.env
  if (ADMIN_AUTH_ENABLED !== "true" || !SUPABASE_URL || !SUPABASE_SECRET_KEY || !SUPABASE_PUBLISHABLE_KEY) return null
  const allowedOrigins = adminOrigins()
  if (allowedOrigins.length === 0) return null
  try {
    const origins = allowedOrigins.map(value => new URL(value))
    const supabase = new URL(SUPABASE_URL)
    if (origins.some((origin, index) => origin.origin !== allowedOrigins[index] || origin.username || origin.password)
      || supabase.protocol !== "https:" || !supabaseMatchesVercelEnvironment(supabase)) return null
    if (origins.some(origin => origin.protocol !== "https:" && !(process.env.NODE_ENV === "development" && ["localhost", "127.0.0.1"].includes(origin.hostname)))) return null
    return {
      origin: origins[0].origin,
      allowedOrigins: origins.map(origin => origin.origin),
      url: supabase.origin,
      secret: SUPABASE_SECRET_KEY,
      publishable: SUPABASE_PUBLISHABLE_KEY,
      customerOrigin: customerPortalOrigin(),
    }
  } catch { return null }
}
function parseOrigin(value: string | undefined): string | null {
  if (!value) return null
  try {
    const origin = new URL(value)
    if (origin.origin !== value || origin.username || origin.password) return null
    if (origin.protocol !== "https:" && !(process.env.NODE_ENV === "development" && ["localhost", "127.0.0.1"].includes(origin.hostname))) return null
    return origin.origin
  } catch { return null }
}
export const sessionCookie = process.env.NODE_ENV === "production" ? "__Host-pr-admin" : "pr-admin-dev"
export const challengeCookie = process.env.NODE_ENV === "production" ? "__Host-pr-admin-challenge" : "pr-admin-challenge-dev"
export const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/" } as const

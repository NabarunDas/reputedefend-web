/**
 * Supabase project pins for OPS-DEV-R3 cutover.
 *
 * Preview / Development may use clean DEV (active) or rollback DEV (emergency
 * remap without another code deploy). Production is pinned only to Production.
 */

/** Clean DEV — active Preview/Development database after OPS-DEV-R3. */
export const CLEAN_DEV_SUPABASE_PROJECT_REF = "zxrpyhqjlkkyjphctiam"
/** Old DEV retained untouched as emergency rollback only. */
export const ROLLBACK_DEV_SUPABASE_PROJECT_REF = "rmzozuiamjcclvtgutgd"
/** Active DEV project for Preview and Development deployments. */
export const DEV_SUPABASE_PROJECT_REF = CLEAN_DEV_SUPABASE_PROJECT_REF
export const PROD_SUPABASE_PROJECT_REF = "cxwwekdzkkjjbiyofrov"

export const CLEAN_DEV_SUPABASE_URL = `https://${CLEAN_DEV_SUPABASE_PROJECT_REF}.supabase.co`
export const ROLLBACK_DEV_SUPABASE_URL = `https://${ROLLBACK_DEV_SUPABASE_PROJECT_REF}.supabase.co`
/** Canonical DEV origin for develop-lane fixtures and docs. */
export const DEV_SUPABASE_URL = CLEAN_DEV_SUPABASE_URL
export const DEV_SUPABASE_HOST = `${DEV_SUPABASE_PROJECT_REF}.supabase.co`
export const PROD_SUPABASE_HOST = `${PROD_SUPABASE_PROJECT_REF}.supabase.co`

export function isDevSupabaseHostname(hostname: string): boolean {
  return (
    hostname === `${CLEAN_DEV_SUPABASE_PROJECT_REF}.supabase.co`
    || hostname === `${ROLLBACK_DEV_SUPABASE_PROJECT_REF}.supabase.co`
  )
}

export function isProdSupabaseHostname(hostname: string): boolean {
  return hostname === PROD_SUPABASE_HOST
}

/**
 * Exact https origin match for develop-lane gates.
 * Accepts trailing slash. Rejects paths, query strings, and non-https.
 */
export function isDevSupabaseUrl(value: string | undefined): boolean {
  const url = (value ?? "").trim().replace(/\/$/, "")
  return url === CLEAN_DEV_SUPABASE_URL || url === ROLLBACK_DEV_SUPABASE_URL
}

/** https URL whose hostname is a DEV project (path allowed; used by config matchers). */
export function isDevSupabaseProjectUrl(value: string | undefined): boolean {
  const raw = value?.trim() ?? ""
  if (!raw) return false
  try {
    const parsed = new URL(raw)
    return parsed.protocol === "https:" && isDevSupabaseHostname(parsed.hostname)
  } catch {
    return false
  }
}

/** https URL whose hostname is the Production project. */
export function isProdSupabaseUrl(value: string | undefined): boolean {
  const raw = value?.trim() ?? ""
  if (!raw) return false
  try {
    const parsed = new URL(raw)
    return parsed.protocol === "https:" && isProdSupabaseHostname(parsed.hostname)
  } catch {
    return false
  }
}

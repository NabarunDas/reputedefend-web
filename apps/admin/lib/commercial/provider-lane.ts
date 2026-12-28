import { identifiesProductionSupabaseUrl } from "../../../../lib/isolation/resources"
import { isDevSupabaseProjectUrl } from "../../../../lib/supabase/projects"

/**
 * Server lane for operator-attested Telloya provider evidence.
 *
 * VERCEL_ENV is set by the deployment, not by the browser.
 * A valid environment label never selects a lane by itself: the Supabase URL
 * must be a known project for that lane.
 * production authorises production evidence only when the URL is the
 * Production project.
 * preview and development authorise dev evidence only when the URL is a
 * known DEV project.
 * Missing, malformed and unknown URLs leave recording closed.
 * This module does not read a provider credential.
 */
export type CommercialProviderLane = "dev" | "production"

export function commercialProviderLane(): CommercialProviderLane | null {
  const url = process.env.SUPABASE_URL
  const lane = process.env.VERCEL_ENV
  if (lane === "production") {
    return identifiesProductionSupabaseUrl(url) ? "production" : null
  }
  if (lane === "preview" || lane === "development") {
    return isDevSupabaseProjectUrl(url) ? "dev" : null
  }
  return null
}

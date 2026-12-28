import { identifiesProductionSupabaseUrl } from "../../../../lib/isolation/resources"
import { isDevSupabaseProjectUrl } from "../../../../lib/supabase/projects"

/**
 * Server lane for operator-attested Telloya provider evidence.
 *
 * VERCEL_ENV is set by the deployment, not by the browser.
 * production authorises production evidence only when the Supabase URL is not
 * a DEV project.
 * preview and development authorise dev evidence only when the Supabase URL
 * is not Production.
 * A Production project ref never selects the DEV Retell key, even when
 * VERCEL_ENV claims preview. Any other value, including a missing value,
 * leaves recording closed.
 * This module does not read a provider credential.
 */
export type CommercialProviderLane = "dev" | "production"

export function commercialProviderLane(): CommercialProviderLane | null {
  const url = process.env.SUPABASE_URL
  const lane = process.env.VERCEL_ENV
  if (identifiesProductionSupabaseUrl(url) && lane !== "production") return null
  if (isDevSupabaseProjectUrl(url) && lane === "production") return null
  if (lane === "production") return "production"
  if (lane === "preview" || lane === "development") return "dev"
  return null
}

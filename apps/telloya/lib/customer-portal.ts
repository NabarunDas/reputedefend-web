/**
 * Approved customer portal navigation for Telloya marketing.
 *
 * Reuses the vetted portal URL pattern from root marketing. TELLOYA_LAUNCHED
 * is an indexing flag and must not choose a portal host. Only
 * VERCEL_ENV=production may publish the Production Customer Portal.
 */

import {
  PRODUCTION_CUSTOMER_PORTAL_HREF,
  DEV_CUSTOMER_PORTAL_HREF,
  isCustomerPortalHref,
} from "../../../lib/customer-portal-href"

function trimEnv(value: string | undefined) {
  return value?.trim() ?? ""
}

/**
 * Returns the Customer Portal URL for this deployment lane, or null when
 * login must be omitted.
 *
 * - Production (`VERCEL_ENV=production`): canonical Production portal
 * - Develop Preview (`VERCEL_ENV=preview` and `VERCEL_GIT_COMMIT_REF=develop`):
 *   approved DEV portal, including when `TELLOYA_LAUNCHED=true`
 * - Vercel development and local (no Vercel lane): approved DEV portal
 * - Any other preview or unknown lane: fail closed (no login link)
 *
 * No caller-supplied destination, query, or launch flag can select Production.
 */
export function getCustomerPortalHref(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const vercelEnv = trimEnv(env.VERCEL_ENV)
  const gitRef = trimEnv(env.VERCEL_GIT_COMMIT_REF)

  let href: string | null = null
  if (vercelEnv === "production") {
    href = PRODUCTION_CUSTOMER_PORTAL_HREF
  } else if (vercelEnv === "preview" && gitRef === "develop") {
    href = DEV_CUSTOMER_PORTAL_HREF
  } else if (vercelEnv === "development" || vercelEnv === "") {
    href = DEV_CUSTOMER_PORTAL_HREF
  }

  return isCustomerPortalHref(href) ? href : null
}

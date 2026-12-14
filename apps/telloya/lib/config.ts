import "server-only"

import { currentLegalNoticesPublicationReady } from "./launch-readiness"

function trimEnv(value: string | undefined) {
  return value?.trim() ?? ""
}

export type SitePublicOptions = {
  /**
   * Override used only by simulated indexing tests. Production paths omit this
   * and read the current legal notices, so a public launch cannot index drafts.
   */
  legalPublicationReady?: boolean
}

/**
 * Server-only pre-launch indexing gate for Telloya.
 *
 * The Telloya marketing site is only indexable when it is a Vercel Production
 * deployment, explicitly launched, **and** the published legal notices no
 * longer contain unresolved publication blockers:
 *
 * - `TELLOYA_LAUNCHED=false` (or unset): pre-launch mode. A Production
 *   deployment may exist but must never be indexed.
 * - `TELLOYA_LAUNCHED=true` while 90-day deletion is not operating, processor
 *   or transfer arrangements are uncertified, or draft markers remain: still
 *   not public. Indexing stays closed until those essential declarations are
 *   resolved in the notices themselves.
 * - `TELLOYA_LAUNCHED=true` with notices that no longer contain those blockers:
 *   public launch mode. Only effective when `VERCEL_ENV=production`, so Preview
 *   can never become indexable.
 *   Owner acceptance of marketing-site notices is not solicitor certification.
 *
 * Server-side only. Do not prefix with NEXT_PUBLIC_ and do not read this
 * from client components.
 */
export function isSitePublic(
  env: Record<string, string | undefined> = process.env,
  options?: SitePublicOptions,
) {
  const legalReady = options?.legalPublicationReady ?? currentLegalNoticesPublicationReady()
  return (
    trimEnv(env.VERCEL_ENV) === "production" &&
    trimEnv(env.TELLOYA_LAUNCHED) === "true" &&
    legalReady
  )
}

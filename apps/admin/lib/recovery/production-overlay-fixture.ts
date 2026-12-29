/**
 * Structural Production overlay fixture for disposable PGlite rehearsal.
 *
 * Hosted Production has `20261017114946_get_help_legacy_country_match_prod_v1`,
 * which is not in `supabase/migrations` and must never be copied there or
 * replayed onto Production. This module loads the independently published
 * non-sensitive country-match definition and pins its bytes. It does not
 * claim those bytes are the hosted overlay; live-apply completeness stays
 * blocked until an operator verifies hosted function identity.
 */

import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

const fixtureUrl = new URL("../../../../docs/customer/proposed-intake-country-key-v1.sql", import.meta.url)

/** Published proposal used as the rehearsal-only country-match fixture. */
export const PRODUCTION_OVERLAY_STRUCTURAL_FIXTURE = {
  sourcePath: "docs/customer/proposed-intake-country-key-v1.sql",
  sha256: "49fb697ed300fcbb9360e29cd4e2eb93013f1db5e393cb368055a7ada44c69a5",
  hostedLedgerVersion: "20261017114946",
  hostedLedgerName: "get_help_legacy_country_match_prod_v1",
  hostedByteIdentityVerified: false,
  documentedBehaviour: [
    "public._intake_country_key exists",
    "public.create_case_intake_v1 uses country-key comparisons",
    "does not UPDATE location.country or rewrite historical rows",
  ],
} as const

export function overlayFixtureSql(): string {
  const sql = readFileSync(fixtureUrl, "utf8")
  const digest = createHash("sha256").update(sql, "utf8").digest("hex")
  if (digest !== PRODUCTION_OVERLAY_STRUCTURAL_FIXTURE.sha256) {
    throw new Error(
      `overlay structural fixture checksum mismatch: expected ${PRODUCTION_OVERLAY_STRUCTURAL_FIXTURE.sha256}, got ${digest}`,
    )
  }
  if (!sql.includes("CREATE OR REPLACE FUNCTION public._intake_country_key")) {
    throw new Error("overlay structural fixture is missing public._intake_country_key")
  }
  if (!sql.includes("CREATE OR REPLACE FUNCTION public.create_case_intake_v1")) {
    throw new Error("overlay structural fixture is missing public.create_case_intake_v1")
  }
  if (/\bUPDATE\b[\s\S]{0,200}\bcountry\b/i.test(sql)) {
    throw new Error("overlay structural fixture must not rewrite country columns")
  }
  return sql
}

export const COUNTRY_MATCH_PROBE_SQL = `
  select
    public._intake_country_key('UK') as uk,
    public._intake_country_key('united kingdom') as united_kingdom,
    public._intake_country_key('GB') as gb
`

export type CountryMatchProbe = {
  uk: string
  united_kingdom: string
  gb: string
}

export function assertCountryMatch(probe: CountryMatchProbe, label: string): void {
  if (probe.uk !== "gb" || probe.united_kingdom !== "gb" || probe.gb !== "gb") {
    throw new Error(
      `${label}: country-match failed (uk=${probe.uk}, united_kingdom=${probe.united_kingdom}, gb=${probe.gb})`,
    )
  }
}

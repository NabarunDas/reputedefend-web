import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { VERIFIED_PRODUCTION } from "./canonical-dev"
import {
  candidateCounts,
  productionCandidateApplySteps,
  rehearseProductionCandidate,
} from "./production-candidate"
import {
  G_B15_DEFAULT_LEFTOVER_SQL,
  G_B15_DIRECT_TABLE_LEFTOVER_SQL,
  G_B15_EFFECTIVE_TABLE_LEFTOVER_SQL,
  G_B15_SERVICE_ROLE_DML_SQL,
} from "./g-b15-privileges"

let db: Awaited<ReturnType<typeof rehearseProductionCandidate>>["db"]
let result: Awaited<ReturnType<typeof rehearseProductionCandidate>>["result"]

async function rows<T>(sql: string): Promise<T[]> {
  return (await db.query<T>(sql)).rows
}

async function count(sql: string): Promise<number> {
  return Number((await rows<{ n: number }>(sql))[0]?.n ?? 0)
}

beforeAll(async () => {
  const rehearsal = await rehearseProductionCandidate()
  db = rehearsal.db
  result = rehearsal.result
}, 180000)

afterAll(async () => {
  await db.close()
})

describe("Production candidate disposable rehearsal", () => {
  it("rebuilds the Production canonical prefix, overlay fixture, then the ordered candidate", () => {
    expect(result.executor).toBe("pglite-in-memory")
    expect(result.baselineHead).toBe(VERIFIED_PRODUCTION.previousCanonicalMigration.version)
    expect(result.overlayFixtureApplied).toBe(true)
    expect(result.overlayHostedByteIdentityVerified).toBe(false)
    expect(result.applied.length).toBe(candidateCounts().apply)
    expect(result.applied.length).toBe(productionCandidateApplySteps().length)
  })

  it("keeps country-match before and after the candidate", () => {
    expect(result.countryMatchBefore).toEqual({ uk: "gb", united_kingdom: "gb", gb: "gb" })
    expect(result.countryMatchAfter).toEqual({ uk: "gb", united_kingdom: "gb", gb: "gb" })
  })

  it("creates required restatement objects without DEV test infrastructure", async () => {
    expect(await count("select count(*)::int as n from public.paid_service_agreement_catalogue")).toBeGreaterThan(0)
    expect(await count("select count(*)::int as n from public.seller_vat_position")).toBeGreaterThan(0)
    expect(await count(`
      select count(*)::int as n from information_schema.tables
      where table_schema = 'public' and table_name = 'case_assessments'
    `)).toBe(1)
    expect(await count(`
      select count(*)::int as n from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'admin_case_assessment_command_v1'
    `)).toBe(1)
    expect(await count(`
      select count(*)::int as n from information_schema.tables
      where table_schema = 'admin_private' and table_name = 'commercial_test_number_releases'
    `)).toBe(0)
  })

  it("installs overlay country-match and keeps it after intake replacement", async () => {
    expect(await count("select count(*)::int as n from pg_extension where extname in ('pg_cron', 'pg_net')")).toBe(0)
    expect(await count(`
      select count(*)::int as n from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = '_intake_country_key'
    `)).toBe(1)
    expect(await count(`
      select count(*)::int as n from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'create_case_intake_v1'
        and pg_get_functiondef(p.oid) like '%_intake_country_key%'
    `)).toBeGreaterThan(0)
  })

  it("keeps RLS enabled and does not invent tenant rows on the empty baseline", async () => {
    const publicTables = await count(`
      select count(*)::int as n from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
    `)
    const rlsEnabled = await count(`
      select count(*)::int as n from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
    `)
    expect(publicTables).toBeGreaterThan(40)
    expect(rlsEnabled).toBe(publicTables)
    expect(await count("select count(*)::int as n from public.customers")).toBe(0)
    expect(await count("select count(*)::int as n from public.cases")).toBe(0)
    expect(await count("select count(*)::int as n from admin_private.telloya_offer_mail_test_recipients")).toBe(0)
  })

  it("applies G-B15 leftover revocation without dropping service_role DML", async () => {
    expect(await count(G_B15_DIRECT_TABLE_LEFTOVER_SQL)).toBe(0)
    expect(await count(G_B15_EFFECTIVE_TABLE_LEFTOVER_SQL)).toBe(0)
    expect(await count(G_B15_DEFAULT_LEFTOVER_SQL)).toBe(0)
    expect(await count(G_B15_SERVICE_ROLE_DML_SQL)).toBeGreaterThan(0)
  })
})

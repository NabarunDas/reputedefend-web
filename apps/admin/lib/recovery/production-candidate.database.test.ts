import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import {
  CANONICAL_DEV,
  LEGACY_DEV,
  VERIFIED_PRODUCTION,
} from "./canonical-dev"
import {
  DISPOSABLE_REHEARSAL_PROJECT_REF,
  UNAPPROVED_RESTORE_PROJECT_REF,
  applyProductionCandidate,
  candidateCounts,
  prepareProductionBaselineRehearsal,
  productionCandidateApplySteps,
} from "./production-candidate"

const db = new PGlite()

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function count(sql: string): Promise<number> {
  return Number((await rows<{ n: number }>(sql))[0]?.n ?? 0)
}

let appliedCount = 0
let baselineHead: string | null = null

beforeAll(async () => {
  await prepareProductionBaselineRehearsal(db)
  const result = await applyProductionCandidate(db, { projectRef: DISPOSABLE_REHEARSAL_PROJECT_REF })
  appliedCount = result.applied.length
  baselineHead = result.baselineHead
}, 180000)

afterAll(async () => {
  await db.close()
})

describe("Production candidate disposable rehearsal", () => {
  it("rebuilds the Production canonical prefix then the ordered candidate", () => {
    expect(baselineHead).toBe(VERIFIED_PRODUCTION.previousCanonicalMigration.version)
    expect(appliedCount).toBe(candidateCounts().apply)
    expect(appliedCount).toBe(productionCandidateApplySteps().length)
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
  })

  it("does not install DEV mail scheduler extensions or the DEV country-match file", async () => {
    expect(await count("select count(*)::int as n from pg_extension where extname in ('pg_cron', 'pg_net')")).toBe(0)
    expect(await count(`
      select count(*)::int as n from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = '_intake_country_key'
    `)).toBe(0)
  })

  it("keeps RLS enabled on public tables created by the candidate path", async () => {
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
  })

  it("refuses to run against Production or either hosted DEV project", async () => {
    for (const projectRef of [
      VERIFIED_PRODUCTION.projectRef,
      CANONICAL_DEV.projectRef,
      LEGACY_DEV.projectRef,
      UNAPPROVED_RESTORE_PROJECT_REF,
    ]) {
      await expect(applyProductionCandidate(db, { projectRef })).rejects.toThrow(/refusing Production candidate SQL/)
    }
  })
})

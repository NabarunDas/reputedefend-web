/**
 * Fail-closed PostgreSQL URL parser for profilerelaunch-clean-dev.
 * Never returns or logs credentials. Substring matches are not sufficient.
 */

export const CLEAN_DEV_PROJECT_REF = "zxrpyhqjlkkyjphctiam"
export const ROLLBACK_DEV_PROJECT_REF = "rmzozuiamjcclvtgutgd"
export const PROD_FORBIDDEN_PROJECT_REF = "cxwwekdzkkjjbiyofrov"
export const CLEAN_DEV_DIRECT_HOST = `db.${CLEAN_DEV_PROJECT_REF}.supabase.co`
export const CLEAN_DEV_POOLER_HOST = "aws-1-eu-west-2.pooler.supabase.com"
export const CLEAN_DEV_POOLER_USER = `postgres.${CLEAN_DEV_PROJECT_REF}`
export const SECRET_CLEAN_DEV_DB_URL = "CLEAN_DEV_SUPABASE_DB_URL"

export type CleanDevUrlParse = {
  ok: boolean
  reason: string
  mode?: "direct" | "pooler"
  host?: string
  port?: number
  database?: string
  user?: string
  sslmode?: string
}

function refuse(reason: string): CleanDevUrlParse {
  return { ok: false, reason }
}

function namesForbiddenProject(value: string): boolean {
  return value.includes(ROLLBACK_DEV_PROJECT_REF) || value.includes(PROD_FORBIDDEN_PROJECT_REF)
}

/**
 * Parse a Postgres URL without treating a project ref in the password or query
 * as proof of the target.
 */
export function parseCleanDevDatabaseUrl(raw: string | null | undefined): CleanDevUrlParse {
  if (!raw) return refuse(`${SECRET_CLEAN_DEV_DB_URL} is not set. Do not invent it.`)
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return refuse("Database URL is not a valid URL.")
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    return refuse("Database URL protocol must be postgres or postgresql.")
  }
  const host = url.hostname.trim().toLowerCase()
  const port = url.port ? Number(url.port) : 5432
  const database = decodeURIComponent(url.pathname.replace(/^\//, "")).split("/")[0] ?? ""
  const user = decodeURIComponent(url.username)
  const sslmode = (url.searchParams.get("sslmode") ?? "").toLowerCase()

  if (!host) return refuse("Database URL host is missing.")
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") return refuse("localhost is refused.")
  if (!Number.isInteger(port) || port <= 0) return refuse("Database URL port is invalid.")
  if (namesForbiddenProject(host) || namesForbiddenProject(user) || namesForbiddenProject(database)) {
    return refuse("Database URL names rollback DEV or Production.")
  }
  for (const [key, value] of url.searchParams.entries()) {
    if (key === "sslmode") continue
    if (value.includes(CLEAN_DEV_PROJECT_REF) || namesForbiddenProject(value) || namesForbiddenProject(key)) {
      return refuse("Project ref in query string is refused.")
    }
    return refuse("Unsupported database URL query parameter.")
  }
  if (database !== "postgres") return refuse("Database name must be postgres.")
  if (sslmode !== "require" && sslmode !== "verify-full") {
    return refuse("sslmode must be require or verify-full.")
  }

  if (host === CLEAN_DEV_DIRECT_HOST) {
    if (port !== 5432) return refuse("Direct host port must be 5432.")
    if (user !== "postgres" && user !== CLEAN_DEV_POOLER_USER) {
      return refuse("Direct host username must be postgres.")
    }
    return {
      ok: true,
      reason: "Direct host db.zxrpyhqjlkkyjphctiam.supabase.co.",
      mode: "direct",
      host,
      port,
      database,
      user,
      sslmode,
    }
  }

  if (host === CLEAN_DEV_POOLER_HOST) {
    if (port !== 5432 && port !== 6543) return refuse("Pooler port must be 5432 or 6543.")
    if (user !== CLEAN_DEV_POOLER_USER) {
      return refuse("Pooler username must be postgres.zxrpyhqjlkkyjphctiam.")
    }
    return {
      ok: true,
      reason: "Pooler host aws-1-eu-west-2.pooler.supabase.com with postgres.zxrpyhqjlkkyjphctiam.",
      mode: "pooler",
      host,
      port,
      database,
      user,
      sslmode,
    }
  }

  return refuse("Hostname is not the authorised clean DEV database or pooler.")
}

export function databaseUrlLooksSafe(dbUrl: string | null | undefined): { ok: boolean; reason: string } {
  const parsed = parseCleanDevDatabaseUrl(dbUrl)
  return { ok: parsed.ok, reason: parsed.reason }
}

/**
 * Empty-project preflight. Must not name `supabase_migrations.schema_migrations`
 * in SQL text: PostgreSQL resolves CASE/ELSE relations before evaluating
 * `to_regclass` and errors 42P01 on a brand-new clean DEV.
 */
export const HOSTED_PREFLIGHT_SQL = `
select
  (select count(*)::int
     from information_schema.tables
     where table_schema = 'public' and table_type = 'BASE TABLE') as public_tables,
  coalesce((
    select 1
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'supabase_migrations'
       and c.relname = 'schema_migrations'
       and c.relkind = 'r'
  ), 0) as migration_ledger_present,
  coalesce((
    select 1
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'auth'
       and c.relname = 'users'
       and c.relkind = 'r'
  ), 0) as auth_users_table_present
`.trim()

/** Count auth.users only after catalog shows the table exists. */
export const HOSTED_AUTH_USERS_SQL = `
select count(*)::int as auth_users from auth.users
`.trim()

/** Count ledger rows only after catalog shows the table exists. */
export const HOSTED_LEDGER_COUNT_SQL = `
select count(*)::int as migration_rows from supabase_migrations.schema_migrations
`.trim()

export const HOSTED_LEDGER_HEAD_SQL = `
select version as head from supabase_migrations.schema_migrations order by version desc limit 1
`.trim()

export const HOSTED_LEDGER_PRESENT_SQL = `
select coalesce((
  select 1
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'supabase_migrations'
     and c.relname = 'schema_migrations'
     and c.relkind = 'r'
), 0) as migration_ledger_present
`.trim()

export const HOSTED_VERSIONS_SQL = `
select version
from supabase_migrations.schema_migrations
order by version
`.trim()

export const HOSTED_CATALOGUE_VERIFY_SQL = `
select
  (select status from public.product_catalogue where code = 'TELLOYA') as telloya_catalogue_status,
  (select content_hash from public.commercial_agreement_versions
    where version_ref = 'TELLOYA-REVIEW-2026-11-28-B') as telloya_content_hash,
  (select encode(sha256(convert_to(body_text, 'UTF8')), 'hex')
    from public.commercial_agreement_versions
    where version_ref = 'TELLOYA-REVIEW-2026-11-28-B') as telloya_body_sha,
  (select count(*)::int from public.plan_versions where product_code = 'TELLOYA' and status = 'APPROVED') as telloya_plans,
  (select count(*)::int from public.paid_service_agreement_catalogue where status = 'APPROVED' and operative) as shared_approved,
  (select count(*)::int from public.price_versions where status = 'APPROVED') as shared_prices
`.trim()

export function evaluateHostedPreflight(input: {
  publicTables: number
  migrationLedgerPresent: number
  authUsers: number
}): { ok: boolean; reasons: string[] } {
  const reasons: string[] = []
  if (input.publicTables !== 0) reasons.push(`public tables expected 0, got ${input.publicTables}`)
  if (input.migrationLedgerPresent !== 0) {
    reasons.push(`migration ledger table expected absent, present=${input.migrationLedgerPresent}`)
  }
  if (input.authUsers !== 0) reasons.push(`auth users expected 0, got ${input.authUsers}`)
  return { ok: reasons.length === 0, reasons }
}

export function evaluateHostedLedger(input: {
  migrationRows: number
  head: string | null
  versions?: readonly string[]
  expectedVersions: readonly string[]
}): { ok: boolean; reasons: string[] } {
  const reasons: string[] = []
  if (input.migrationRows !== input.expectedVersions.length) {
    reasons.push(`migration rows expected ${input.expectedVersions.length}, got ${input.migrationRows}`)
  }
  const expectedHead = input.expectedVersions.at(-1) ?? null
  if (input.head !== expectedHead) reasons.push(`ledger head expected ${expectedHead}, got ${input.head}`)
  if (input.versions) {
    if (input.versions.length !== input.expectedVersions.length) {
      reasons.push(`version list length expected ${input.expectedVersions.length}, got ${input.versions.length}`)
    } else {
      for (let i = 0; i < input.expectedVersions.length; i += 1) {
        if (input.versions[i] !== input.expectedVersions[i]) {
          reasons.push(`version mismatch at ${i}: expected ${input.expectedVersions[i]}, got ${input.versions[i]}`)
          break
        }
      }
    }
  }
  return { ok: reasons.length === 0, reasons }
}

export function evaluateHostedCatalogue(input: {
  telloyaCatalogueStatus: string | null
  telloyaContentHash: string | null
  telloyaBodySha: string | null
  telloyaPlans: number
  sharedApproved: number
  sharedPrices: number
  expectedContentHash: string
  expectedBodySha: string
}): { ok: boolean; reasons: string[] } {
  const reasons: string[] = []
  if (input.telloyaCatalogueStatus !== "APPROVED") {
    reasons.push(`product_catalogue('TELLOYA') expected APPROVED, got ${input.telloyaCatalogueStatus}`)
  }
  if (input.telloyaContentHash !== input.expectedContentHash) reasons.push("Telloya content_hash mismatch")
  if (input.telloyaBodySha !== input.expectedBodySha) reasons.push("Telloya body SHA-256 mismatch")
  if (input.telloyaPlans !== 3) reasons.push(`Telloya plans expected 3, got ${input.telloyaPlans}`)
  if (input.sharedApproved !== 6) reasons.push(`operative shared agreements expected 6, got ${input.sharedApproved}`)
  if (input.sharedPrices !== 5) reasons.push(`approved prices expected 5, got ${input.sharedPrices}`)
  return { ok: reasons.length === 0, reasons }
}

/** FLAGS section of `supabase db push --help` for the pinned CLI. */
export function assertPinnedDbPushHelp(help: string): string[] {
  const flagsStart = help.search(/\nFLAGS\b/)
  const globalStart = help.search(/\nGLOBAL FLAGS\b/)
  if (flagsStart < 0 || globalStart < 0 || globalStart <= flagsStart) return ["db push help is missing FLAGS"]
  const flags = help.slice(flagsStart, globalStart)
  const failures: string[] = []
  if (!flags.includes("--db-url")) failures.push("db push FLAGS missing --db-url")
  if (!flags.includes("--dry-run")) failures.push("db push FLAGS missing --dry-run")
  if (!flags.includes("--include-all")) failures.push("db push FLAGS missing --include-all")
  if (!flags.includes("--linked")) failures.push("db push FLAGS missing --linked")
  if (!flags.includes("--skip-vault")) failures.push("db push FLAGS missing --skip-vault")
  if (!help.includes("--yes")) failures.push("db push help missing --yes")
  // 2.119.0 help may also list --project-ref. OPS-DEV-R2 still must not mix it with --db-url.
  return failures
}

/** Official OPS-DEV-R2 argv must be --db-url mode only. */
export function assertOfficialPushArgv(argv: readonly string[]): string[] {
  const failures: string[] = []
  if (!argv.includes("db") || !argv.includes("push")) failures.push("expected supabase db push")
  if (!argv.includes("--include-all")) failures.push("missing --include-all")
  if (!argv.includes("--skip-vault")) failures.push("missing --skip-vault")
  if (!argv.includes("--yes")) failures.push("missing --yes")
  if (!argv.some(item => item.startsWith("--db-url="))) failures.push("missing --db-url")
  if (argv.some(item => item.startsWith("--project-ref"))) failures.push("must not pass --project-ref with --db-url")
  if (argv.includes("--linked")) failures.push("must not pass --linked with --db-url")
  return failures
}

export function assertSourceSha(actual: string, expected: string): string[] {
  const hex = /^[0-9a-f]{40}$/
  const failures: string[] = []
  if (!hex.test(expected)) failures.push("source SHA must be 40 lowercase hex characters")
  if (!hex.test(actual)) failures.push("checked-out SHA must be 40 lowercase hex characters")
  if (failures.length === 0 && actual !== expected) failures.push("checked-out SHA does not match the authorised source SHA")
  return failures
}

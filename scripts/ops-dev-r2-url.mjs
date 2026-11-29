#!/usr/bin/env node
/**
 * Stdin URL validator for OPS-DEV-R2 GitHub Actions.
 * Reads the database URL from stdin. Prints JSON without credentials.
 * Does not connect. Does not print the URL.
 */
const CLEAN = "zxrpyhqjlkkyjphctiam"
const ROLLBACK = "rmzozuiamjcclvtgutgd"
const PROD = "cxwwekdzkkjjbiyofrov"
const DIRECT = `db.${CLEAN}.supabase.co`
const POOLER = "aws-1-eu-west-2.pooler.supabase.com"
const POOLER_USER = `postgres.${CLEAN}`

function refuse(reason) {
  return { ok: false, reason }
}

function namesForbidden(value) {
  return value.includes(ROLLBACK) || value.includes(PROD)
}

export function parseCleanDevDatabaseUrl(raw) {
  if (!raw) return refuse("CLEAN_DEV_SUPABASE_DB_URL is not set. Do not invent it.")
  let url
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
  if (namesForbidden(host) || namesForbidden(user) || namesForbidden(database)) {
    return refuse("Database URL names rollback DEV or Production.")
  }
  for (const [key, value] of url.searchParams.entries()) {
    if (key === "sslmode") continue
    if (value.includes(CLEAN) || namesForbidden(value) || namesForbidden(key)) {
      return refuse("Project ref in query string is refused.")
    }
    return refuse("Unsupported database URL query parameter.")
  }
  if (database !== "postgres") return refuse("Database name must be postgres.")
  if (sslmode !== "require" && sslmode !== "verify-full") {
    return refuse("sslmode must be require or verify-full.")
  }
  if (host === DIRECT) {
    if (port !== 5432) return refuse("Direct host port must be 5432.")
    if (user !== "postgres" && user !== POOLER_USER) return refuse("Direct host username must be postgres.")
    return { ok: true, reason: "Direct host db.zxrpyhqjlkkyjphctiam.supabase.co.", mode: "direct", host, port, database, user, sslmode }
  }
  if (host === POOLER) {
    if (port !== 5432 && port !== 6543) return refuse("Pooler port must be 5432 or 6543.")
    if (user !== POOLER_USER) return refuse("Pooler username must be postgres.zxrpyhqjlkkyjphctiam.")
    return { ok: true, reason: "Pooler host aws-1-eu-west-2.pooler.supabase.com with postgres.zxrpyhqjlkkyjphctiam.", mode: "pooler", host, port, database, user, sslmode }
  }
  return refuse("Hostname is not the authorised clean DEV database or pooler.")
}

if (process.argv.includes("--stdin")) {
  const raw = (await new Response(process.stdin).text()).trim()
  const parsed = parseCleanDevDatabaseUrl(raw)
  process.stdout.write(`${JSON.stringify(parsed)}\n`)
  process.exit(parsed.ok ? 0 : 2)
}

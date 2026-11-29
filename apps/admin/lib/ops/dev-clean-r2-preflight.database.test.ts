/**
 * Live empty-PostgreSQL proof that OPS-DEV-R2 preflight SQL survives a missing
 * supabase_migrations.schema_migrations relation (hosted clean DEV shape).
 */
import { execFile as execFileCb } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdtemp, mkdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  HOSTED_PREFLIGHT_SQL,
  evaluateHostedPreflight,
} from "./dev-clean-r2-url"

const execFile = promisify(execFileCb)
const pgBin = ["/usr/lib/postgresql/16/bin", "/usr/lib/postgresql/17/bin"].find(dir => existsSync(join(dir, "initdb")))
const port = "55491"

let root = ""
let dataDir = ""
let socketDir = ""

async function psql(sql: string): Promise<string> {
  const result = await execFile(join(pgBin!, "psql"), [
    "-h", socketDir, "-p", port, "-U", "postgres", "-d", "postgres",
    "-v", "ON_ERROR_STOP=1", "-t", "-A", "-F", "\t", "-c", sql,
  ])
  return result.stdout.trim()
}

describe.skipIf(!pgBin)("OPS-DEV-R2 empty PostgreSQL preflight", () => {
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "ops-dev-r2-preflight-"))
    dataDir = join(root, "data")
    socketDir = join(root, "socket")
    await mkdir(socketDir)
    await execFile(join(pgBin!, "initdb"), ["-D", dataDir, "--username=postgres", "--auth=trust", "--no-sync", "--locale=C"])
    await execFile(join(pgBin!, "pg_ctl"), [
      "-D", dataDir, "-l", join(root, "server.log"), "-w", "start",
      "-o", `-p ${port} -k ${socketDir} -c listen_addresses=`,
    ])
  }, 60000)

  afterAll(async () => {
    if (pgBin && dataDir) {
      await execFile(join(pgBin, "pg_ctl"), ["-D", dataDir, "-m", "immediate", "-w", "stop"]).catch(() => undefined)
    }
    if (root) await rm(root, { recursive: true, force: true })
  })

  it("returns zeros without 42P01 when schema_migrations is absent", async () => {
    await expect(psql(
      "select case when to_regclass('supabase_migrations.schema_migrations') is null then 0 else (select count(*)::int from supabase_migrations.schema_migrations) end",
    )).rejects.toThrow(/does not exist|42P01/i)

    const row = await psql(HOSTED_PREFLIGHT_SQL)
    const [publicTables, migrationLedgerPresent, authUsersTablePresent] = row.split("\t").map(Number)
    expect(publicTables).toBe(0)
    expect(migrationLedgerPresent).toBe(0)
    expect(authUsersTablePresent).toBe(0)
    expect(evaluateHostedPreflight({
      publicTables,
      migrationLedgerPresent,
      authUsers: 0,
    }).ok).toBe(true)
  })

  it("still reports the ledger as present once the table exists, without false empty", async () => {
    await psql("create schema supabase_migrations")
    await psql("create table supabase_migrations.schema_migrations(version text primary key)")
    await psql("insert into supabase_migrations.schema_migrations(version) values ('20261128140000')")
    const row = await psql(HOSTED_PREFLIGHT_SQL)
    const [, migrationLedgerPresent] = row.split("\t").map(Number)
    expect(migrationLedgerPresent).toBe(1)
    expect(evaluateHostedPreflight({
      publicTables: 0,
      migrationLedgerPresent,
      authUsers: 0,
    }).ok).toBe(false)
  })
})

import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { execFile as execFileCb } from "node:child_process"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"

const execFile = promisify(execFileCb)
const migrations = new URL("../../migrations/", import.meta.url)
const read = (name: string) => readFileSync(new URL(name, migrations), "utf8")
const pgcryptoStatement = "CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;"
const pgcryptoStub =
  "CREATE FUNCTION extensions.gen_random_uuid() RETURNS uuid LANGUAGE sql AS 'SELECT gen_random_uuid()'; CREATE FUNCTION extensions.gen_random_bytes(n integer) RETURNS bytea LANGUAGE sql AS 'SELECT substring(decode(replace(gen_random_uuid()::text,''-'',''''),''hex'') from 1 for n)';"

const chain = [
  "20260916000000_relaunch_guard_data_foundation_v1.sql",
  "20260917080553_single_admin_auth_v1.sql",
  "20260917160740_admin_audit_foundation_v1.sql",
  "20260917183422_admin_client_workspace_v1.sql",
  readdirSync(migrations).find((name) => name.endsWith("_admin_enquiry_triage_v1.sql"))!,
  "20261102200000_telloya_enquiry_infrastructure_v1.sql",
  "20261103200518_telloya_enquiry_phase_05a_02_validation.sql",
  "20261110170000_telloya_enquiry_receptionist_questions_v1.sql",
  "20261219180000_telloya_enquiry_connection_preference_v1.sql",
]

const prelude = `create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, deleted_at timestamptz, banned_until timestamptz);`
const core = read("20260915120000_core_data_foundation_v1.sql").replace(pgcryptoStatement, pgcryptoStub)
const connectionSql = readFileSync(
  new URL("./telloya-enquiry-connection-preference.validation.sql", import.meta.url),
  "utf8",
)
const phaseSql = readFileSync(new URL("./telloya-enquiry-phase-05a-02.validation.sql", import.meta.url), "utf8")

function pgBinDir() {
  return ["/usr/lib/postgresql/16/bin", "/usr/lib/postgresql/17/bin"].find((dir) => existsSync(join(dir, "initdb")))
}

describe("Telloya enquiry connection preference validator", () => {
  const db = new PGlite()

  beforeAll(async () => {
    await db.exec(prelude)
    await db.exec(core)
    for (const name of chain) {
      await db.exec(read(name))
    }
  }, 120000)

  afterAll(async () => {
    await db.close()
  })

  it("keeps the corrective file as the only connection-preference migration", () => {
    const names = readdirSync(migrations).filter((name) => name.includes("connection_preference"))
    expect(names).toEqual(["20261219180000_telloya_enquiry_connection_preference_v1.sql"])
  })

  it("does not rewrite the already-applied Managed Business Number migration", () => {
    const mbn = read("20261218230000_telloya_managed_business_number_v1.sql")
    expect(mbn).not.toContain("admin_private.valid_enquiry_v1")
    const corrective = read("20261219180000_telloya_enquiry_connection_preference_v1.sql")
    expect(corrective).toContain("connectionPreference")
    expect(corrective).toContain("forwardingSupport")
    expect(corrective).not.toContain("GRANT EXECUTE")
    expect(corrective).not.toContain("REVOKE")
  })

  it("preserves existing enquiry validation, persistence, notification and idempotency", async () => {
    await db.exec(phaseSql)
    const rows = await db.query<{ n: number }>("select count(*)::int as n from public.enquiries")
    expect(rows.rows[0].n).toBe(3)
  })

  it("accepts flag-off empty strings, flag-on enums, personalised demo and rejects invalid values", async () => {
    await db.exec(connectionSql)
    const rows = await db.query<{ n: number }>("select count(*)::int as n from public.enquiries")
    expect(rows.rows[0].n).toBe(7)
  })
})

const pgBin = pgBinDir()
const pgPort = "55493"

describe.skipIf(!pgBin)("Telloya enquiry connection preference on real PostgreSQL", () => {
  const root = { path: "" }
  const socket = { path: "" }

  function psqlArgs() {
    return ["-h", socket.path, "-p", pgPort, "-U", "postgres", "-d", "enquiryfix", "-v", "ON_ERROR_STOP=1", "-X", "-t", "-A"]
  }

  beforeAll(async () => {
    root.path = await mkdtemp(join(tmpdir(), "enquiry-connection-"))
    const dataDir = join(root.path, "data")
    socket.path = join(root.path, "socket")
    await mkdir(socket.path)
    await execFile(join(pgBin!, "initdb"), ["-D", dataDir, "--username=postgres", "--auth=trust", "--no-sync", "--locale=C"])
    await execFile(join(pgBin!, "pg_ctl"), [
      "-D",
      dataDir,
      "-l",
      join(root.path, "server.log"),
      "-w",
      "start",
      "-o",
      `-p ${pgPort} -k ${socket.path} -c listen_addresses=`,
    ])
    await execFile(join(pgBin!, "createdb"), ["-h", socket.path, "-p", pgPort, "-U", "postgres", "enquiryfix"])
    const combined = [prelude, core, ...chain.map((name) => read(name))].join("\n")
    const file = join(root.path, "chain.sql")
    await writeFile(file, combined)
    await execFile(join(pgBin!, "psql"), [...psqlArgs(), "-f", file])
  }, 180000)

  afterAll(async () => {
    if (!root.path || !pgBin) return
    await execFile(join(pgBin, "pg_ctl"), ["-D", join(root.path, "data"), "-m", "immediate", "stop"]).catch(() => undefined)
    await rm(root.path, { recursive: true, force: true })
  })

  it("runs the Phase 05A-02 and connection-preference assertions on PostgreSQL", async () => {
    const phaseFile = join(root.path, "phase.sql")
    const connectionFile = join(root.path, "connection.sql")
    await writeFile(phaseFile, phaseSql)
    await writeFile(connectionFile, connectionSql)
    await execFile(join(pgBin!, "psql"), [...psqlArgs(), "-f", phaseFile])
    await execFile(join(pgBin!, "psql"), [...psqlArgs(), "-f", connectionFile])
    const counted = await execFile(join(pgBin!, "psql"), [...psqlArgs(), "-c", "select count(*) from public.enquiries"])
    expect(counted.stdout.trim()).toBe("7")
  })
})

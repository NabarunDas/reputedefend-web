import { describe, expect, it } from "vitest"
import { SEQUENCE_FUNCTION_PRIVILEGE_HARDENING } from "./canonical-dev"
import { migrationSql } from "./harness"
import {
  appliedMigrationHead,
  findMigration,
  migrationChain,
  migrationHead,
  pendingMigrations,
} from "./manifest"
import {
  ADMIN_PRIVATE_PUBLIC_EXECUTE_SQL,
  LOW_PRIVILEGE_SEQUENCE_SQL,
  REVIEWED_NONEMPTY_SEARCH_PATH_FUNCTIONS,
  REVIEWED_NONEMPTY_SEARCH_PATH_SQL,
  SEQUENCE_DEFAULT_LEFTOVER_SQL,
  SERVICE_ROLE_PRIVATE_EXECUTE_SQL,
  SERVICE_ROLE_SEQUENCE_GRANT_SQL,
  SERVICE_ROLE_SEQUENCE_OBJECTS,
  SUPABASE_ADMIN_SEQUENCE_DEFAULT_SQL,
} from "./sequence-function-privileges"

function sqlBody(sql: string): string {
  return sql
    .split("\n")
    .filter(line => !line.trimStart().startsWith("--"))
    .join("\n")
    .toLowerCase()
}

describe("G-B-09 sequence and private-function privilege hardening", () => {
  it("records the overlay as independently applied, never replayed, and not Production", () => {
    expect(findMigration(SEQUENCE_FUNCTION_PRIVILEGE_HARDENING.filename)).toMatchObject({
      version: SEQUENCE_FUNCTION_PRIVILEGE_HARDENING.version,
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
      kind: "additive",
    })
    expect(pendingMigrations().map(entry => entry.filename)).toEqual(["20270102160000_customer_guard_subscription_authority_current_v1.sql"])
    expect(appliedMigrationHead.version).toBe("20270102140000")
    expect(appliedMigrationHead.filename).toBe("20270102140000_customer_payment_retry_authority_current_v1.sql")
    expect(migrationHead.filename).toBe("20270102160000_customer_guard_subscription_authority_current_v1.sql")
    expect(migrationHead.appliedToDev).toBe(false)
    expect(migrationChain).toHaveLength(207)
  })

  it("revokes leftover sequence and PUBLIC execute privileges without GRANTing or touching managed roles", () => {
    const sql = migrationSql(SEQUENCE_FUNCTION_PRIVILEGE_HARDENING.filename)
    const body = sqlBody(sql)
    expect(body).toContain("revoke usage, select, update on sequences from public, anon, authenticated, service_role")
    expect(body).toContain("revoke usage, select, update on all sequences in schema public")
    expect(body).toContain("revoke usage, select, update on all sequences in schema admin_private")
    expect(body).toContain("revoke execute on functions from public")
    expect(body).toContain("revoke all on all functions in schema admin_private")
    expect(body).toContain("extensions.gen_random_bytes")
    expect(body).toContain("set search_path = ''")
    expect(body).toContain("raise exception 'g-b09 unresolved low-privilege sequence privileges remain (%)'")
    expect(body).toContain("raise exception 'g-b09 unresolved leftover sequence default privileges remain (%)'")
    expect(body).toContain("raise exception 'g-b09 unresolved admin_private public execute grants remain (%)'")
    expect(body).toContain("raise exception 'g-b09 unresolved non-empty function search_path remain (%)'")
    expect(body).toContain("deptype = 'e'")
    expect(body).not.toContain("supabase_admin")
    expect(body).not.toContain("schema auth")
    expect(body).not.toContain("schema storage")
    expect(body).not.toContain("grant ")
    expect(body).not.toContain("alter role")
    expect(body).not.toContain("drop role")
    expect(body).not.toContain("pg_auth_members")
    expect(body).not.toContain("setval")
    expect(body).not.toContain("restart")
    expect(body).not.toContain("truncate")
  })

  it("keeps regression probes aligned with the overlay fail-closed checks", () => {
    expect(LOW_PRIVILEGE_SEQUENCE_SQL).toContain("has_sequence_privilege")
    expect(LOW_PRIVILEGE_SEQUENCE_SQL).toContain("anon")
    expect(SEQUENCE_DEFAULT_LEFTOVER_SQL).toContain("defaclobjtype = 'S'")
    expect(SEQUENCE_DEFAULT_LEFTOVER_SQL).toContain("defaclnamespace = 0")
    expect(ADMIN_PRIVATE_PUBLIC_EXECUTE_SQL).toContain("admin_private")
    expect(ADMIN_PRIVATE_PUBLIC_EXECUTE_SQL).toContain("a.grantee = 0")
    expect(REVIEWED_NONEMPTY_SEARCH_PATH_SQL).toContain('search_path=""')
    expect(SERVICE_ROLE_SEQUENCE_GRANT_SQL).toContain("service_role")
    expect(SERVICE_ROLE_PRIVATE_EXECUTE_SQL).toContain("service_role")
    expect(SUPABASE_ADMIN_SEQUENCE_DEFAULT_SQL).toContain("supabase_admin")
    expect([...SERVICE_ROLE_SEQUENCE_OBJECTS]).toEqual([
      "public.payment_ledger_id_seq",
      "public.guard_check_obligation_events_id_seq",
      "public.provider_connection_events_id_seq",
      "public.paid_service_agreement_events_id_seq",
    ])
    expect(REVIEWED_NONEMPTY_SEARCH_PATH_FUNCTIONS).toHaveLength(7)
  })
})

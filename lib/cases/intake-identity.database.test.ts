/**
 * PGlite regression for public Get Help intake identity.
 * A later enquiry that reuses an existing customer email must not overwrite
 * that customer's stored display name. The submitted contact name lives on
 * the case intake snapshot only. This does not connect to hosted DEV or
 * Production and does not rewrite historical records.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"

const migrationsDir = new URL("../../supabase/migrations/", import.meta.url)
const db = new PGlite()

type IntakeRow = {
  case_id: string
  customer_id: string
  business_id: string
  location_id: string
  was_existing: boolean
  intake_snapshot: { submittedContactName?: string; fullName?: string }
}

function loadSql(filename: string) {
  return readFileSync(new URL(filename, migrationsDir), "utf8")
}

async function intake(options: {
  email: string
  name: string
  business: string
  country?: string
  snapshot?: Record<string, unknown>
}) {
  const key = crypto.randomUUID()
  const snapshot = {
    service: "profile-recovery",
    fullName: options.name,
    submittedContactName: options.name,
    email: options.email,
    businessName: options.business,
    country: options.country ?? "United Kingdom",
    details: "The listing needs a recovery review.",
    ...options.snapshot,
  }
  const result = await db.query<IntakeRow>(
    `select case_id, customer_id, business_id, location_id, was_existing, intake_snapshot
     from public.create_case_intake_v1(
       $1::uuid, 'PROFILE_RECOVERY', null, $2, $3, null, $4, $5, null, null, null,
       'The listing needs a recovery review.', true, true, $6::jsonb, 'ops@example.com'
     )`,
    [key, options.name, options.email, options.business, options.country ?? "United Kingdom", JSON.stringify(snapshot)],
  )
  return { key, row: result.rows[0] }
}

async function customerName(id: string) {
  const result = await db.query<{ full_name: string; email: string; phone: string | null }>(
    "select full_name, email, phone from public.customers where id = $1",
    [id],
  )
  return result.rows[0]
}

beforeAll(async () => {
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;")
  const core = loadSql("20260915120000_core_data_foundation_v1.sql")
  await db.exec(core.replace(
    "CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;",
    "CREATE FUNCTION extensions.gen_random_uuid() RETURNS uuid LANGUAGE sql AS 'SELECT gen_random_uuid()'; CREATE FUNCTION extensions.gen_random_bytes(n integer) RETURNS bytea LANGUAGE sql AS 'SELECT substring(decode(replace(gen_random_uuid()::text,''-'',''''),''hex'') from 1 for n)';",
  ))
  await db.exec(loadSql("20260915193000_case_intake_transaction_v1.sql"))
  await db.exec(loadSql("20261017113702_get_help_legacy_country_match_dev_v1.sql"))
  await db.exec(loadSql("20261227160000_intake_preserve_customer_identity_v1.sql"))
}, 30000)

afterAll(async () => {
  await db.close()
})

describe("intake identity preservation", () => {
  it("does not overwrite a verified customer display name when a later enquiry reuses the email", async () => {
    await db.exec("BEGIN")
    try {
      const first = await intake({
        email: "harbour@example.com",
        name: "North Harbour Owner",
        business: "North Harbour Clinic",
      })
      expect(await customerName(first.row.customer_id)).toMatchObject({
        full_name: "North Harbour Owner",
        email: "harbour@example.com",
      })
      expect(first.row.intake_snapshot.submittedContactName).toBe("North Harbour Owner")

      const second = await intake({
        email: "harbour@example.com",
        name: "Harbour QA Two Contact",
        business: "Harbour QA Two",
      })
      expect(second.row.customer_id).toBe(first.row.customer_id)
      expect(second.row.business_id).not.toBe(first.row.business_id)
      expect(second.row.case_id).not.toBe(first.row.case_id)
      expect(second.row.was_existing).toBe(false)
      expect(await customerName(second.row.customer_id)).toMatchObject({
        full_name: "North Harbour Owner",
        email: "harbour@example.com",
      })
      expect(second.row.intake_snapshot.submittedContactName).toBe("Harbour QA Two Contact")
      expect(second.row.intake_snapshot.fullName).toBe("Harbour QA Two Contact")

      const third = await intake({
        email: "harbour@example.com",
        name: "Another Harbour Contact",
        business: "North Harbour Clinic",
      })
      expect(third.row.customer_id).toBe(first.row.customer_id)
      expect(third.row.business_id).toBe(first.row.business_id)
      expect(third.row.case_id).not.toBe(first.row.case_id)
      expect(await customerName(third.row.customer_id)).toEqual({
        full_name: "North Harbour Owner",
        email: "harbour@example.com",
        phone: null,
      })
      expect(third.row.intake_snapshot.submittedContactName).toBe("Another Harbour Contact")

      const customers = await db.query<{ n: number }>("select count(*)::int as n from public.customers")
      const businesses = await db.query<{ n: number }>("select count(*)::int as n from public.businesses")
      const cases = await db.query<{ n: number }>("select count(*)::int as n from public.cases")
      expect(customers.rows[0].n).toBe(1)
      expect(businesses.rows[0].n).toBe(2)
      expect(cases.rows[0].n).toBe(3)
    } finally {
      await db.exec("ROLLBACK")
    }
  })

  it("still records the submitted name on a new customer", async () => {
    await db.exec("BEGIN")
    try {
      const created = await intake({
        email: "new-harbour@example.com",
        name: "Fresh Harbour Contact",
        business: "Fresh Harbour",
      })
      expect(await customerName(created.row.customer_id)).toMatchObject({
        full_name: "Fresh Harbour Contact",
        email: "new-harbour@example.com",
      })
      expect(created.row.intake_snapshot.submittedContactName).toBe("Fresh Harbour Contact")
    } finally {
      await db.exec("ROLLBACK")
    }
  })

  it("keeps the identity CREATE OR REPLACE source-only and does not rewrite historical rows", () => {
    const sql = loadSql("20261227160000_intake_preserve_customer_identity_v1.sql")
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.create_case_intake_v1(")
    expect(sql).toContain("submittedContactName")
    expect(sql).not.toMatch(/full_name = v_full_name/)
    expect(sql).not.toMatch(/UPDATE public\.customers[\s\S]*full_name/)
    expect(sql).not.toMatch(/UPDATE public\.cases/)
    expect(sql).not.toMatch(/Meadow Test Clinic|RV-26-KVCR8E/i)
    expect(sql).toMatch(/Do not apply without owner approval/)
    expect(sql).toMatch(/Do not replay 20261227120000/)
  })
})

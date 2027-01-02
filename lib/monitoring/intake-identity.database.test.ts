/**
 * PGlite regression for public monitoring intake identity.
 * A later /start-monitoring submission that reuses an existing customer email
 * must not overwrite that customer's stored display name or phone. Submitted
 * contact details live on the monitoring intake snapshot. This does not
 * connect to hosted DEV or Production and does not rewrite historical records.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { readFileSync, readdirSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"

const migrationsDir = new URL("../../supabase/migrations/", import.meta.url)
const db = new PGlite()
const OVERLAY = "20270101200000_monitoring_preserve_customer_identity_v1.sql"

type MonitoringRow = {
  monitoring_request_id: string
  customer_id: string
  business_id: string
  location_id: string
  status: string
  was_existing: boolean
  customer_communication_id: string | null
  customer_communication_status: string | null
  customer_communication_recipient: string | null
  internal_communication_id: string | null
  internal_communication_status: string | null
  internal_communication_recipient: string | null
  intake_snapshot: {
    submittedContactName?: string
    submittedContactPhone?: string | null
    fullName?: string
    phone?: string
    email?: string
  }
}

function loadSql(filename: string) {
  return readFileSync(new URL(filename, migrationsDir), "utf8")
}

async function monitoring(options: {
  email: string
  name: string
  business: string
  country?: string
  phone?: string | null
  website?: string | null
  profile?: string
  locations?: number
  snapshot?: Record<string, unknown>
  key?: string
}) {
  const key = options.key ?? crypto.randomUUID()
  const profile = options.profile ?? "https://maps.google.com/?cid=harbour"
  const snapshot = {
    fullName: options.name,
    email: options.email,
    phone: options.phone ?? "",
    businessName: options.business,
    country: options.country ?? "United Kingdom",
    websiteUrl: options.website ?? "",
    businessProfileUrl: profile,
    numberOfLocations: options.locations ?? 1,
    termsAccepted: true,
    source: "start-monitoring",
    ...options.snapshot,
  }
  const result = await db.query<MonitoringRow>(
    `select monitoring_request_id, customer_id, business_id, location_id, status,
            was_existing, customer_communication_id, customer_communication_status,
            customer_communication_recipient, internal_communication_id,
            internal_communication_status, internal_communication_recipient,
            intake_snapshot
     from public.create_monitoring_request_v1(
       $1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, true, $10::jsonb, 'ops@example.com'
     )`,
    [
      key,
      options.name,
      options.email,
      options.phone ?? null,
      options.business,
      options.country ?? "United Kingdom",
      options.website ?? null,
      profile,
      options.locations ?? 1,
      JSON.stringify(snapshot),
    ],
  )
  return { key, row: result.rows[0] }
}

async function customerRow(id: string) {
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
  await db.exec(loadSql("20260916000000_relaunch_guard_data_foundation_v1.sql"))
  await db.exec(loadSql(OVERLAY))
}, 30000)

afterAll(async () => {
  await db.close()
})

describe("monitoring intake identity preservation", () => {
  it("does not overwrite an existing unverified customer row that was not created by monitoring", async () => {
    await db.exec("BEGIN")
    try {
      const seeded = await db.query<{ id: string }>(
        `insert into public.customers (full_name, email, phone)
         values ('Seeded Unverified Owner', 'seeded.harbour@example.com', null)
         returning id`,
      )
      const created = await monitoring({
        email: "seeded.harbour@example.com",
        name: "Public Monitoring Contact",
        business: "Seeded Harbour",
        phone: "+44 7700 900888",
      })
      expect(created.row.customer_id).toBe(seeded.rows[0].id)
      expect(await customerRow(created.row.customer_id)).toEqual({
        full_name: "Seeded Unverified Owner",
        email: "seeded.harbour@example.com",
        phone: null,
      })
      expect(created.row.intake_snapshot.submittedContactName).toBe("Public Monitoring Contact")
      expect(created.row.intake_snapshot.submittedContactPhone).toBe("+44 7700 900888")
    } finally {
      await db.exec("ROLLBACK")
    }
  })

  it("does not overwrite a monitoring-created customer name or phone when a later request reuses the email", async () => {
    await db.exec("BEGIN")
    try {
      const first = await monitoring({
        email: "harbour.guard@example.com",
        name: "North Harbour Owner",
        business: "North Harbour Clinic",
        phone: "+44 7700 900111",
      })
      expect(await customerRow(first.row.customer_id)).toEqual({
        full_name: "North Harbour Owner",
        email: "harbour.guard@example.com",
        phone: "+44 7700 900111",
      })
      expect(first.row.status).toBe("REQUESTED")
      expect(first.row.was_existing).toBe(false)
      expect(first.row.intake_snapshot.submittedContactName).toBe("North Harbour Owner")
      expect(first.row.intake_snapshot.submittedContactPhone).toBe("+44 7700 900111")
      expect(first.row.intake_snapshot.fullName).toBe("North Harbour Owner")
      expect(first.row.customer_communication_recipient).toBe("harbour.guard@example.com")
      expect(first.row.internal_communication_recipient).toBe("ops@example.com")
      expect(first.row.customer_communication_status).toBe("PENDING")

      const second = await monitoring({
        email: "harbour.guard@example.com",
        name: "Harbour QA Two Contact",
        business: "Harbour QA Two",
        phone: "+44 7700 900222",
        profile: "https://maps.google.com/?cid=harbour-two",
      })
      expect(second.row.customer_id).toBe(first.row.customer_id)
      expect(second.row.business_id).not.toBe(first.row.business_id)
      expect(second.row.monitoring_request_id).not.toBe(first.row.monitoring_request_id)
      expect(second.row.was_existing).toBe(false)
      expect(await customerRow(second.row.customer_id)).toEqual({
        full_name: "North Harbour Owner",
        email: "harbour.guard@example.com",
        phone: "+44 7700 900111",
      })
      expect(second.row.intake_snapshot.submittedContactName).toBe("Harbour QA Two Contact")
      expect(second.row.intake_snapshot.submittedContactPhone).toBe("+44 7700 900222")
      expect(second.row.intake_snapshot.fullName).toBe("Harbour QA Two Contact")

      const customers = await db.query<{ n: number }>("select count(*)::int as n from public.customers")
      expect(customers.rows[0].n).toBe(1)
    } finally {
      await db.exec("ROLLBACK")
    }
  })

  it("does not fill an existing blank phone from a later public monitoring request", async () => {
    await db.exec("BEGIN")
    try {
      const first = await monitoring({
        email: "blank.harbour@example.com",
        name: "Verified Harbour Owner",
        business: "North Harbour Clinic",
        phone: null,
      })
      expect(await customerRow(first.row.customer_id)).toMatchObject({
        full_name: "Verified Harbour Owner",
        phone: null,
      })
      const second = await monitoring({
        email: "blank.harbour@example.com",
        name: "Harbour QA Two Contact",
        business: "Harbour QA Two",
        phone: "+44 7700 900999",
        profile: "https://maps.google.com/?cid=blank-two",
      })
      expect(second.row.customer_id).toBe(first.row.customer_id)
      expect(await customerRow(second.row.customer_id)).toEqual({
        full_name: "Verified Harbour Owner",
        email: "blank.harbour@example.com",
        phone: null,
      })
      expect(second.row.intake_snapshot.submittedContactPhone).toBe("+44 7700 900999")
    } finally {
      await db.exec("ROLLBACK")
    }
  })

  it("keeps stored contact when a later request submits a blank phone and a changed name", async () => {
    await db.exec("BEGIN")
    try {
      const first = await monitoring({
        email: "stored.harbour@example.com",
        name: "Stored Harbour Owner",
        business: "North Harbour Clinic",
        phone: "+44 7700 900111",
      })
      const second = await monitoring({
        email: "stored.harbour@example.com",
        name: "Another Harbour Contact",
        business: "Harbour QA Two",
        phone: "",
        profile: "https://maps.google.com/?cid=stored-two",
      })
      expect(second.row.customer_id).toBe(first.row.customer_id)
      expect(await customerRow(second.row.customer_id)).toEqual({
        full_name: "Stored Harbour Owner",
        email: "stored.harbour@example.com",
        phone: "+44 7700 900111",
      })
      expect(second.row.intake_snapshot.submittedContactName).toBe("Another Harbour Contact")
      expect(second.row.intake_snapshot.submittedContactPhone).toBeNull()
    } finally {
      await db.exec("ROLLBACK")
    }
  })

  it("matches an existing customer case-insensitively without rewriting identity", async () => {
    await db.exec("BEGIN")
    try {
      const first = await monitoring({
        email: "Case.Sensitive@example.com",
        name: "Original Owner",
        business: "Original Business",
        phone: "+44 7700 900333",
      })
      const second = await monitoring({
        email: "case.sensitive@example.com",
        name: "Submitted Owner",
        business: "Submitted Business",
        phone: "+44 7700 900444",
        profile: "https://maps.google.com/?cid=case-two",
      })
      expect(second.row.customer_id).toBe(first.row.customer_id)
      expect(await customerRow(second.row.customer_id)).toEqual({
        full_name: "Original Owner",
        email: "Case.Sensitive@example.com",
        phone: "+44 7700 900333",
      })
    } finally {
      await db.exec("ROLLBACK")
    }
  })

  it("returns the existing monitoring request on duplicate/retry without changing the customer", async () => {
    await db.exec("BEGIN")
    try {
      const first = await monitoring({
        email: "retry.harbour@example.com",
        name: "Retry Owner",
        business: "Retry Business",
        phone: "+44 7700 900555",
      })
      const replay = await monitoring({
        email: "retry.harbour@example.com",
        name: "Changed Retry Name",
        business: "Changed Retry Business",
        phone: "+44 7700 900666",
        key: first.key,
      })
      expect(replay.row.was_existing).toBe(true)
      expect(replay.row.monitoring_request_id).toBe(first.row.monitoring_request_id)
      expect(replay.row.customer_communication_id).toBe(first.row.customer_communication_id)
      expect(replay.row.internal_communication_id).toBe(first.row.internal_communication_id)
      expect(await customerRow(replay.row.customer_id)).toEqual({
        full_name: "Retry Owner",
        email: "retry.harbour@example.com",
        phone: "+44 7700 900555",
      })
      const requests = await db.query<{ n: number }>("select count(*)::int as n from public.monitoring_requests")
      expect(requests.rows[0].n).toBe(1)
    } finally {
      await db.exec("ROLLBACK")
    }
  })

  it("reuses an existing customer on unique-violation race fallback without overwriting contact", async () => {
    // PGlite exposes one backend and cannot interleave two concurrent INSERTs
    // against customers_email_lower_idx. This local fixture hides the existing
    // row from SELECT until the RPC INSERT begins, so the actual
    // create_monitoring_request_v1 unique_violation handler runs. Sequences are
    // non-transactional, so setval survives the INSERT subtransaction abort and
    // the handler SELECT can see the row. This does not copy the RPC body.
    await db.exec("BEGIN")
    try {
      await db.exec(`
        alter table public.customers rename to customers_identity_base;
        create sequence public.monitoring_identity_race_visible minvalue 0 start with 0;
        select setval('public.monitoring_identity_race_visible', 0, true);
        create view public.customers as
          select * from public.customers_identity_base
          where lower(email) is distinct from 'race.harbour@example.com'
             or (select last_value from public.monitoring_identity_race_visible) <> 0;
        insert into public.customers_identity_base (full_name, email, phone)
        values ('Race Existing Owner', 'race.harbour@example.com', '+44 7700 900000');
        create function public.monitoring_identity_race_mark_insert() returns trigger
        language plpgsql as $fn$
        begin
          if lower(new.email) = 'race.harbour@example.com' then
            perform setval('public.monitoring_identity_race_visible', 1, true);
          end if;
          return new;
        end;
        $fn$;
        create trigger monitoring_identity_race_mark_insert
          before insert on public.customers_identity_base
          for each row execute function public.monitoring_identity_race_mark_insert();
        create function public.customers_identity_instead_insert() returns trigger
        language plpgsql as $fn$
        declare
          inserted public.customers_identity_base;
        begin
          insert into public.customers_identity_base (full_name, email, phone)
          values (new.full_name, new.email, new.phone)
          returning * into inserted;
          new.id := inserted.id;
          new.full_name := inserted.full_name;
          new.email := inserted.email;
          new.phone := inserted.phone;
          new.created_at := inserted.created_at;
          new.updated_at := inserted.updated_at;
          return new;
        end;
        $fn$;
        create trigger customers_identity_instead_insert
          instead of insert on public.customers
          for each row execute function public.customers_identity_instead_insert();
      `)
      const existing = await db.query<{ id: string }>(
        "select id from public.customers_identity_base where email = 'race.harbour@example.com'",
      )
      const created = await monitoring({
        email: "race.harbour@example.com",
        name: "Attacker Name",
        business: "Race Business",
        phone: "+44 7700 900999",
      })
      const insertAttempted = await db.query<{ last_value: string }>(
        "select last_value::text as last_value from public.monitoring_identity_race_visible",
      )
      expect(insertAttempted.rows[0].last_value).toBe("1")
      expect(created.row.customer_id).toBe(existing.rows[0].id)
      expect(await customerRow(created.row.customer_id)).toEqual({
        full_name: "Race Existing Owner",
        email: "race.harbour@example.com",
        phone: "+44 7700 900000",
      })
      expect(created.row.intake_snapshot.submittedContactName).toBe("Attacker Name")
      expect(created.row.intake_snapshot.submittedContactPhone).toBe("+44 7700 900999")
      const customers = await db.query<{ n: number }>(
        "select count(*)::int as n from public.customers_identity_base",
      )
      expect(customers.rows[0].n).toBe(1)
      const requests = await db.query<{ n: number }>(
        "select count(*)::int as n from public.monitoring_requests",
      )
      expect(requests.rows[0].n).toBe(1)
      const comms = await db.query<{ n: number }>(
        "select count(*)::int as n from public.communications where monitoring_request_id = $1",
        [created.row.monitoring_request_id],
      )
      expect(comms.rows[0].n).toBe(2)
      expect(created.row.customer_communication_recipient).toBe("race.harbour@example.com")
      expect(created.row.internal_communication_recipient).toBe("ops@example.com")
    } finally {
      await db.exec("ROLLBACK")
    }
  })

  it("still records submitted contact on a newly created customer", async () => {
    await db.exec("BEGIN")
    try {
      const created = await monitoring({
        email: "new.harbour@example.com",
        name: "Fresh Harbour Contact",
        business: "Fresh Harbour",
        phone: "+44 7700 900444",
      })
      expect(await customerRow(created.row.customer_id)).toEqual({
        full_name: "Fresh Harbour Contact",
        email: "new.harbour@example.com",
        phone: "+44 7700 900444",
      })
      expect(created.row.intake_snapshot.submittedContactName).toBe("Fresh Harbour Contact")
      expect(created.row.intake_snapshot.fullName).toBe("Fresh Harbour Contact")
    } finally {
      await db.exec("ROLLBACK")
    }
  })

  it("does not rewrite a different customer's identity", async () => {
    await db.exec("BEGIN")
    try {
      const first = await monitoring({
        email: "alpha.harbour@example.com",
        name: "Alpha Owner",
        business: "Alpha Business",
        phone: "+44 7700 900001",
      })
      const other = await monitoring({
        email: "beta.harbour@example.com",
        name: "Beta Owner",
        business: "Beta Business",
        phone: "+44 7700 900002",
        profile: "https://maps.google.com/?cid=beta",
      })
      expect(other.row.customer_id).not.toBe(first.row.customer_id)
      await monitoring({
        email: "alpha.harbour@example.com",
        name: "Alpha Attacker",
        business: "Alpha Two",
        phone: "+44 7700 900003",
        profile: "https://maps.google.com/?cid=alpha-two",
      })
      expect(await customerRow(first.row.customer_id)).toEqual({
        full_name: "Alpha Owner",
        email: "alpha.harbour@example.com",
        phone: "+44 7700 900001",
      })
      expect(await customerRow(other.row.customer_id)).toEqual({
        full_name: "Beta Owner",
        email: "beta.harbour@example.com",
        phone: "+44 7700 900002",
      })
    } finally {
      await db.exec("ROLLBACK")
    }
  })

  it("revokes anon and authenticated execute and grants service_role only", async () => {
    const grants = await db.query<{ grantee: string; privilege: string }>(`
      select grantee, privilege_type as privilege
      from information_schema.routine_privileges
      where routine_schema = 'public'
        and routine_name = 'create_monitoring_request_v1'
    `)
    const byRole = Object.fromEntries(grants.rows.map(row => [row.grantee, row.privilege]))
    expect(byRole.anon).toBeUndefined()
    expect(byRole.authenticated).toBeUndefined()
    expect(byRole.PUBLIC ?? byRole.public).toBeUndefined()
    expect(byRole.service_role).toBe("EXECUTE")
  })

  it("keeps the overlay source-only and does not rewrite historical rows or unrelated intake", () => {
    const sql = loadSql(OVERLAY)
    expect(Buffer.byteLength(sql)).toBe(15669)
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.create_monitoring_request_v1(")
    expect(sql).toContain("submittedContactName")
    expect(sql).toContain("submittedContactPhone")
    expect(sql).toContain("EXCEPTION WHEN unique_violation THEN")
    expect(sql).toContain("communications_invitation_case_check")
    expect(sql).toContain("num_nonnulls(case_id, monitoring_request_id, guard_alert_id) = 1")
    expect(sql).toContain("lower(existing_customer.email) = lower(v_email)")
    expect(sql).not.toMatch(/full_name = v_full_name/)
    expect(sql).not.toMatch(/UPDATE public\.customers[\s\S]*full_name/)
    expect(sql).not.toMatch(/UPDATE public\.customers[\s\S]*SET[\s\S]*phone/)
    expect(sql).not.toMatch(/UPDATE public\.cases/)
    expect(sql).not.toMatch(/CREATE OR REPLACE FUNCTION public\.create_case_intake_v1/)
    expect(sql).not.toMatch(/Meadow Test Clinic|RV-26-KVCR8E/i)
    expect(sql).toMatch(/Do not apply without owner approval/)
    expect(sql).toMatch(/Never replay 20270101180000/)
    expect(sql).toMatch(/Never replay 20261227160000/)
    expect(sql).toMatch(/This does not enable MONITORING_PERSISTENCE_ENABLED/)
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.create_monitoring_request_v1")
    expect(sql).toContain("FROM anon")
    expect(sql).toContain("FROM authenticated")
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.create_monitoring_request_v1")
    expect(sql).toContain("TO service_role")
    expect(sql).toContain("SET search_path = ''")
    expect(sql).toContain("SECURITY DEFINER")

    const later = readdirSync(new URL(".", migrationsDir))
      .filter(name => name.endsWith(".sql") && name > OVERLAY)
    expect(later).toEqual([
      "20270102120000_customer_evidence_begin_receipt_current_v1.sql",
      "20270102140000_customer_payment_retry_authority_current_v1.sql",
      "20270102160000_customer_guard_subscription_authority_current_v1.sql",
    ])
    for (const filename of later) {
      const laterSql = loadSql(filename)
      expect(laterSql).not.toMatch(/CREATE OR REPLACE FUNCTION public\.create_monitoring_request_v1/)
      expect(laterSql).not.toMatch(/UPDATE public\.customers[\s\S]*full_name/)
      expect(laterSql).toContain("Source-only. Do not apply without owner approval.")
    }

    const otherPublicIntake = [
      "20260916000000_relaunch_guard_data_foundation_v1.sql",
    ]
    for (const filename of otherPublicIntake) {
      const body = loadSql(filename)
      if (filename === "20260916000000_relaunch_guard_data_foundation_v1.sql") {
        expect(body).toMatch(/phone = CASE WHEN v_phone IS NOT NULL THEN v_phone ELSE matched_customer\.phone END/)
      }
    }
    const caseOverlay = loadSql("20261227160000_intake_preserve_customer_identity_v1.sql")
    expect(caseOverlay).not.toMatch(/UPDATE public\.customers[\s\S]*full_name/)
  })
})

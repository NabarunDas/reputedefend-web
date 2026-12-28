/**
 * Disposable check for source-only DEV payment idle recovery.
 * Nothing here connects to a live database, charges a card, or sends mail.
 */
import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { applyChain, preparePlatform } from "../recovery/harness"

const db = new PGlite()
const recoverySql = readFileSync(new URL("../../../../supabase/dev-only/dev_payment_event_recovery_v1.sql", import.meta.url), "utf8")
const productionRecoverySql = readFileSync(new URL("../../../../supabase/dev-only/production_payment_event_recovery_v1.sql", import.meta.url), "utf8")
const productionScheduleSql = readFileSync(new URL("../../../../supabase/dev-only/production_payment_event_schedule.sql", import.meta.url), "utf8")
const dispatchUrl = "https://profilerelaunch-admin-git-develop-clientcove.vercel.app/api/internal/jobs/dev-payment-events"
const historicalId = "evt_hist_held01"
const freshId = "evt_fresh_ok01"
const historicalInvoiceId = "evt_hist_invoice1"
const freshInvoiceId = "evt_fresh_invoice1"
const historicalConfirmationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const freshConfirmationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"

type Json = Record<string, unknown> & {
  status?: string
  reason?: string
  eligible?: number
  wake?: string
  requestId?: number
  httpStatus?: number
  events?: Array<{ eventId?: string }>
  unprocessed?: number
  cadenceSeconds?: number
  cron?: string
  jobName?: string
}

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}

async function rpc<T>(name: string, args: unknown[] = []): Promise<T> {
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`
  return (await rows<{ value: T }>(sql, args))[0].value
}

async function count(sql: string, params: unknown[] = []) {
  return Number((await rows<{ n: number }>(sql, params))[0]?.n ?? 0)
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS net;
    CREATE TABLE net.http_request_queue (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY
    );
    CREATE TABLE net._http_response (
      id bigint PRIMARY KEY,
      status_code integer,
      content_type text,
      headers jsonb,
      content text,
      timed_out boolean,
      error_msg text,
      created timestamptz DEFAULT now()
    );
    GRANT ALL ON TABLE net.http_request_queue TO PUBLIC, anon, authenticated;
    GRANT ALL ON TABLE net._http_response TO PUBLIC, anon, authenticated;
    CREATE TABLE net._http_request (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      method text NOT NULL CHECK (method = 'GET'),
      url text NOT NULL,
      headers jsonb,
      timeout_milliseconds integer
    );
    CREATE FUNCTION net.http_get(url text, params jsonb DEFAULT '{}'::jsonb, headers jsonb DEFAULT '{}'::jsonb, timeout_milliseconds integer DEFAULT 1000)
    RETURNS bigint LANGUAGE plpgsql AS $fn$
    DECLARE v_id bigint;
    BEGIN
      INSERT INTO net._http_request(method, url, headers, timeout_milliseconds)
      VALUES ('GET', url, headers, timeout_milliseconds)
      RETURNING id INTO v_id;
      RETURN v_id;
    END $fn$;
    CREATE SCHEMA IF NOT EXISTS vault;
    CREATE TABLE vault.decrypted_secrets (name text PRIMARY KEY, decrypted_secret text);
    CREATE SCHEMA IF NOT EXISTS cron;
    CREATE TABLE cron.job (
      jobid bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      schedule text,
      command text,
      active boolean DEFAULT true,
      jobname text
    );
    CREATE FUNCTION cron.schedule(job_name text, schedule text, command text)
    RETURNS bigint LANGUAGE plpgsql AS $fn$
    DECLARE v_id bigint;
    BEGIN
      INSERT INTO cron.job(jobname, schedule, command)
      VALUES (job_name, schedule, command)
      RETURNING jobid INTO v_id;
      RETURN v_id;
    END $fn$;
    CREATE FUNCTION cron.unschedule(job_id bigint)
    RETURNS boolean LANGUAGE plpgsql AS $fn$
    BEGIN
      DELETE FROM cron.job WHERE jobid = job_id;
      RETURN FOUND;
    END $fn$;
    INSERT INTO cron.job(jobname, schedule, command)
    VALUES
      ('dev-mail-dispatch-recovery', '*/5 * * * *', 'SELECT public.dev_mail_dispatch_recovery_v1()'),
      ('dev-mail-pack-retry-recovery', '*/5 * * * *', 'SELECT public.dev_mail_pack_retry_recovery_v1()');
  `)
  await db.exec(recoverySql)
  await db.query(
    `insert into vault.decrypted_secrets(name, decrypted_secret) values
      ('dev_payment_event_url', $1),
      ('dev_payment_event_bearer', $2),
      ('dev_payment_event_bypass', $3)`,
    [dispatchUrl, "b".repeat(32), "p".repeat(32)],
  )
}, 180000)

afterAll(async () => { await db.close() })

describe("DEV payment idle recovery", () => {
  it("does not HTTP-wake until activation, then wakes even when the queue is empty", async () => {
    expect(await rpc<Json>("dev_payment_event_recovery_v1", [])).toMatchObject({
      status: "success",
      eligible: 0,
      wake: "not_installed",
    })
    expect(await count("select count(*)::int as n from net._http_request")).toBe(0)

    await db.exec(`
      insert into admin_private.dev_payment_event_activation(id, active_from, note)
      values (1, now(), 'Test activation for idle recovery rehearsal.');
    `)
    const empty = await rpc<Json>("dev_payment_event_recovery_v1", [])
    expect(empty).toMatchObject({ status: "pending", eligible: 0, wake: "requested", requestId: 1 })
    expect(JSON.stringify(empty)).not.toMatch(/b{32}|p{32}|Bearer /)
    const calls = await rows<{ method: string; url: string; headers: { Authorization?: string; "x-vercel-protection-bypass"?: string } }>(
      "select method, url, headers from net._http_request order by id",
    )
    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe("GET")
    expect(calls[0].url).toBe(dispatchUrl)
    expect(calls[0].url).not.toContain("?")
    expect(calls[0].headers.Authorization).toBe(`Bearer ${"b".repeat(32)}`)
    expect(calls[0].headers["x-vercel-protection-bypass"]).toBe("p".repeat(32))
  })

  it("holds historical pending test payments and still claims a fresh event", async () => {
    expect(await rpc<Json>("payment_receive_stripe_event_v1", [historicalId, "payment_intent.succeeded", "pi_hist_1", false])).toMatchObject({
      status: "success",
    })
    await db.exec(`
      insert into admin_private.dev_payment_legacy_hold(provider_event_id, reason)
      values ('${historicalId}', 'Held at idle-scheduler install rehearsal.');
    `)
    expect(await rpc<Json>("dev_payment_event_candidates_v1", [20])).toMatchObject({
      status: "success",
      events: [],
    })
    expect(await rpc<Json>("dev_payment_event_claim_v1", [historicalId, true])).toMatchObject({
      status: "denied",
      reason: "legacy_hold",
    })

    expect(await rpc<Json>("payment_receive_stripe_event_v1", [freshId, "payment_intent.succeeded", "pi_fresh_1", false])).toMatchObject({
      status: "success",
    })
    const listed = await rpc<Json>("dev_payment_event_candidates_v1", [20])
    expect(listed.events?.map(event => event.eventId)).toEqual([freshId])
    expect(await rpc<Json>("dev_payment_event_claim_v1", [freshId, true])).toMatchObject({
      status: "success",
      eventId: freshId,
    })
  })

  it("restricts pg_net queue tables from PUBLIC, anon, and authenticated without breaking mail recovery", async () => {
    const privileges = await rows<{
      table_name: string
      anon_select: boolean
      authenticated_select: boolean
      owner_select: boolean
    }>(`
      select relname as table_name,
        has_table_privilege('anon', n.oid, 'SELECT') as anon_select,
        has_table_privilege('authenticated', n.oid, 'SELECT') as authenticated_select,
        has_table_privilege(current_user, n.oid, 'SELECT') as owner_select
      from pg_class n
      join pg_namespace ns on ns.oid = n.relnamespace
      where ns.nspname = 'net' and relname in ('http_request_queue', '_http_response')
      order by relname
    `)
    expect(privileges).toEqual([
      { table_name: "_http_response", anon_select: false, authenticated_select: false, owner_select: true },
      { table_name: "http_request_queue", anon_select: false, authenticated_select: false, owner_select: true },
    ])
    await expect(rpc<Json>("dev_mail_dispatch_recovery_v1", [])).resolves.toMatchObject({ status: expect.stringMatching(/success|pending|blocked/) })
  })

  it("holds historical commercial invoices and still lists a fresh invoice", async () => {
    expect(await rpc<Json>("payment_receive_stripe_event_v1", [historicalInvoiceId, "invoice.paid", "in_hist_1", false])).toMatchObject({
      status: "success",
    })
    await db.exec(`
      insert into admin_private.dev_payment_legacy_hold(provider_event_id, reason)
      values ('${historicalInvoiceId}', 'Held commercial invoice at idle-scheduler install rehearsal.');
    `)
    expect(await rpc<Json>("commercial_payment_invoice_candidates_v1", [20])).toMatchObject({
      status: "success",
      events: [],
    })
    expect(await rpc<Json>("commercial_payment_invoice_claim_v1", [historicalInvoiceId, "price_held1", "cus_held1"])).toMatchObject({
      status: "denied",
      reason: "legacy_hold",
    })

    expect(await rpc<Json>("payment_receive_stripe_event_v1", [freshInvoiceId, "invoice.paid", "in_fresh_1", false])).toMatchObject({
      status: "success",
    })
    const listed = await rpc<Json>("commercial_payment_invoice_candidates_v1", [20])
    expect(listed.events?.map(event => event.eventId)).toEqual([freshInvoiceId])
    expect(await rpc<Json>("commercial_payment_invoice_claim_v1", [freshInvoiceId, "price_fresh1", "cus_fresh1"])).toMatchObject({
      status: "denied",
      reason: "preparation",
    })
  })

  it("holds historical queued payment confirmations and allows a fresh communication", async () => {
    await db.exec(`
      insert into admin_private.dev_payment_confirmation_legacy_hold(communication_id, reason)
      values ('${historicalConfirmationId}', 'Held queued confirmation at idle-scheduler install rehearsal.');
    `)
    expect((await rows<{ value: string | null }>(
      "select admin_private.dev_payment_confirmation_block_reason_v1($1) as value",
      [historicalConfirmationId],
    ))[0].value).toBe("legacy_hold")
    expect((await rows<{ value: string | null }>(
      "select admin_private.dev_payment_confirmation_block_reason_v1($1) as value",
      [freshConfirmationId],
    ))[0].value).toBe("before_activation")
  })

  it("reschedules the payment cron from cadence_seconds without touching mail jobs", async () => {
    await db.exec(`
      insert into admin_private.dev_payment_event_schedule_config(id, cadence_seconds, note)
      values (1, 1800, 'DEV default idle cadence is 1800 seconds.');
    `)
    const scheduled = await rpc<Json>("dev_payment_event_reschedule_v1", [])
    expect(scheduled).toMatchObject({
      status: "success",
      cadenceSeconds: 1800,
      cron: "*/30 * * * *",
      jobName: "dev-payment-event-recovery",
    })
    expect(JSON.stringify(scheduled)).not.toMatch(/b{32}|p{32}/)

    await db.exec(`update admin_private.dev_payment_event_schedule_config set cadence_seconds = 300 where id = 1`)
    expect(await rpc<Json>("dev_payment_event_reschedule_v1", [])).toMatchObject({
      status: "success",
      cadenceSeconds: 300,
      cron: "*/5 * * * *",
    })
    expect(await rows<{ jobname: string; schedule: string; command: string }>(
      "select jobname, schedule, command from cron.job order by jobname",
    )).toEqual([
      {
        jobname: "dev-mail-dispatch-recovery",
        schedule: "*/5 * * * *",
        command: "SELECT public.dev_mail_dispatch_recovery_v1()",
      },
      {
        jobname: "dev-mail-pack-retry-recovery",
        schedule: "*/5 * * * *",
        command: "SELECT public.dev_mail_pack_retry_recovery_v1()",
      },
      {
        jobname: "dev-payment-event-recovery",
        schedule: "*/5 * * * *",
        command: "SELECT public.dev_payment_event_recovery_v1()",
      },
    ])
    expect(await count("select count(*)::int as n from cron.job where command like '%Bearer%'")).toBe(0)
  })

  it("requires a supported cadence, an active cron job, and a fresh heartbeat after activation", async () => {
    expect(await rpc<Json>("dev_payment_event_readiness_v1", [])).toMatchObject({
      status: "success",
      activation: true,
      supportedCadence: true,
      cronActive: true,
      schedule: true,
      heartbeat: "missing",
      workerHealthy: false,
      automatic: false,
      cadenceSeconds: 300,
      cron: "*/5 * * * *",
    })
    await db.exec(`
      insert into admin_private.job_worker_heartbeats(
        worker_name, environment, last_success_at, expected_interval_seconds, late_after_seconds
      ) values ('dev-payment-events', 'preview', now(), 300, 600);
    `)
    expect(await rpc<Json>("dev_payment_event_readiness_v1", [])).toMatchObject({
      heartbeat: "fresh",
      workerHealthy: true,
      cronActive: true,
      automatic: true,
    })
    await db.exec(`update cron.job set active = false where jobname = 'dev-payment-event-recovery'`)
    expect(await rpc<Json>("dev_payment_event_readiness_v1", [])).toMatchObject({
      cronActive: false,
      schedule: false,
      automatic: false,
    })
    await db.exec(`update cron.job set active = true where jobname = 'dev-payment-event-recovery'`)
  })

  it("pauses idle HTTP without blocking a later webhook-style claim of a new event", async () => {
    await db.exec(`
      insert into admin_private.dev_payment_event_emergency_pause(id, note)
      values (1, 'Emergency pause of idle payment wake.');
    `)
    const before = await count("select count(*)::int as n from net._http_request")
    expect(await rpc<Json>("dev_payment_event_recovery_v1", [])).toMatchObject({
      status: "success",
      wake: "paused",
    })
    expect(await count("select count(*)::int as n from net._http_request")).toBe(before)
    await db.exec("delete from admin_private.dev_payment_event_emergency_pause where id = 1")
  })

  it("prepares Production recovery at 300 seconds and refuses the Production schedule", async () => {
    await db.exec(productionRecoverySql)
    await db.exec(`
      insert into admin_private.production_payment_event_schedule_config(id, cadence_seconds, note)
      values (1, 300, 'Production default idle cadence is 300 seconds.');
    `)
    expect(await rpc<Json>("production_payment_event_reschedule_v1", [])).toMatchObject({
      status: "denied",
      reason: "unapproved",
    })
    expect(await count("select count(*)::int as n from cron.job where jobname = 'payment-event-recovery'")).toBe(0)
    await db.exec(`
      insert into admin_private.production_payment_schedule_approval(id, approved_by, note)
      values (1, 'pglite-rehearsal', 'Local rehearsal of the approval latch. Not Production.');
    `)
    expect(await rpc<Json>("production_payment_event_reschedule_v1", [])).toMatchObject({
      status: "success",
      cadenceSeconds: 300,
      cron: "*/5 * * * *",
      jobName: "payment-event-recovery",
    })
    expect(await rpc<Json>("production_payment_event_recovery_v1", [])).toMatchObject({
      status: "success",
      wake: "not_installed",
    })
    await expect(db.exec(productionScheduleSql)).rejects.toThrow(/not activated in this change/)
    expect(await count("select count(*)::int as n from cron.job where jobname = 'dev-mail-dispatch-recovery'")).toBe(1)
  })
})

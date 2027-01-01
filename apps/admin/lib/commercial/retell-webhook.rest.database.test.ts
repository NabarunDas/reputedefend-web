/**
 * Named PostgREST calls against a disposable PostgreSQL cluster.
 * This does not connect to hosted DEV or Production, place a call, or send mail.
 */
import { execFile as execFileCb, spawn, type ChildProcess } from "node:child_process"
import { createHmac } from "node:crypto"
import { createServer as createNetServer } from "node:net"
import { createServer, request as httpRequest } from "node:http"
import { existsSync, readdirSync } from "node:fs"
import { mkdtemp, mkdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { NextRequest } from "next/server"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import { signRetellSignature } from "../../../telloya/lib/voice/signature"
import { migrationChain } from "../recovery/manifest"
import { platformPrelude } from "../recovery/harness"
import { unavailableStorageError } from "../auth/backend"
import { renderTelloyaControlledTestNotice, telloyaTestNoticeFingerprint } from "../../../../lib/email/telloya-test-notice"
import { inboundWebhookCallBody } from "./inbound-admission"
import { handleRetellWebhook, type VoiceRpc } from "./retell-webhook"
import { VoiceIntegrationHealth } from "../../app/operations/telloya/voice-health"
import type { VoiceHealth, VoiceHealthCall } from "./voice-health"

const execFile = promisify(execFileCb)
const pgRoot = "/usr/lib/postgresql"
const pgBin = existsSync(pgRoot)
  ? readdirSync(pgRoot).sort().reverse().map(version => join(pgRoot, version, "bin")).find(dir => existsSync(join(dir, "initdb")))
  : undefined
const postgrestBin = ["/usr/local/bin/postgrest", "/usr/bin/postgrest", "/tmp/postgrest-bin/postgrest"].find(path => existsSync(path))
const jwtSecret = "telloya-rpc-contract-test-secret-32"

const CUSTOMER = "11111111-1111-4111-8111-111111111111"
const BUSINESS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
const LOCATION = "22222222-2222-4222-8222-222222222222"
const PLAN = "33333333-3333-4333-8333-333333333331"
const AGREEMENT = "66666666-6666-4666-8666-666666666661"
const CONDITIONS = "77777777-7777-4777-8777-777777777771"
const SUB_A = "44444444-4444-4444-8444-444444444441"
const ENTITLEMENT = "55555555-5555-4555-8555-555555555551"
const NUMBER = "+441632960010"
const CALLER = "+447700900111"
const AGENT = "agent_ops_a"
const KEY = "synthetic_retell_dev_key_lane"
const TRANSCRIPT = "TRANSCRIPT_SENTINEL_not_a_real_call"

let root = ""
let dataDir = ""
let socketDir = ""
let pgPort = 0
let postgrestPort = 0
let proxyPort = 0
let postgrest: ChildProcess | null = null
let proxy: ReturnType<typeof createServer> | null = null
const logs: string[] = []

function token(role: string) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ role, exp: 2_000_000_000 })}`
  return `${body}.${createHmac("sha256", jwtSecret).update(body).digest("base64url")}`
}

function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = createNetServer()
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      const port = typeof address === "object" && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

function psqlArgs(extra: string[]) {
  return ["-h", socketDir, "-p", String(pgPort), "-U", "postgres", "-d", "voice_rpc", "-v", "ON_ERROR_STOP=1", ...extra]
}

async function psql(sql: string) {
  const result = await execFile(join(pgBin!, "psql"), psqlArgs(["-q", "-t", "-A", "-c", sql]), { maxBuffer: 8 * 1024 * 1024 })
  return result.stdout.trim()
}

function client(role = "service_role"): SupabaseClient {
  return createClient(`http://127.0.0.1:${proxyPort}`, token(role), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

function restBackend(): VoiceRpc {
  const database = client()
  return {
    async rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
      const { data, error } = await database.rpc(name, args)
      if (error) throw unavailableStorageError(error.code)
      return data as T
    },
  }
}

function signed(body: string) {
  return new NextRequest("https://admin.profilerelaunch.com/api/webhooks/retell", {
    method: "POST",
    headers: { "x-retell-signature": signRetellSignature(body, KEY, String(Date.now())) },
    body,
  })
}

function lifecycle(event: string, callId: string, admissionRef: string) {
  return JSON.stringify({
    event,
    call: {
      call_id: callId,
      agent_id: AGENT,
      agent_version: 0,
      call_type: "phone_call",
      direction: "inbound",
      to_number: NUMBER,
      from_number: CALLER,
      call_status: "ended",
      start_timestamp: Date.now() - 60_000,
      end_timestamp: Date.now() - 1_000,
      disconnection_reason: "user_hangup",
      transcript: TRANSCRIPT,
      recording_url: "https://recordings.example.invalid/secret",
      metadata: { admission_id: admissionRef },
    },
  })
}

describe.skipIf(!pgBin || !postgrestBin)("Telloya operational RPCs over PostgREST", () => {
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "telloya-rpc-"))
    dataDir = join(root, "data")
    socketDir = join(root, "socket")
    await mkdir(socketDir)
    pgPort = await freePort()
    postgrestPort = await freePort()
    proxyPort = await freePort()
    await execFile(join(pgBin!, "initdb"), ["-D", dataDir, "--username=postgres", "--auth=trust", "--no-sync", "--locale=C"])
    await execFile(join(pgBin!, "pg_ctl"), [
      "-D", dataDir, "-l", join(root, "server.log"), "-w", "start",
      "-o", `-p ${pgPort} -k ${socketDir} -c listen_addresses=`,
    ])
    await execFile(join(pgBin!, "createdb"), ["-h", socketDir, "-p", String(pgPort), "-U", "postgres", "voice_rpc"])
    await psql(platformPrelude)
    const files = migrationChain.map(entry => new URL(`../../../../supabase/migrations/${entry.filename}`, import.meta.url).pathname)
    await execFile(join(pgBin!, "psql"), psqlArgs(["-q", ...files.flatMap(file => ["-f", file])]), { maxBuffer: 64 * 1024 * 1024 })
    await psql(`
      insert into public.customers(id, full_name, email) values ('${CUSTOMER}', 'Ada Usage', 'ada.ops@example.com');
      insert into public.businesses(id, display_name) values ('${BUSINESS}', 'Harbour Bakery');
      insert into public.locations(id, business_id, country, location_name) values ('${LOCATION}', '${BUSINESS}', 'GB', 'High Street');
      insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
        ('${CUSTOMER}', '${BUSINESS}', 'verified', now(), '${CUSTOMER}', 'Local operational fixture membership.');
      insert into public.product_catalogue(code, name, kind, status) values ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT');
      insert into public.plan_versions(
        id, product_code, version_number, status, effective_from, billing_cadence, currency,
        amount_minor, tax_behaviour, terms_ref
      ) values (
        '${PLAN}', 'TELLOYA', 1, 'DRAFT', '2026-10-01 00:00:00+00', 'MONTH', 'GBP',
        4900, 'NOT_APPLICABLE', 'TELLOYA-OPS'
      );
      insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
        values ('${PLAN}', 'TELLOYA', 1, 'LOCATION');
      update public.plan_versions set status = 'APPROVED', approved_by = '${CUSTOMER}', approved_at = now() where id = '${PLAN}';
      insert into public.commercial_subscriptions(
        id, public_ref, customer_id, business_id, plan_family, plan_version_id, grant_kind, state,
        amount_minor, currency, tax_behaviour, cadence_snapshot, terms_ref
      ) values (
        '${SUB_A}', 'VC-26-NPRPCX', '${CUSTOMER}', '${BUSINESS}', 'VOICE', '${PLAN}', 'BILLABLE', 'DRAFT',
        4900, 'GBP', 'NOT_APPLICABLE', 'MONTH', 'TELLOYA-OPS'
      );
      insert into public.commercial_subscription_items(subscription_id, component_code, quantity, quantity_limit_snapshot)
        values ('${SUB_A}', 'TELLOYA', 1, 1);
      update public.commercial_subscriptions
        set state = 'ACCEPTED', current_period_start = '2026-11-01T00:00:00Z', current_period_end = '2028-01-01T00:00:00Z'
        where id = '${SUB_A}';
      insert into public.commercial_agreement_versions(
        id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
        required_confirmations, status, approved_by, approved_at
      ) values (
        '${AGREEMENT}', 'TELLOYA', 'TELLOYA-OPS', 'Telloya service agreement',
        'This agreement covers the named Telloya service for the selected locations only.',
        'Cancel in writing before the next billing date.',
        admin_private.commercial_agreement_hash_v1(
          'TELLOYA', 'TELLOYA-OPS', 'Telloya service agreement',
          'This agreement covers the named Telloya service for the selected locations only.',
          'Cancel in writing before the next billing date.',
          '[{"key":"business_authority","label":"I can accept this offer for the business."}]'::jsonb
        ),
        '[{"key":"business_authority","label":"I can accept this offer for the business."}]'::jsonb,
        'APPROVED', '${CUSTOMER}', now()
      );
      insert into public.commercial_plan_conditions(
        id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
        base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
        status, approved_by, approved_at
      ) values (
        '${CONDITIONS}', '${PLAN}', 'BASIC', 'Basic', 120, false, 4900, null, 25,
        admin_private.commercial_plan_conditions_hash_v1('BASIC', 120, false, 4900, null, 25),
        'APPROVED', '${CUSTOMER}', now()
      );
      insert into public.commercial_offer_acceptances(
        request_id, subscription_id, customer_id, business_id, product_code, plan_version_id,
        agreement_version_id, agreement_version_ref, agreement_content_hash, agreement_title,
        agreement_body, cancellation_text, terms_snapshot, amount_minor, currency, tax_behaviour,
        cadence, subscription_record_version, recurring_consent_at,
        plan_tier, included_minutes, minutes_rollover, base_amount_minor,
        guard_included, guard_quantity, overage_permitted, overage_rate_minor, overage_opt_in,
        overage_cap_minor, overage_consent_at, conditions_id, conditions_record_version,
        confirmations, email_snapshot, actor_customer_id, auth_user_id
      )
      select
        '88888888-8888-4888-8888-888888888881'::uuid, sub.id, sub.customer_id, sub.business_id, 'TELLOYA', sub.plan_version_id,
        '${AGREEMENT}', agreement.version_ref, agreement.content_hash, agreement.title,
        agreement.body_text, agreement.cancellation_text, '{}'::jsonb, sub.amount_minor, sub.currency, sub.tax_behaviour,
        sub.cadence_snapshot, sub.record_version, now(),
        'Basic', 120, false, 4900,
        false, 0, true, 25, false,
        null, null, '${CONDITIONS}', conditions.record_version,
        '{"business_authority":true}'::jsonb, 'ada.ops@example.com', sub.customer_id, '${CUSTOMER}'
      from public.commercial_subscriptions sub
      join public.commercial_agreement_versions agreement on agreement.id = '${AGREEMENT}'
      join public.commercial_plan_conditions conditions on conditions.id = '${CONDITIONS}'
      where sub.id = '${SUB_A}';
      insert into admin_private.commercial_provider_number_owners (
        provider, e164, environment, customer_id, business_id, location_id, subscription_id, agent_ref
      ) values ('telloya_voice', '${NUMBER}', 'dev', '${CUSTOMER}', '${BUSINESS}', '${LOCATION}', '${SUB_A}', '${AGENT}');
      insert into admin_private.commercial_telephone_provider_configurations(
        environment, e164, agent_ref, agent_version, no_default_inbound_agent, backup_routing_disabled,
        inbound_webhook_configured, outbound_agent_absent, telephony, trunk_name, diversion_is_trunk_did,
        webhook_url, provider_read, source, status, approved_by, request_id
      ) values (
        'dev', '${NUMBER}', '${AGENT}', 0, true, true, true, true, 'custom', 'profilerelaunch-retell-test', true,
        'https://dev-hooks.profilerelaunch.com/api/webhooks/retell', '{}'::jsonb, 'provider_api_read', 'current', '${CUSTOMER}', gen_random_uuid()
      );
      insert into admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, configuration_version,
        allocated_e164, agent_ref, agent_version, approved_caller_e164, intent, environment,
        status, expires_at, created_at, request_id
      ) values (
        '${SUB_A}', '${CUSTOMER}', '${BUSINESS}', '${LOCATION}', 1, '${NUMBER}', '${AGENT}', 0, '${CALLER}',
        'DIRECT_REACHABILITY', 'dev', 'open', now() + interval '30 minutes', now() - interval '5 minutes', gen_random_uuid()
      );
    `)

    postgrest = spawn(postgrestBin!, [], {
      env: {
        ...process.env,
        PGRST_DB_URI: `postgresql://postgres@/voice_rpc?host=${socketDir}&port=${pgPort}`,
        PGRST_DB_SCHEMAS: "public",
        PGRST_DB_ANON_ROLE: "anon",
        PGRST_JWT_SECRET: jwtSecret,
        PGRST_SERVER_PORT: String(postgrestPort),
        PGRST_SERVER_HOST: "127.0.0.1",
      },
      stdio: "ignore",
    })
    proxy = createServer((req, res) => {
      const path = (req.url ?? "/").replace(/^\/rest\/v1/, "") || "/"
      const headers = { ...req.headers }
      delete headers.host
      const upstream = httpRequest({
        hostname: "127.0.0.1",
        port: postgrestPort,
        path,
        method: req.method,
        headers,
      }, (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers)
        up.pipe(res)
      })
      upstream.on("error", () => {
        res.writeHead(502)
        res.end()
      })
      req.pipe(upstream)
    })
    await new Promise<void>((resolve, reject) => {
      proxy!.once("error", reject)
      proxy!.listen(proxyPort, "127.0.0.1", () => resolve())
    })
    const deadline = Date.now() + 10000
    let ready = false
    while (Date.now() < deadline) {
      const { error } = await client().rpc("telloya_operational_diagnostic_v1", {
        p_environment: "dev",
        p_event_type: "unparsed",
        p_call_ref: "invalid",
        p_hash: "b".repeat(64),
        p_reason: "invalid_json",
      })
      if (!error) {
        ready = true
        break
      }
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    if (!ready) throw new Error("PostgREST did not become ready")
  }, 240000)

  afterAll(async () => {
    await new Promise<void>(resolve => {
      if (!proxy) return resolve()
      proxy.close(() => resolve())
    })
    postgrest?.kill()
    if (dataDir) {
      await execFile(join(pgBin!, "pg_ctl"), ["-D", dataDir, "-m", "immediate", "-w", "stop"]).catch(() => undefined)
      await import("node:fs/promises").then(fs => fs.rm(root, { recursive: true, force: true }))
    }
  })

  beforeAll(() => {
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    vi.spyOn(console, "info").mockImplementation(line => { logs.push(String(line)) })
  })

  it("rejects a named body for the old unnamed signature and accepts p_event", async () => {
    expect(await psql(`
      select pg_get_function_identity_arguments(p.oid)
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'telloya_operational_ingest_event_v1'
    `)).toBe("p_event jsonb")
    const missed = await client().rpc("telloya_operational_ingest_event_v1", {
      payload: { environment: "dev", event: "call_ended", callId: "call_rest_miss" },
    })
    expect(missed.error?.code).toBe("PGRST202")
    const named = await client().rpc("telloya_operational_ingest_event_v1", {
      p_event: {
        environment: "dev",
        event: "call_ended",
        callId: "call_rest_unbound",
        bodySha256: "c".repeat(64),
        toNumber: NUMBER,
        fromNumber: CALLER,
        agentId: AGENT,
        callScope: "customer_phone",
        durationSeconds: 10,
        createdAt: new Date().toISOString(),
        summary: "Awaiting analysis.",
        incomplete: true,
        callStatus: "incomplete",
        finalised: false,
        analysisPending: true,
        capturedAnswers: {},
      },
    })
    expect(named.error).toBeNull()
    expect(named.data).toMatchObject({ outcome: "unknown_binding" })
    expect(JSON.stringify(named.data)).not.toContain(TRANSCRIPT)
  })

  it("keeps the ingest function service-role only", async () => {
    const anon = await client("anon").rpc("telloya_operational_ingest_event_v1", {
      p_event: { environment: "dev", event: "call_ended", callId: "call_rest_anon" },
    })
    expect(anon.data).toBeNull()
    expect(anon.error).not.toBeNull()
    expect(await psql("select count(*) from public.telloya_voice_leads where provider_call_ref = 'call_rest_anon'")).toBe("0")
  })

  it("binds one signed DEV test through the webhook and ignores a wrong token, a duplicate, and a later event", async () => {
    logs.length = 0
    const reserved = await client().rpc("commercial_telephone_reserve_inbound_v1", {
      p_payload: {
        environment: "dev",
        toNumber: NUMBER,
        approvedCallerE164: CALLER,
        eventTimestamp: Date.now() - 30_000,
        providerCallRef: "call_not_supplied",
      },
    })
    expect(reserved.error).toBeNull()
    const admission = reserved.data as { status?: string; admissionRef?: string; billable?: boolean; controlledTest?: boolean }
    expect(admission).toMatchObject({ status: "admitted", billable: false, controlledTest: true })
    const admissionRef = String(admission.admissionRef)
    expect(admissionRef).toMatch(/^adm_[0-9a-f]{32}$/)
    expect(await psql(`select provider_call_id from admin_private.commercial_telephone_admissions where admission_ref = '${admissionRef}'`)).toBe("")

    const analyzed = lifecycle("call_analyzed", "call_rest_bound", admissionRef)
    const first = await handleRetellWebhook(signed(analyzed), {
      TELLOYA_VOICE_WEBHOOK_ENABLED: "true",
      TELLOYA_RETELL_DEV_API_KEY: KEY,
    }, restBackend())
    expect(first.status).toBe(204)
    expect(await psql(`select provider_call_id from admin_private.commercial_telephone_admissions where admission_ref = '${admissionRef}'`)).toBe("call_rest_bound")

    const ended = lifecycle("call_ended", "call_rest_bound", admissionRef)
    const second = await handleRetellWebhook(signed(ended), {
      TELLOYA_VOICE_WEBHOOK_ENABLED: "true",
      TELLOYA_RETELL_DEV_API_KEY: KEY,
    }, restBackend())
    expect(second.status).toBe(204)
    const replay = await handleRetellWebhook(signed(analyzed), {
      TELLOYA_VOICE_WEBHOOK_ENABLED: "true",
      TELLOYA_RETELL_DEV_API_KEY: KEY,
    }, restBackend())
    expect(replay.status).toBe(204)

    const wrong = lifecycle("call_ended", "call_rest_wrong", `adm_${"d".repeat(32)}`)
    const rejected = await handleRetellWebhook(signed(wrong), {
      TELLOYA_VOICE_WEBHOOK_ENABLED: "true",
      TELLOYA_RETELL_DEV_API_KEY: KEY,
    }, restBackend())
    expect(rejected.status).toBe(204)
    expect(await psql(`select provider_call_id from admin_private.commercial_telephone_admissions where admission_ref = '${admissionRef}'`)).toBe("call_rest_bound")
    expect(await psql("select count(*) from admin_private.commercial_telephone_admissions where provider_call_id = 'call_rest_wrong'")).toBe("0")
    const blocked = await client().rpc("commercial_operational_reserve_inbound_v1", {
      p_payload: {
        environment: "dev",
        toNumber: NUMBER,
        approvedCallerE164: CALLER,
        eventTimestamp: Date.now(),
        providerCallRef: "call_ops_router_fallback",
        callScope: "customer_phone",
      },
    })
    expect(blocked.error).toBeNull()
    expect(blocked.data).toMatchObject({ status: "denied", billable: false })
    expect(await psql("select count(*) from admin_private.commercial_usage_reservations")).toBe("0")
    expect(await psql("select count(*) from admin_private.commercial_usage_admissions")).toBe("0")
    expect(await psql("select count(*) from public.telloya_voice_leads where call_scope = 'customer_phone'")).toBe("0")
    expect(await psql("select count(*) from public.telloya_voice_leads where provider_call_ref = 'call_rest_bound' and call_scope = 'controlled_telephone_test'")).toBe("1")
    const text = logs.join("\n")
    expect(text).toContain("\"stage\":\"arrival\"")
    expect(text).toContain("\"outcome\":\"accepted\"")
    expect(text).not.toContain(TRANSCRIPT)
    expect(text).not.toContain(CALLER)
    expect(text).not.toContain(admissionRef)
    expect(text).not.toContain("recordings.example")
    expect(text).not.toContain(KEY)
  })

  it("calls the test notice, scoped summary, and voice health functions by name", async () => {
    const health = await client().rpc("admin_telloya_voice_health_v1", {
      p_token: "a".repeat(64),
      p_limit: 5,
    })
    expect(health.error).toBeNull()
    expect(health.data).toMatchObject({ status: "unauthorized" })
    const healthMiss = await client().rpc("admin_telloya_voice_health_v1", { token: "a".repeat(64) })
    expect(healthMiss.error?.code).toBe("PGRST202")

    const preview = await client().rpc("admin_commercial_preview_test_notice_v1", {
      p_token: "a".repeat(64),
      p_subscription: SUB_A,
      p_payload: { locationId: LOCATION },
    })
    expect(preview.error).toBeNull()
    expect(preview.data).toMatchObject({ status: "unauthorized" })
    const previewMiss = await client().rpc("admin_commercial_preview_test_notice_v1", {
      token: "a".repeat(64),
      subscription: SUB_A,
    })
    expect(previewMiss.error?.code).toBe("PGRST202")

    const summary = await client().rpc("customer_portal_telloya_test_summary_v1", {
      p_token_hash: "b".repeat(64),
      p_reference: "VC-26-NPRPCX",
      p_location: LOCATION,
      p_record: false,
    })
    expect(summary.error).toBeNull()
    expect(summary.data).toBeNull()
    const summaryMiss = await client().rpc("customer_portal_telloya_test_summary_v1", {
      token: "b".repeat(64),
    })
    expect(summaryMiss.error?.code).toBe("PGRST202")

    const anon = await client("anon").rpc("admin_telloya_voice_health_v1", {
      p_token: "a".repeat(64),
      p_limit: 5,
    })
    expect(anon.data).toBeNull()
    expect(anon.error).not.toBeNull()
    expect(JSON.stringify(health.data)).not.toContain(CALLER)
    expect(JSON.stringify(health.data)).not.toContain("transcript")
  })

  it("queues the branded summary that was previewed, then claims the exact callback", async () => {
    const admin = "c01c0000-0000-4000-8000-00000000ac79"
    const adminToken = "d".repeat(64)
    const origin = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"
    const summaryText = "Leak & \"pipe\"\nLine two at the yard."
    await psql(`
      insert into auth.users(id, email, email_confirmed_at) values ('${admin}', 'admin@profilerelaunch.com', now());
      update public.admin_identity set auth_user_id = '${admin}', enabled = true where singleton;
      insert into public.admin_sessions(token_hash, auth_user_id, created_at, last_seen_at) values ('${adminToken}', '${admin}', now(), now());
      update admin_private.communication_templates
        set status = 'APPROVED', approval_source = 'ADMIN', approved_by = '${admin}', approved_at = now(), record_version = record_version + 1
        where template_key = 'TELLOYA_TEST_SUMMARY' and version = 2;
      update admin_private.commercial_telephone_test_sessions
        set status = 'recorded', recorded_outcome = 'passed', recorded_at = now()
        where subscription_id = '${SUB_A}' and intent = 'DIRECT_REACHABILITY';
    `)
    const sessionId = await psql(`select id from admin_private.commercial_telephone_test_sessions where subscription_id = '${SUB_A}' and intent = 'DIRECT_REACHABILITY'`)
    const leadId = await psql(`
      insert into public.telloya_voice_leads(
        environment, business_id, location_id, provider_call_ref, summary, incomplete, call_status,
        finalised, finalised_by, duration_seconds, disconnection_reason, provider_error, created_at, call_scope
      ) values (
        'dev', '${BUSINESS}', '${LOCATION}', 'call_rest_branded', '${summaryText.replaceAll("'", "''")}', false, 'completed',
        true, 'analysis', 94, 'user_hangup', false, now(), 'controlled_telephone_test'
      ) returning id
    `)
    const existingSummary = await psql(`select id from admin_private.commercial_telephone_test_summaries where session_id = '${sessionId}'`)
    const summaryId = existingSummary || await psql(`
      insert into admin_private.commercial_telephone_test_summaries(
        session_id, lead_id, customer_id, business_id, location_id, summary, label
      ) values ('${sessionId}', '${leadId}', '${CUSTOMER}', '${BUSINESS}', '${LOCATION}', '${summaryText.replaceAll("'", "''")}', 'controlled_test')
      returning id
    `)
    if (existingSummary) {
      await psql(`update admin_private.commercial_telephone_test_summaries set lead_id = '${leadId}', summary = '${summaryText.replaceAll("'", "''")}' where id = '${summaryId}'`)
    }
    await psql(`insert into admin_private.commercial_telephone_test_summary_reads(summary_id, customer_id) values ('${summaryId}', '${CUSTOMER}') on conflict do nothing`)
    await psql(`insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values ('${CUSTOMER}', 'email', 'ada.ops@example.com', '${CUSTOMER}', 'Verified with the customer before this notice.') on conflict do nothing`)
    const preview = await client().rpc("admin_commercial_preview_test_notice_v1", {
      p_token: adminToken,
      p_subscription: SUB_A,
      p_payload: { locationId: LOCATION, summaryId, customerOrigin: origin },
    })
    expect(preview.error).toBeNull()
    const fields = preview.data as Record<string, unknown>
    expect(fields).toMatchObject({
      status: "ready",
      summaryId,
      templateStatus: "APPROVED",
      templateVersion: 2,
      successfulDirect: true,
      recipientAllowlisted: true,
      dispatchReady: true,
      customerRead: true,
    })
    expect(fields.recipient).toBe("ada.ops@example.com")
    const rendered = renderTelloyaControlledTestNotice({
      customerName: String(fields.customerName),
      receptionistName: String(fields.receptionistName),
      summary: String(fields.summary),
      link: String(fields.link),
    })
    expect(rendered?.text).toContain(summaryText)
    expect(rendered?.text).toContain(`${origin}/portal/onboarding/setup/VC-26-NPRPCX/connection`)
    expect(rendered?.html).not.toContain("<script")
    expect(rendered?.html).toContain("&amp;")
    expect(rendered?.html).toContain("&quot;")
    const contentFingerprint = telloyaTestNoticeFingerprint({
      templateVersion: 2,
      summaryId,
      locationId: LOCATION,
      subscriptionId: SUB_A,
      recipient: String(fields.recipient),
      html: rendered!.html,
      text: rendered!.text,
    })
    const stale = await client().rpc("admin_commercial_prepare_test_notice_v1", {
      p_token: adminToken,
      p_request: "99999999-9999-4999-8999-999999999991",
      p_subscription: SUB_A,
      p_payload: {
        authorizeTestDelivery: true,
        summaryId,
        locationId: LOCATION,
        customerOrigin: origin,
        templateVersion: 2,
        contentFingerprint: "a".repeat(64),
        renderedHtml: rendered!.html,
        renderedText: rendered!.text,
        recipient: "evil@example.com",
      },
    })
    expect(stale.error).toBeNull()
    expect(stale.data).toMatchObject({ status: "denied", reason: "preview_stale", queued: false })
    const inactive = await client().rpc("admin_commercial_prepare_test_notice_v1", {
      p_token: adminToken,
      p_request: "99999999-9999-4999-8999-999999999992",
      p_subscription: SUB_A,
      p_payload: {
        authorizeTestDelivery: true,
        summaryId,
        locationId: LOCATION,
        customerOrigin: origin,
        templateVersion: 1,
        contentFingerprint,
        renderedHtml: rendered!.html,
        renderedText: rendered!.text,
      },
    })
    expect(inactive.data).toMatchObject({ status: "denied", reason: "preview_stale", queued: false })
    const queued = await client().rpc("admin_commercial_prepare_test_notice_v1", {
      p_token: adminToken,
      p_request: "99999999-9999-4999-8999-999999999993",
      p_subscription: SUB_A,
      p_payload: {
        authorizeTestDelivery: true,
        summaryId,
        locationId: LOCATION,
        customerOrigin: origin,
        templateVersion: 2,
        contentFingerprint,
        renderedHtml: rendered!.html,
        renderedText: rendered!.text,
        recipient: "evil@example.com",
      },
    })
    expect(queued.error).toBeNull()
    expect(queued.data).toMatchObject({ status: "queued", queued: true, delivered: false, templateVersion: 2 })
    const communicationId = String((queued.data as { communicationId?: string }).communicationId)
    expect(await psql(`select recipient from public.communications where id = '${communicationId}'`)).toBe("ada.ops@example.com")
    expect(await psql(`select body_text from public.communications where id = '${communicationId}'`)).toContain(summaryText)
    expect(await psql(`select body_html from public.communications where id = '${communicationId}'`)).toContain(`${origin}/portal/onboarding/setup/VC-26-NPRPCX/connection`)
    const duplicate = await client().rpc("admin_commercial_prepare_test_notice_v1", {
      p_token: adminToken,
      p_request: "99999999-9999-4999-8999-999999999994",
      p_subscription: SUB_A,
      p_payload: {
        authorizeTestDelivery: true,
        summaryId,
        locationId: LOCATION,
        customerOrigin: origin,
        templateVersion: 2,
        contentFingerprint,
        renderedHtml: rendered!.html,
        renderedText: rendered!.text,
      },
    })
    expect(duplicate.data).toMatchObject({ status: "replay", communicationId })
    const claimed = await client().rpc("dev_mail_dispatch_claim_v1", {
      p_communication: communicationId,
      p_customer_origin: origin,
    })
    expect(claimed.error).toBeNull()
    expect(claimed.data).toMatchObject({ status: "success" })
    const accepted = await client().rpc("communication_mark_provider_accepted_v1", {
      p_communication: communicationId,
      p_provider: "resend",
      p_provider_message_id: "msg_rest_branded_summary",
      p_idempotency_key: `send-email:${communicationId}:v1`,
    })
    expect(accepted.data).toMatchObject({ status: "success", deliveryStatus: "PROVIDER_ACCEPTED" })
    const delivered = await client().rpc("communication_apply_provider_event_v1", {
      p_provider: "resend",
      p_provider_event_id: "evt_rest_branded_delivered",
      p_event_type: "email.delivered",
      p_provider_message_id: "msg_rest_branded_summary",
      p_occurred_at: "2026-12-10T12:00:00.000Z",
    })
    expect(delivered.data).toMatchObject({ status: "success", applied: true, duplicate: false })
    const mismatch = await client().rpc("communication_apply_provider_event_v1", {
      p_provider: "resend",
      p_provider_event_id: "evt_rest_branded_other",
      p_event_type: "email.delivered",
      p_provider_message_id: "msg_not_this_notice",
      p_occurred_at: "2026-12-10T12:05:00.000Z",
    })
    expect(JSON.stringify(mismatch.data)).not.toContain(communicationId)
    expect(await psql(`select delivery_status from public.communications where id = '${communicationId}'`)).toBe("DELIVERED")
    const boundSession = await psql(`
      insert into admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, configuration_version,
        allocated_e164, agent_ref, agent_version, approved_caller_e164, intent, environment,
        status, expires_at, request_id
      ) values (
        '${SUB_A}', '${CUSTOMER}', '${BUSINESS}', '${LOCATION}', 1, '${NUMBER}', '${AGENT}', 0, '${CALLER}',
        'DIRECT_REACHABILITY', 'dev', 'revoked', now() + interval '30 minutes', '88888888-8888-4888-8888-888888888881'
      ) returning id
    `)
    const unboundSession = await psql(`
      insert into admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, configuration_version,
        allocated_e164, agent_ref, agent_version, approved_caller_e164, intent, environment,
        status, expires_at, request_id
      ) values (
        '${SUB_A}', '${CUSTOMER}', '${BUSINESS}', '${LOCATION}', 1, '${NUMBER}', '${AGENT}', 0, '${CALLER}',
        'DIRECT_REACHABILITY', 'dev', 'revoked', now() + interval '30 minutes', '88888888-8888-4888-8888-888888888882'
      ) returning id
    `)
    const boundToken = `adm_${"ab".repeat(16)}`
    const unboundToken = `adm_${"cd".repeat(16)}`
    const boundAdmission = await psql(`
      insert into admin_private.commercial_telephone_admissions(
        admission_ref, session_id, environment, provider_call_id, inbound_event_ms, inbound_fingerprint,
        from_number, to_number, agent_ref, agent_version, bound_at
      ) values (
        '${boundToken}', '${boundSession}', 'dev', 'call_health_ended', 1780011111111, '${"12".repeat(16)}',
        '${CALLER}', '${NUMBER}', '${AGENT}', 0, now()
      ) returning id
    `)
    const unboundAdmission = await psql(`
      insert into admin_private.commercial_telephone_admissions(
        admission_ref, session_id, environment, provider_call_id, inbound_event_ms, inbound_fingerprint,
        from_number, to_number, agent_ref, agent_version
      ) values (
        '${unboundToken}', '${unboundSession}', 'dev', null, 1780011111112, '${"34".repeat(16)}',
        '${CALLER}', '${NUMBER}', '${AGENT}', 0
      ) returning id
    `)
    await psql(`
      insert into public.telloya_voice_event_receipts(environment, provider_call_ref, event_type, body_sha256, processing_status)
      values ('dev', 'call_health_ended', 'call_ended', '${"ab".repeat(32)}', 'accepted');
      insert into admin_private.telloya_operational_event_diagnostics(environment, event_type, provider_call_ref, body_sha256, reason)
      values ('dev', 'call_inbound', 'inbound', '${"cd".repeat(32)}', 'admitted');
    `)
    const observed = await client().rpc("admin_telloya_voice_health_v1", { p_token: adminToken, p_limit: 20 })
    expect(observed.error).toBeNull()
    const healthBody = JSON.stringify(observed.data)
    expect(healthBody).toContain("Awaiting analysis")
    expect(healthBody).toContain("Observed admission")
    expect(healthBody).toContain(boundAdmission)
    expect(healthBody).toContain(unboundAdmission)
    expect(healthBody).not.toMatch(/adm_[0-9a-f]{32}/i)
    expect(healthBody).not.toContain(boundToken)
    expect(healthBody).not.toContain(unboundToken)
    expect(healthBody).not.toContain("\"callRef\":\"inbound\"")
    expect(healthBody).not.toContain(NUMBER)
    expect(healthBody).not.toContain(CALLER)
    const calls = (observed.data as { calls?: { kind?: string; callRef?: string | null; admissionId?: string | null; lifecycle?: string }[] }).calls ?? []
    expect(calls.some(call => call.callRef === "inbound")).toBe(false)
    expect(calls.find(call => call.callRef === "call_health_ended")).toMatchObject({ admissionId: boundAdmission, lifecycle: "Awaiting analysis" })
    expect(calls.find(call => call.kind === "admission" && call.admissionId === unboundAdmission)).toMatchObject({ callRef: null, lifecycle: "Observed admission" })
    const healthMarkup = renderToStaticMarkup(createElement(VoiceIntegrationHealth, {
      health: {
        note: "Not recorded / awaiting reconciliation means this database has no matching lifecycle receipt.",
        counts: { receipts: 1, accepted: 1, conflicts: 0, diagnostics: 1, admissionsWithoutRecordedLifecycle: 2 },
        calls: calls.map((call): VoiceHealthCall => ({
          kind: call.kind === "admission" ? "admission" : "call",
          callRef: call.callRef ?? null,
          admissionId: call.admissionId ?? null,
          environment: "dev",
          businessLabel: "Harbour Bakery",
          locationLabel: "High Street",
          receipts: [],
          diagnosticReasons: [],
          lastObservedAt: "2026-12-10T12:00:00.000Z",
          durationSeconds: null,
          summaryStored: false,
          summaryOnCall: false,
          scope: null,
          noticeStatus: null,
          lifecycle: call.lifecycle ?? "Not recorded / awaiting reconciliation",
        })),
      } satisfies VoiceHealth,
    }))
    expect(healthMarkup).toContain(unboundAdmission)
    expect(healthMarkup).toContain("call_health_ended")
    expect(healthMarkup).toContain("Observed admission")
    expect(healthMarkup).toContain("Awaiting analysis")
    expect(healthMarkup).not.toMatch(/adm_[0-9a-f]{32}/i)
    expect(healthMarkup).not.toContain(boundToken)
    expect(healthMarkup).not.toContain(unboundToken)
    const hiddenTokenMarkup = renderToStaticMarkup(createElement(VoiceIntegrationHealth, {
      health: {
        note: "Not recorded / awaiting reconciliation means this database has no matching lifecycle receipt.",
        counts: { receipts: 0, accepted: 0, conflicts: 0, diagnostics: 0, admissionsWithoutRecordedLifecycle: 1 },
        calls: [{
          kind: "admission",
          callRef: null,
          admissionId: boundToken,
          environment: "dev",
          businessLabel: "Harbour Bakery",
          locationLabel: "High Street",
          receipts: [],
          diagnosticReasons: ["admitted"],
          lastObservedAt: "2026-12-10T12:00:00.000Z",
          durationSeconds: null,
          summaryStored: false,
          summaryOnCall: false,
          scope: null,
          noticeStatus: null,
          lifecycle: "Observed admission",
        }],
      } satisfies VoiceHealth,
    }))
    expect(hiddenTokenMarkup).toContain("Observed admission")
    expect(hiddenTokenMarkup).not.toContain(boundToken)
    expect(hiddenTokenMarkup).not.toMatch(/adm_[0-9a-f]{32}/i)
  })

  it("admits one signed DEV customer-phone call through the parser and records usage and an enquiry", async () => {
    logs.length = 0
    const inboundEnv = {
      TELLOYA_VOICE_WEBHOOK_ENABLED: "true",
      TELLOYA_RETELL_DEV_API_KEY: KEY,
      TELLOYA_INBOUND_ADMISSION_ENABLED: "true",
    }
    await psql(`
      update admin_private.commercial_telephone_test_sessions
      set status = 'expired'
      where allocated_e164 = '${NUMBER}' and status = 'open';
      alter table public.service_provisions drop constraint if exists service_provisions_live_closed;
      set session_replication_role = replica;
      update public.commercial_subscriptions
        set state = 'ACTIVE',
            current_period_start = '2026-11-01T00:00:00Z',
            current_period_end = '2028-01-01T00:00:00Z'
        where id = '${SUB_A}';
      insert into public.product_entitlements(
        id, business_id, location_id, component_code, source_kind, commercial_subscription_id, state,
        eligible_from, eligible_to
      ) values (
        '${ENTITLEMENT}', '${BUSINESS}', '${LOCATION}', 'TELLOYA', 'COMMERCIAL_SUBSCRIPTION', '${SUB_A}',
        'ELIGIBLE', '2026-11-01T00:00:00Z', '2028-01-01T00:00:00Z'
      );
      insert into public.service_provisions(entitlement_id, business_id, location_id, state, live_at)
      values ('${ENTITLEMENT}', '${BUSINESS}', '${LOCATION}', 'LIVE', now());
      set session_replication_role = origin;
      insert into admin_private.commercial_operational_releases(environment, purpose, note)
      values ('dev', 'customer_phone', 'Disposable operational release for the signed webhook.');
      insert into admin_private.telloya_location_operational_releases(
        environment, subscription_id, location_id, business_id, note
      ) values (
        'dev', '${SUB_A}', '${LOCATION}', '${BUSINESS}', 'Disposable location release for the signed webhook.'
      );
      insert into admin_private.telloya_named_operational_grants(
        environment, subscription_id, location_id, business_id, note, admission_mode,
        expires_at, authorised_from_e164, authorised_agent_ref, allocated_e164
      ) values (
        'dev', '${SUB_A}', '${LOCATION}', '${BUSINESS}',
        'Disposable named grant for the signed webhook.', 'direct_dial',
        now() + interval '24 hours', '${CALLER}', '${AGENT}', '${NUMBER}'
      );
    `)

    const missing = inboundWebhookCallBody({
      toNumber: NUMBER,
      callId: "call_ops_missing_caller",
      eventTimestamp: Date.now(),
    })
    const missingResponse = await handleRetellWebhook(signed(missing), inboundEnv, restBackend())
    expect(missingResponse.status).toBe(200)
    await expect(missingResponse.json()).resolves.toEqual({ call_inbound: { reject: true } })
    expect(logs.join("\n")).toContain("\"reason\":\"unauthorised_caller\"")

    const unauthorised = inboundWebhookCallBody({
      fromNumber: "+447700900999",
      toNumber: NUMBER,
      callId: "call_ops_unauth_caller",
      eventTimestamp: Date.now(),
    })
    const unauthorisedResponse = await handleRetellWebhook(signed(unauthorised), inboundEnv, restBackend())
    expect(unauthorisedResponse.status).toBe(200)
    await expect(unauthorisedResponse.json()).resolves.toEqual({ call_inbound: { reject: true } })

    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("SUPABASE_URL", "https://cxwwekdzkkjjbiyofrov.supabase.co")
    const productionKey = "synthetic_retell_production_key_lane"
    const productionBody = inboundWebhookCallBody({
      fromNumber: CALLER,
      toNumber: NUMBER,
      callId: "call_ops_production",
      eventTimestamp: Date.now(),
    })
    const production = await handleRetellWebhook(
      new NextRequest("https://admin.profilerelaunch.com/api/webhooks/retell", {
        method: "POST",
        headers: { "x-retell-signature": signRetellSignature(productionBody, productionKey, String(Date.now())) },
        body: productionBody,
      }),
      {
        TELLOYA_VOICE_WEBHOOK_ENABLED: "true",
        TELLOYA_RETELL_PRODUCTION_API_KEY: productionKey,
        TELLOYA_INBOUND_ADMISSION_ENABLED: "true",
      },
      restBackend(),
    )
    expect(production.status).toBe(200)
    await expect(production.json()).resolves.toEqual({ call_inbound: { reject: true } })
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    expect(await psql("select count(*) from admin_private.commercial_usage_admissions")).toBe("0")
    expect(await psql("select count(*) from public.telloya_voice_leads where call_scope = 'customer_phone'")).toBe("0")

    const inbound = inboundWebhookCallBody({
      fromNumber: CALLER,
      toNumber: NUMBER,
      callId: "call_ops_customer_phone",
      eventTimestamp: Date.now(),
    })
    const admitted = await handleRetellWebhook(signed(inbound), inboundEnv, restBackend())
    expect(admitted.status).toBe(200)
    const admittedBody = await admitted.json() as {
      call_inbound?: { override_agent_id?: string; metadata?: { admission_id?: string } }
    }
    expect(admittedBody.call_inbound?.override_agent_id).toBe(AGENT)
    const admissionRef = String(admittedBody.call_inbound?.metadata?.admission_id)
    expect(admissionRef).toMatch(/^adm_[0-9a-f]{32}$/)
    expect(await psql(`select decision from admin_private.commercial_usage_admissions where admission_ref = '${admissionRef}'`)).toBe("admitted")

    const started = await handleRetellWebhook(signed(lifecycle("call_started", "call_ops_customer_phone", admissionRef)), inboundEnv, restBackend())
    expect(started.status).toBe(204)
    const ended = await handleRetellWebhook(signed(lifecycle("call_ended", "call_ops_customer_phone", admissionRef)), inboundEnv, restBackend())
    expect(ended.status).toBe(204)
    const analyzed = JSON.stringify({
      event: "call_analyzed",
      call: {
        call_id: "call_ops_customer_phone",
        agent_id: AGENT,
        agent_version: 0,
        call_type: "phone_call",
        direction: "inbound",
        to_number: NUMBER,
        from_number: CALLER,
        call_status: "ended",
        start_timestamp: Date.now() - 90_000,
        end_timestamp: Date.now() - 1_000,
        disconnection_reason: "user_hangup",
        transcript: TRANSCRIPT,
        recording_url: "https://recordings.example.invalid/secret",
        metadata: { admission_id: admissionRef },
        call_analysis: {
          custom_analysis_data: {
            caller_name: "Sam Caller",
            callback_number: CALLER,
            service_requested: "Boiler repair",
            job_location: "SW1A 1AA",
            callback_window: "Tomorrow morning",
            follow_up_requested: true,
            information_capture_complete: true,
          },
        },
      },
    })
    const analysed = await handleRetellWebhook(signed(analyzed), inboundEnv, restBackend())
    expect(analysed.status).toBe(204)
    expect(Number(await psql("select duration_seconds from admin_private.commercial_usage_events where provider_call_ref = 'call_ops_customer_phone'"))).toBeGreaterThanOrEqual(50)
    expect(await psql("select enquiry_kind from public.telloya_voice_leads where provider_call_ref = 'call_ops_customer_phone'")).toBe("actionable_enquiry")
    expect(await psql("select call_scope from public.telloya_voice_leads where provider_call_ref = 'call_ops_customer_phone'")).toBe("customer_phone")

    await psql(`
      update admin_private.telloya_named_operational_grants
      set expires_at = now() - interval '1 hour'
      where subscription_id = '${SUB_A}' and location_id = '${LOCATION}' and revoked_at is null
    `)
    const expired = inboundWebhookCallBody({
      fromNumber: CALLER,
      toNumber: NUMBER,
      callId: "call_ops_expired_grant",
      eventTimestamp: Date.now(),
    })
    const expiredResponse = await handleRetellWebhook(signed(expired), inboundEnv, restBackend())
    expect(expiredResponse.status).toBe(200)
    await expect(expiredResponse.json()).resolves.toEqual({ call_inbound: { reject: true } })
    expect(logs.join("\n")).toContain("\"reason\":\"grant_expired\"")

    await psql(`
      insert into admin_private.commercial_telephone_test_sessions(
        subscription_id, customer_id, business_id, location_id, configuration_version,
        allocated_e164, agent_ref, agent_version, approved_caller_e164, intent, environment,
        status, expires_at, request_id
      ) values (
        '${SUB_A}', '${CUSTOMER}', '${BUSINESS}', '${LOCATION}', 1, '${NUMBER}', '${AGENT}', 0, '${CALLER}',
        'DIRECT_REACHABILITY', 'dev', 'open', now() + interval '30 minutes', gen_random_uuid()
      )
    `)
    const controlled = inboundWebhookCallBody({
      fromNumber: CALLER,
      toNumber: NUMBER,
      callId: "call_ops_controlled_after",
      eventTimestamp: Date.now(),
    })
    const controlledResponse = await handleRetellWebhook(signed(controlled), inboundEnv, restBackend())
    expect(controlledResponse.status).toBe(200)
    const controlledBody = await controlledResponse.json() as { call_inbound?: { override_agent_id?: string } }
    expect(controlledBody.call_inbound?.override_agent_id).toBe(AGENT)
    expect(await psql("select count(*) from admin_private.commercial_usage_events where provider_call_ref = 'call_ops_controlled_after'")).toBe("0")

    const text = logs.join("\n")
    expect(text).toContain("\"reason\":\"unauthorised_caller\"")
    expect(text).toContain("\"reason\":\"provider_fail_open_unverified\"")
    expect(text).not.toContain(CALLER)
    expect(text).not.toContain(TRANSCRIPT)
    expect(text).not.toContain(admissionRef)
    expect(text).not.toContain(KEY)
    expect(text).not.toContain("recordings.example")
    expect(text).not.toContain("+447700900999")
  })
})

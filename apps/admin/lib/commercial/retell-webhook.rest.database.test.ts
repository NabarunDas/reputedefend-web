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
import { NextRequest } from "next/server"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import { signRetellSignature } from "../../../telloya/lib/voice/signature"
import { migrationChain } from "../recovery/manifest"
import { platformPrelude } from "../recovery/harness"
import { unavailableStorageError } from "../auth/backend"
import { handleRetellWebhook, type VoiceRpc } from "./retell-webhook"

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
        set state = 'ACCEPTED', current_period_start = '2026-11-01T00:00:00Z', current_period_end = '2027-01-01T00:00:00Z'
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
    expect(await psql("select count(*) from admin_private.commercial_usage_reservations")).toBe("0")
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
})

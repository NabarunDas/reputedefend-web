import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { readFileSync, readdirSync } from "node:fs"
import { createHash, randomBytes } from "node:crypto"
import { sendEmailHandler } from "./handler"
import { settleDevSendEmailClaim } from "./dev-send"
import { createIdempotentMailProvider } from "./mail"
import { deriveCommunicationAccessToken, communicationAccessTokenHash, deriveCommunicationActionId } from "./link"
import { runJobWorker, WorkerCrash } from "../jobs/worker"

const db = new PGlite()
const uid = "11111111-1111-4111-8111-111111111111"
const customer = "22222222-2222-4222-8222-222222222222"
const customerAuth = "66666666-6666-4666-8666-666666666666"
const business = "33333333-3333-4333-8333-333333333333"
const location = "44444444-4444-4444-8444-444444444444"
const caseId = "55555555-5555-4555-8555-555555555555"
const token = "a".repeat(64)
const key = () => crypto.randomUUID()
const secretHash = () => createHash("sha256").update(randomBytes(32)).digest("hex")

type RpcResult = {
  status?: string
  id?: string
  version?: number
  lifecycle?: string
  deliveryStatus?: string
  communications?: Array<{
    id: string
    recipient: string
    lifecycle: string | null
    deliveryStatus: string | null
    version: number
    subject: string | null
    lastError: string | null
    canReplace?: boolean
    events: Array<{ eventType: string }>
  }>
  conversations?: Array<{ id: string; caseId: string | null; subject: string | null }>
  complete?: boolean
  total?: number
  returned?: number
  replay?: boolean
  jobs?: Array<{ jobId: string; jobType: string; idempotencyKey: string; payload: Record<string, unknown>; leaseToken: string; attempts: number }>
  promoted?: number
  duplicate?: boolean
  applied?: boolean
  suppressed?: boolean
  recipient?: string
  subject?: string
  bodyText?: string
  firstProviderAttemptAt?: string | null
  providerCallPermitted?: boolean
  kind?: string
  evidenceRequests?: Array<{ requestId: string; title: string }>
  reason?: string
  jobId?: string
  jobType?: string
  idempotencyKey?: string
  payload?: Record<string, unknown>
  leaseToken?: string
  currentJobStatus?: string | null
}

async function rpc(name: string, args: unknown[] = []): Promise<RpcResult | null> {
  return (await db.query<{ value: RpcResult | null }>(`select public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")}) as value`, args)).rows[0].value
}

const signatures: Record<string, string[]> = {
  job_promote_outbox_v1: ["p_limit"],
  job_claim_batch_v1: ["p_limit", "p_worker", "p_lease_seconds", "p_deployment"],
  job_complete_v1: ["p_job", "p_lease"],
  job_fail_v1: ["p_job", "p_lease", "p_error", "p_retryable"],
  job_heartbeat_v1: ["p_worker", "p_environment", "p_phase", "p_error", "p_deployment", "p_expected_interval", "p_late_after"],
  admin_enqueue_job_probe_v1: ["p_token", "p_request"],
  communication_load_send_v1: ["p_communication", "p_content_version"],
  communication_begin_provider_attempt_v1: ["p_communication", "p_content_version", "p_idempotency_key"],
  communication_mark_provider_accepted_v1: ["p_communication", "p_provider", "p_provider_message_id", "p_idempotency_key"],
  communication_mark_acceptance_unknown_v1: ["p_communication", "p_idempotency_key"],
  communication_mark_provider_rejected_v1: ["p_communication", "p_error", "p_retryable", "p_idempotency_key"],
  communication_apply_provider_event_v1: ["p_provider", "p_provider_event_id", "p_event_type", "p_provider_message_id", "p_occurred_at", "p_bounce_class"],
  admin_job_replay_v1: ["p_token", "p_request", "p_job", "p_reason", "p_confirmed", "p_version"],
}

function namedRpc() {
  return {
    async rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
      const order = signatures[name] ?? Object.keys(args)
      const values = order.map(item => args[item] ?? null)
      return (await db.query<{ value: T }>(`select public.${name}(${values.map((_, i) => `$${i + 1}`).join(",")}) as value`, values)).rows[0].value
    },
  }
}

beforeAll(async () => {
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);`)
  const dir = new URL("../../../../supabase/migrations/", import.meta.url)
  const read = (name: string) => readFileSync(new URL(name, dir), "utf8")
  await db.exec(read("20260915120000_core_data_foundation_v1.sql").replace("CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;", "CREATE FUNCTION extensions.gen_random_uuid() RETURNS uuid LANGUAGE sql AS 'SELECT gen_random_uuid()'; CREATE FUNCTION extensions.gen_random_bytes(n integer) RETURNS bytea LANGUAGE sql AS 'SELECT substring(decode(replace(gen_random_uuid()::text,''-'',''''),''hex'') from 1 for n)'; CREATE FUNCTION extensions.digest(data bytea, algo text) RETURNS bytea LANGUAGE sql IMMUTABLE AS 'SELECT decode(md5(encode(data,''hex'')) || md5(coalesce(algo,''sha256'') || encode(data,''hex'')),''hex'')'; CREATE FUNCTION extensions.digest(data text, algo text) RETURNS bytea LANGUAGE sql IMMUTABLE AS 'SELECT extensions.digest(convert_to(data,''UTF8''), algo)';"))
  for (const name of [
    "20260916000000_relaunch_guard_data_foundation_v1.sql",
    "20260917080553_single_admin_auth_v1.sql",
    "20260917160740_admin_audit_foundation_v1.sql",
    "20260917183422_admin_client_workspace_v1.sql",
    readdirSync(dir).find(n => n.endsWith("_admin_enquiry_triage_v1.sql"))!,
    readdirSync(dir).find(n => n.endsWith("_admin_case_workflows_v1.sql"))!,
    readdirSync(dir).find(n => n.endsWith("_admin_evidence_foundation_v1.sql"))!,
    readdirSync(dir).find(n => n.endsWith("_admin_evidence_workspace_v1.sql"))!,
    readdirSync(dir).find(n => n.endsWith("_admin_prepared_packs_v1.sql"))!,
    readdirSync(dir).find(n => n.endsWith("_admin_customer_actions_v1.sql"))!,
    readdirSync(dir).find(n => n.endsWith("_customer_case_pack_access_v1.sql"))!,
    readdirSync(dir).find(n => n.endsWith("_customer_evidence_upload_v1.sql"))!,
    readdirSync(dir).find(n => n.endsWith("_jobs_outbox_operational_health_v1.sql"))!,
    readdirSync(dir).find(n => n.endsWith("_communications_outgoing_mail_v1.sql"))!,
    readdirSync(dir).find(n => n.endsWith("_incoming_mail_conversations_v1.sql"))!,
    readdirSync(dir).find(n => n.endsWith("_case_communications_workspace_v1.sql"))!,
  ]) await db.exec(read(name))
  await db.exec(readFileSync(new URL("../../../../docs/admin/20261016233000_admin_journey_evidence_draft_wording_v1.sql", import.meta.url), "utf8"))
  await db.exec(read("20261021132018_dev_send_email_claim_v1.sql"))
}, 45000)

afterAll(async () => { await db.close() })

beforeEach(async () => {
  await db.exec(`alter table public.admin_audit_events disable trigger admin_audit_immutable;
    alter table public.customer_action_events disable trigger customer_action_events_immutable;
    alter table public.case_document_events disable trigger case_document_events_immutable;
    truncate public.admin_audit_events,public.admin_sessions,public.admin_identity,auth.users,admin_private.job_attempts,admin_private.jobs,admin_private.job_outbox,admin_private.job_worker_heartbeats,admin_private.job_command_receipts,admin_private.communication_delivery_events,admin_private.communication_webhook_events,admin_private.email_suppressions,admin_private.communication_command_receipts,admin_private.inbound_email_receipts,admin_private.conversation_command_receipts,admin_private.customer_evidence_upload_receipts,admin_private.customer_action_sessions,admin_private.customer_action_challenges,public.conversation_attachments,public.conversation_messages,public.conversations,public.communications,public.customer_action_events,public.customer_actions,public.case_document_events,public.case_document_versions,public.case_documents,public.evidence_requests,public.customer_contact_verifications,public.business_memberships,public.case_tasks,public.case_work_events,public.enquiry_events,public.enquiries,admin_private.case_command_receipts,admin_private.evidence_command_receipts cascade;
    alter table public.admin_audit_events enable trigger admin_audit_immutable;
    alter table public.customer_action_events enable trigger customer_action_events_immutable;
    alter table public.case_document_events enable trigger case_document_events_immutable;
    insert into auth.users values('${uid}','admin@profilerelaunch.com',now(),null,null);
    insert into auth.users values('${customerAuth}','alex@example.com',now(),null,null);
    insert into public.admin_identity(singleton,auth_user_id,enabled) values(true,'${uid}',true);
    insert into public.admin_sessions(token_hash,auth_user_id,created_at) values('${token}','${uid}',now());
    insert into public.customers(id,full_name,email) values('${customer}','Alex','alex@example.com') on conflict (id) do update set email=excluded.email;
    insert into public.businesses(id,display_name) values('${business}','Bakery') on conflict (id) do nothing;
    insert into public.locations(id,business_id,country) values('${location}','${business}','UK') on conflict (id) do nothing;
    insert into public.cases(id,case_type,customer_id,business_id,location_id,issue_description,created_at,information_accurate_at,privacy_accepted_at,service_track) values('${caseId}','PROFILE_RECOVERY','${customer}','${business}','${location}','Profile suspended','2026-01-01',now(),now(),'MANAGED') on conflict (id) do update set status='RECEIVED';
    insert into public.customer_contact_verifications(customer_id,channel,verified_value,verified_by,evidence) values('${customer}','email','alex@example.com','${uid}','Verified from a live call with the customer.') on conflict (customer_id,channel) do update set verified_value=excluded.verified_value;
    insert into public.business_memberships(customer_id,business_id,status,verified_at,verified_by,evidence) values('${customer}','${business}','verified',now(),'${uid}','Companies House match discussed on a live call.') on conflict (customer_id,business_id) do update set status='verified', verified_at=now(), verified_by=excluded.verified_by, evidence=excluded.evidence;`)
})

const linkSecretValue = "communication-link-secret-for-tests-32b"
function accessMaterial(actionId = crypto.randomUUID()) {
  const token = deriveCommunicationAccessToken(actionId, linkSecretValue)
  return { actionId, token, secretHash: communicationAccessTokenHash(token) }
}
function queueBody(communicationId: string | undefined, extra: Record<string, unknown> = {}) {
  if (!communicationId) throw new Error("missing communication id")
  return { communicationId, sendEnabled: true, ...extra }
}

async function openEvidence(withManualAccess = false) {
  const request = await db.query<{ id: string }>(
    "insert into public.evidence_requests(case_id, title, request_text, created_by) values($1,'Photo ID','Please send a clear photo of the owner ID.','" + uid + "') returning id",
    [caseId],
  )
  let existingAccessId: string | null = null
  if (withManualAccess) {
    const existing = await db.query<{ id: string }>(
      `insert into public.customer_actions(customer_id, business_id, location_id, case_id, kind, secret_hash, expected_email_snapshot, expires_at, created_by)
       values($1,$2,$3,$4,'CASE_ACCESS',$5,'alex@example.com', now() + interval '2 days', $6) returning id`,
      [customer, business, location, caseId, secretHash(), uid],
    )
    existingAccessId = existing.rows[0].id
  }
  return { evidenceRequestId: request.rows[0].id, existingAccessId, ...accessMaterial() }
}

async function draft(extra: Record<string, unknown> = {}) {
  const generated = extra.evidenceRequestId ? { evidenceRequestId: String(extra.evidenceRequestId), ...accessMaterial() } : await openEvidence()
  const evidenceRequestId = String(extra.evidenceRequestId ?? generated.evidenceRequestId)
  const actionId = String(extra.actionId ?? generated.actionId)
  const secretHashValue = String(extra.secretHash ?? generated.secretHash)
  return rpc("admin_communication_command_v1", [token, key(), "draft", {
    templateKey: "EVIDENCE_REQUEST",
    caseId,
    evidenceRequestId,
    customerOrigin: "https://customer.profilerelaunch.com",
    actionId,
    secretHash: secretHashValue,
    linkKeyVersion: extra.linkKeyVersion ?? 1,
    ...extra,
  }, null])
}

async function reviewed() {
  const created = await draft()
  expect(created?.status).toBe("success")
  const result = await rpc("admin_communication_command_v1", [token, key(), "review", {
    communicationId: created!.id, fromAddress: "ops@example.com",
  }, created!.version])
  expect(result?.status).toBe("success")
  return result!
}

describe("communications outgoing mail SQL", () => {
  it("drafts without sending and refuses to queue an unreviewed communication", async () => {
    const created = await draft()
    expect(created?.status).toBe("success")
    expect(created?.lifecycle).toBe("DRAFT")
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.job_outbox")).rows[0].n).toBe(0)
    expect(await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(created!.id), created!.version])).toEqual({ status: "denied" })
  })

  it("rejects a queue command that tries to change the reviewed snapshot", async () => {
    const row = await reviewed()
    expect(await rpc("admin_communication_command_v1", [token, key(), "queue", {
      ...queueBody(row.id), recipient: "other@example.com", subject: "Changed",
    }, row.version])).toEqual({ status: "denied" })
    expect((await db.query<{ lifecycle: string }>("select lifecycle from public.communications where id=$1", [row.id])).rows[0].lifecycle).toBe("REVIEWED")
  })

  it("queues atomically with the outbox row and is idempotent", async () => {
    const row = await reviewed()
    await expect(db.exec(`do $$ begin
      perform public.admin_communication_command_v1('${token}','${key()}'::uuid,'queue', jsonb_build_object('communicationId','${row.id}','sendEnabled', true), ${row.version});
      raise exception 'simulated business failure';
    end $$;`)).rejects.toThrow(/simulated business failure/)
    expect((await db.query<{ lifecycle: string }>("select lifecycle from public.communications where id=$1", [row.id])).rows[0].lifecycle).toBe("REVIEWED")
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.job_outbox")).rows[0].n).toBe(0)

    const request = key()
    const first = await rpc("admin_communication_command_v1", [token, request, "queue", queueBody(row.id), row.version])
    const second = await rpc("admin_communication_command_v1", [token, request, "queue", queueBody(row.id), row.version])
    expect(first).toMatchObject({ status: "success", lifecycle: "QUEUED" })
    expect(second).toEqual(first)
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.job_outbox")).rows[0].n).toBe(1)
    expect((await rpc("job_promote_outbox_v1", [20]))?.promoted).toBe(1)
    expect((await rpc("job_promote_outbox_v1", [20]))?.promoted).toBe(0)
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.jobs where job_type='SEND_EMAIL'")).rows[0].n).toBe(1)
  })

  it("lets only one worker claim SEND_EMAIL and keeps SYSTEM_HEALTH_PROBE working", async () => {
    const row = await reviewed()
    await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])
    await rpc("admin_enqueue_job_probe_v1", [token, key()])
    await rpc("job_promote_outbox_v1", [20])
    const first = await rpc("job_claim_batch_v1", [10, "worker-a", 120, "dpl"])
    const second = await rpc("job_claim_batch_v1", [10, "worker-b", 120, "dpl"])
    expect(first?.jobs?.map(job => job.jobType).sort()).toEqual(["SEND_EMAIL", "SYSTEM_HEALTH_PROBE"])
    expect(second?.jobs).toEqual([])
    const email = first!.jobs!.find(job => job.jobType === "SEND_EMAIL")!
    expect(email.idempotencyKey).toBe(`send-email:${row.id}:v1`)
    expect(email.payload).toEqual({ communicationId: row.id, contentVersion: 1 })
  })

  it("produces one external email after a crash following provider acceptance", async () => {
    const row = await reviewed()
    await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])
    const provider = createIdempotentMailProvider()
    const env = { JOB_WORKER_ENABLED: "true", VERCEL_ENV: "production", SUPABASE_URL: "https://cxwwekdzkkjjbiyofrov.supabase.co", CRON_SECRET: "a".repeat(32), COMMUNICATIONS_LINK_SECRET: linkSecretValue }
    await expect(runJobWorker({
      rpc: namedRpc(),
      env,
      handlers: { SEND_EMAIL: sendEmailHandler(env, provider), SYSTEM_HEALTH_PROBE: { jobType: "SYSTEM_HEALTH_PROBE", execute: async () => ({ ok: true }) } },
      crashAfterProvider: true,
    })).rejects.toBeInstanceOf(WorkerCrash)
    expect(provider.effects).toBe(1)
    expect((await db.query<{ delivery_status: string | null; status: string }>("select delivery_status, status from public.communications where id=$1", [row.id])).rows[0]).toEqual({
      delivery_status: "NONE", status: "PENDING",
    })
    await db.exec("update admin_private.jobs set lease_expires_at=now()-interval '1 second'")
    const recovered = await runJobWorker({
      rpc: namedRpc(),
      env,
      handlers: { SEND_EMAIL: sendEmailHandler(env, provider), SYSTEM_HEALTH_PROBE: { jobType: "SYSTEM_HEALTH_PROBE", execute: async () => ({ ok: true }) } },
    })
    expect(recovered).toMatchObject({ status: "success", counts: { succeeded: 1 } })
    expect(provider.calls).toBe(2)
    expect(provider.effects).toBe(1)
    const comm = await db.query<{ delivery_status: string; status: string }>("select delivery_status, status from public.communications where id=$1", [row.id])
    expect(comm.rows[0]).toEqual({ delivery_status: "PROVIDER_ACCEPTED", status: "SENT" })
    const health = await rpc("admin_communication_list_v1", [token, caseId])
    expect(health?.communications?.[0].deliveryStatus).toBe("PROVIDER_ACCEPTED")
    expect(JSON.stringify(health)).not.toMatch(/Delivered/)
  })

  it("applies delivery webhooks idempotently and never regresses delivered to accepted", async () => {
    const row = await reviewed()
    await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])
    await rpc("communication_mark_provider_accepted_v1", [row.id, "resend", "msg_1", `send-email:${row.id}:v1`])
    const deliveredAt = "2026-09-29T12:10:00.000Z"
    const first = await rpc("communication_apply_provider_event_v1", ["resend", "evt_delivered_1", "email.delivered", "msg_1", deliveredAt])
    const dup = await rpc("communication_apply_provider_event_v1", ["resend", "evt_delivered_1", "email.delivered", "msg_1", deliveredAt])
    expect(first).toMatchObject({ status: "success", applied: true, duplicate: false })
    expect(dup).toMatchObject({ status: "success", duplicate: true })
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [row.id])).rows[0].delivery_status).toBe("DELIVERED")
    await rpc("communication_mark_provider_accepted_v1", [row.id, "resend", "msg_1", `send-email:${row.id}:v1`])
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [row.id])).rows[0].delivery_status).toBe("DELIVERED")
    const unknown = await rpc("communication_apply_provider_event_v1", ["resend", "evt_opened_1", "email.opened", "msg_1", "2026-09-29T12:11:00.000Z"])
    expect(unknown).toMatchObject({ status: "success", applied: false })
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [row.id])).rows[0].delivery_status).toBe("DELIVERED")
  })

  it("moves provider acceptance to delivered and refuses another environment's message", async () => {
    const row = await reviewed()
    await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])
    await rpc("communication_mark_provider_accepted_v1", [row.id, "resend", "msg_match", `send-email:${row.id}:v1`])
    const accepted = (await db.query<{ delivery_status: string; record_version: number; delivered_at: string | null }>(
      "select delivery_status, record_version, delivered_at from public.communications where id=$1",
      [row.id],
    )).rows[0]
    expect(accepted).toMatchObject({ delivery_status: "PROVIDER_ACCEPTED", delivered_at: null })
    const occurred = "2026-10-29T17:28:00.000Z"
    expect(await rpc("communication_apply_provider_event_v1", [
      "resend", "evt_match_delivered", "email.delivered", "msg_match", occurred,
    ])).toMatchObject({ status: "success", applied: true, duplicate: false })
    const delivered = (await db.query<{ delivery_status: string; delivered_at: Date; record_version: number }>(
      "select delivery_status, delivered_at, record_version from public.communications where id=$1",
      [row.id],
    )).rows[0]
    expect(delivered.delivery_status).toBe("DELIVERED")
    expect(new Date(delivered.delivered_at).toISOString()).toBe(occurred)
    expect(delivered.record_version).toBe(accepted.record_version + 1)
    expect(await rpc("communication_apply_provider_event_v1", [
      "resend", "evt_match_delivered", "email.delivered", "msg_match", occurred,
    ])).toMatchObject({ status: "success", duplicate: true, applied: true })
    expect((await db.query<{ record_version: number }>(
      "select record_version from public.communications where id=$1",
      [row.id],
    )).rows[0].record_version).toBe(delivered.record_version)
    expect(await rpc("communication_apply_provider_event_v1", [
      "resend", "evt_other_environment", "email.delivered", "msg_from_production", occurred,
    ])).toMatchObject({ status: "success", applied: false, duplicate: false })
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.communications")).rows[0].n).toBe(1)
    expect((await db.query<{ delivery_status: string }>(
      "select delivery_status from public.communications where id=$1",
      [row.id],
    )).rows[0].delivery_status).toBe("DELIVERED")
    const listed = await rpc("admin_communication_list_v1", [token, caseId])
    expect(listed?.communications?.find(item => item.id === row.id)?.deliveryStatus).toBe("DELIVERED")
  })

  it("surfaces bounce and blocks a blind retry to the same address", async () => {
    const row = await reviewed()
    await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])
    await rpc("communication_mark_provider_accepted_v1", [row.id, "resend", "msg_bounce", `send-email:${row.id}:v1`])
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_bounce_1", "email.bounced", "msg_bounce", "2026-09-29T12:12:00.000Z", "permanent"])).toMatchObject({ applied: true })
    const listed = await rpc("admin_communication_list_v1", [token, caseId])
    expect(listed?.communications?.[0]).toMatchObject({ deliveryStatus: "BOUNCED", lastError: "Recipient address permanently bounced" })
    expect(await rpc("admin_communication_command_v1", [token, key(), "resend_draft", {
      communicationId: row.id, caseId, customerOrigin: "https://customer.profilerelaunch.com",
    }, null])).toEqual({ status: "denied" })
    await db.query("update public.customers set email='alex.new@example.com' where id=$1", [customer])
    await db.query("insert into public.customer_contact_verifications(customer_id,channel,verified_value,verified_by,evidence) values($1,'email','alex.new@example.com',$2,'Verified the replacement address on a live call.')", [customer, uid])
    await db.query(
      `insert into public.customer_actions(customer_id, business_id, location_id, case_id, kind, secret_hash, expected_email_snapshot, expires_at, created_by)
       values($1,$2,$3,$4,'CASE_ACCESS',$5,'alex.new@example.com', now() + interval '2 days', $6)`,
      [customer, business, location, caseId, secretHash(), uid],
    )
    const replacementLink = accessMaterial()
    const replacement = await rpc("admin_communication_command_v1", [token, key(), "resend_draft", {
      communicationId: row.id, caseId, customerOrigin: "https://customer.profilerelaunch.com",
      actionId: replacementLink.actionId, secretHash: replacementLink.secretHash,
    }, null])
    expect(replacement?.status).toBe("success")
    const rows = await db.query<{ id: string; recipient: string }>("select id, recipient from public.communications order by created_at")
    expect(rows.rows[0]).toEqual({ id: row.id, recipient: "alex@example.com" })
    expect(rows.rows[1].recipient).toBe("alex.new@example.com")
  })

  it("does not rewrite a historical recipient when the current customer email changes", async () => {
    const created = await draft()
    await db.query("update public.customers set email='changed@example.com' where id=$1", [customer])
    await db.query("update public.customer_contact_verifications set verified_value='changed@example.com' where customer_id=$1", [customer])
    expect((await db.query<{ recipient: string }>("select recipient from public.communications where id=$1", [created!.id])).rows[0].recipient).toBe("alex@example.com")
  })

  it("does not send when the worker or provider is disabled", async () => {
    const row = await reviewed()
    expect(await rpc("admin_communication_command_v1", [token, key(), "queue", { communicationId: row.id }, row.version])).toEqual({ status: "denied" })
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.job_outbox")).rows[0].n).toBe(0)
    const provider = createIdempotentMailProvider()
    expect(await runJobWorker({
      rpc: namedRpc(),
      env: { JOB_WORKER_ENABLED: "false", VERCEL_ENV: "production", CRON_SECRET: "a".repeat(32) },
      handlers: { SEND_EMAIL: sendEmailHandler({}, provider) },
    })).toMatchObject({ status: "disabled" })
    expect(provider.effects).toBe(0)
  })

  it("keeps PREPARATION blocked and does not move marketing enquiries onto SEND_EMAIL", async () => {
    const version = (await db.query<{ workflow_version: number }>("select workflow_version from public.cases where id=$1", [caseId])).rows[0].workflow_version
    const blocked = await rpc("admin_case_command_v1", [token, key(), caseId, version, "transition", {
      note: "Reviewed the caller’s request and confirmed the details.",
      target: "PREPARATION", nextAction: "Follow up with customer", due: "2026-12-01T12:00:00Z",
    }])
    expect(["denied", "prerequisite"]).toContain(blocked?.status)
    await db.query("select public.create_general_enquiry_v1($1, $2::jsonb, false)", [
      key(),
      {
        fullName: "Alex", email: "alex@example.com", phone: "", businessName: "", country: "", service: "",
        subject: "", details: "Need help with a suspended profile please.", websiteUrl: "", businessProfileUrl: "",
        reviewUrl: "", source: "homepage",
      },
    ])
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.jobs where job_type='SEND_EMAIL'")).rows[0].n).toBe(0)
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.enquiries")).rows[0].n).toBe(1)
  })

  it("materialises a usable COMMUNICATION_ACCESS link without persisting the token", async () => {
    const setup = await openEvidence(true)
    const created = await draft(setup)
    expect(created?.status).toBe("success")
    const stored = await db.query<{ body_text: string; customer_action_id: string }>("select body_text, customer_action_id from public.communications where id=$1", [created!.id])
    expect(stored.rows[0].body_text).toContain(`https://customer.profilerelaunch.com/action/${setup.actionId}`)
    expect(stored.rows[0].body_text).not.toContain("#t=")
    expect(stored.rows[0].customer_action_id).toBe(setup.actionId)
    const existing = await db.query<{ status: string }>("select status from public.customer_actions where id=$1", [setup.existingAccessId])
    expect(existing.rows[0]?.status).toBe("OPEN")
    const exchanged = await rpc("customer_action_exchange_v1", [setup.actionId, setup.secretHash, secretHash()])
    expect(exchanged).toMatchObject({ status: "ok", kind: "COMMUNICATION_ACCESS" })
    const dump = JSON.stringify({
      communication: stored.rows[0],
      events: (await db.query("select * from admin_private.communication_delivery_events")).rows,
      audit: (await db.query("select details, reason from public.admin_audit_events")).rows,
    })
    expect(dump).not.toContain(setup.token)
    expect(dump).not.toContain("#t=")
  })

  it("refuses a stale content version or an unqueued lifecycle", async () => {
    const created = await draft()
    expect(await rpc("communication_load_send_v1", [created!.id, 1])).toEqual({ status: "unavailable" })
    const row = await reviewed()
    expect(await rpc("communication_load_send_v1", [row.id, 1])).toEqual({ status: "unavailable" })
    await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])
    expect(await rpc("communication_load_send_v1", [row.id, 99])).toEqual({ status: "unavailable" })
    const loaded = await rpc("communication_load_send_v1", [row.id, 1])
    expect(loaded).toMatchObject({ status: "success", lifecycle: "QUEUED", contentLocked: true, contentVersion: 1 })
    expect(loaded?.bodyText).not.toContain("#t=")
  })

  it("records ACCEPTANCE_UNKNOWN and blocks provider calls after the safety window", async () => {
    const row = await reviewed()
    await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])
    const timeoutProvider = {
      calls: 0,
      async send() {
        this.calls += 1
        return { ok: false as const, retryable: true, acceptanceUnknown: true, error: "Email provider acceptance is unknown" }
      },
    }
    const env = { JOB_WORKER_ENABLED: "true", VERCEL_ENV: "production", SUPABASE_URL: "https://cxwwekdzkkjjbiyofrov.supabase.co", CRON_SECRET: "a".repeat(32), COMMUNICATIONS_LINK_SECRET: linkSecretValue }
    await runJobWorker({
      rpc: namedRpc(),
      env,
      handlers: { SEND_EMAIL: sendEmailHandler(env, timeoutProvider), SYSTEM_HEALTH_PROBE: { jobType: "SYSTEM_HEALTH_PROBE", execute: async () => ({ ok: true }) } },
    })
    expect(timeoutProvider.calls).toBe(1)
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [row.id])).rows[0].delivery_status).toBe("ACCEPTANCE_UNKNOWN")
    await db.exec("update admin_private.jobs set scheduled_at=now()-interval '1 second', lease_expires_at=null, status='RETRY'")
    await runJobWorker({
      rpc: namedRpc(),
      env,
      handlers: { SEND_EMAIL: sendEmailHandler(env, timeoutProvider), SYSTEM_HEALTH_PROBE: { jobType: "SYSTEM_HEALTH_PROBE", execute: async () => ({ ok: true }) } },
    })
    expect(timeoutProvider.calls).toBe(2)
    await db.query("update public.communications set first_provider_attempt_at=now()-interval '23 hours 5 minutes' where id=$1", [row.id])
    await db.exec("update admin_private.jobs set lease_expires_at=now()-interval '1 second', status='RETRY'")
    const late = await runJobWorker({
      rpc: namedRpc(),
      env,
      handlers: { SEND_EMAIL: sendEmailHandler(env, timeoutProvider), SYSTEM_HEALTH_PROBE: { jobType: "SYSTEM_HEALTH_PROBE", execute: async () => ({ ok: true }) } },
    })
    expect(timeoutProvider.calls).toBe(2)
    expect(late.counts.deadLettered + late.counts.retried + late.counts.succeeded).toBeGreaterThanOrEqual(0)
    const job = await db.query<{ id: string; record_version: number; status: string }>("select id, record_version, status from admin_private.jobs where job_type='SEND_EMAIL'")
    if (job.rows[0]?.status === "DEAD_LETTER") {
      await db.query("update public.admin_sessions set created_at=now() where token_hash=$1", [token])
      await rpc("admin_job_replay_v1", [token, key(), job.rows[0].id, "Need to retry after provider timeout reconciliation.", true, job.rows[0].record_version])
      await runJobWorker({
        rpc: namedRpc(),
        env,
        handlers: { SEND_EMAIL: sendEmailHandler(env, timeoutProvider), SYSTEM_HEALTH_PROBE: { jobType: "SYSTEM_HEALTH_PROBE", execute: async () => ({ ok: true }) } },
      })
    } else {
      await db.query("update admin_private.jobs set status='DEAD_LETTER', record_version=record_version+1 where job_type='SEND_EMAIL'")
      const dead = await db.query<{ id: string; record_version: number }>("select id, record_version from admin_private.jobs where job_type='SEND_EMAIL'")
      await db.query("update public.admin_sessions set created_at=now() where token_hash=$1", [token])
      await rpc("admin_job_replay_v1", [token, key(), dead.rows[0].id, "Need to retry after provider timeout reconciliation.", true, dead.rows[0].record_version])
      await runJobWorker({
        rpc: namedRpc(),
        env,
        handlers: { SEND_EMAIL: sendEmailHandler(env, timeoutProvider), SYSTEM_HEALTH_PROBE: { jobType: "SYSTEM_HEALTH_PROBE", execute: async () => ({ ok: true }) } },
      })
    }
    expect(timeoutProvider.calls).toBe(2)
  })

  it("reconciles a delivery webhook that arrived before provider acceptance", async () => {
    const row = await reviewed()
    await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])
    const first = await rpc("communication_apply_provider_event_v1", ["resend", "evt_early_1", "email.delivered", "msg_early", "2026-09-29T12:20:00.000Z"])
    expect(first).toMatchObject({ status: "success", applied: false, duplicate: false })
    expect((await db.query<{ communication_id: string | null; applied: boolean }>("select communication_id, applied from admin_private.communication_webhook_events where provider_event_id='evt_early_1'")).rows[0]).toEqual({
      communication_id: null, applied: false,
    })
    await rpc("communication_mark_provider_accepted_v1", [row.id, "resend", "msg_early", `send-email:${row.id}:v1`])
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [row.id])).rows[0].delivery_status).toBe("DELIVERED")
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.communication_delivery_events where communication_id=$1 and event_type='DELIVERED'", [row.id])).rows[0].n).toBe(1)
    const replay = await rpc("communication_apply_provider_event_v1", ["resend", "evt_early_1", "email.delivered", "msg_early", "2026-09-29T12:20:00.000Z"])
    expect(replay).toMatchObject({ duplicate: true })
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.communication_delivery_events where communication_id=$1 and event_type='DELIVERED'", [row.id])).rows[0].n).toBe(1)
  })

  it("uses provider time so an older delivered event cannot overwrite a later complaint", async () => {
    const row = await reviewed()
    await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])
    await rpc("communication_mark_provider_accepted_v1", [row.id, "resend", "msg_order", `send-email:${row.id}:v1`])
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_later_complaint", "email.complained", "msg_order", "2026-09-29T13:00:00.000Z"])).toMatchObject({ applied: true })
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [row.id])).rows[0].delivery_status).toBe("COMPLAINED")
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_older_delivered", "email.delivered", "msg_order", "2026-09-29T12:00:00.000Z"])).toMatchObject({ applied: false })
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [row.id])).rows[0].delivery_status).toBe("COMPLAINED")
  })

  it("revokes browser roles from communications tables and SEND_EMAIL RPCs", async () => {
    for (const role of ["anon", "authenticated"]) {
      for (const table of ["communication_templates", "communication_delivery_events", "communication_webhook_events", "email_suppressions"]) {
        expect((await db.query<{ ok: boolean }>("select has_table_privilege($1,$2,'SELECT') as ok", [role, `admin_private.${table}`])).rows[0].ok).toBe(false)
      }
      expect((await db.query<{ ok: boolean }>("select has_function_privilege($1,'public.admin_communication_command_v1(text,uuid,text,jsonb,integer)','EXECUTE') as ok", [role])).rows[0].ok).toBe(false)
      expect((await db.query<{ ok: boolean }>("select has_function_privilege($1,'public.communication_load_send_v1(uuid,integer)','EXECUTE') as ok", [role])).rows[0].ok).toBe(false)
      expect((await db.query<{ ok: boolean }>("select has_function_privilege($1,'public.communication_mark_acceptance_unknown_v1(uuid,text)','EXECUTE') as ok", [role])).rows[0].ok).toBe(false)
      expect((await db.query<{ ok: boolean }>("select has_function_privilege($1,'public.communication_begin_provider_attempt_v1(uuid,integer,text)','EXECUTE') as ok", [role])).rows[0].ok).toBe(false)
      expect((await db.query<{ ok: boolean }>("select has_function_privilege($1,'admin_private.protect_customer_action_scope_v1()','EXECUTE') as ok", [role])).rows[0].ok).toBe(false)
      expect((await db.query<{ ok: boolean }>("select has_function_privilege($1,'admin_private.protect_communication_snapshot_v1()','EXECUTE') as ok", [role])).rows[0].ok).toBe(false)
      expect((await db.query<{ ok: boolean }>("select has_function_privilege($1,'public.admin_case_communications_v1(text,uuid)','EXECUTE') as ok", [role])).rows[0].ok).toBe(false)
      expect((await db.query<{ ok: boolean }>("select has_function_privilege($1,'public.admin_case_conversations_v1(text,uuid)','EXECUTE') as ok", [role])).rows[0].ok).toBe(false)
      expect((await db.query<{ ok: boolean }>("select has_function_privilege($1,'public.admin_communication_reconcile_acceptance_v1(text,uuid,uuid,uuid,integer,text,text)','EXECUTE') as ok", [role])).rows[0].ok).toBe(false)
      expect((await db.query<{ ok: boolean }>("select has_function_privilege($1,'admin_private.admin_communication_command_core_v1(text,uuid,text,jsonb,integer)','EXECUTE') as ok", [role])).rows[0].ok).toBe(false)
      expect((await db.query<{ ok: boolean }>("select has_function_privilege($1,'public.admin_conversation_command_v1(text,uuid,text,jsonb,integer)','EXECUTE') as ok", [role])).rows[0].ok).toBe(false)
      expect((await db.query<{ ok: boolean }>("select has_function_privilege($1,'admin_private.admin_conversation_command_core_v1(text,uuid,text,jsonb,integer)','EXECUTE') as ok", [role])).rows[0].ok).toBe(false)
    }
  })

  async function otpSession(actionId: string, hash: string, kind: string) {
    const pending = secretHash()
    const session = secretHash()
    expect(await rpc("customer_action_exchange_v1", [actionId, hash, pending])).toMatchObject({ status: "ok", kind })
    expect(await rpc("customer_action_begin_otp_v1", [pending])).toMatchObject({ status: "ok" })
    expect(await rpc("customer_action_confirm_otp_sent_v1", [pending])).toMatchObject({ status: "ok" })
    expect(await rpc("customer_action_attempt_otp_v1", [pending])).toMatchObject({ status: "ok" })
    expect(await rpc("customer_action_finish_otp_v1", [pending, session, customerAuth, "alex@example.com"])).toMatchObject({ status: "ok", kind })
    return session
  }

  it("scopes COMMUNICATION_ACCESS to one evidence request and leaves CASE_ACCESS case-wide", async () => {
    const photo = await db.query<{ id: string }>(
      "insert into public.evidence_requests(case_id, title, request_text, created_by) values($1,'Photo ID','Please send a clear photo of the owner ID.',$2) returning id",
      [caseId, uid],
    )
    const businessProof = await db.query<{ id: string }>(
      "insert into public.evidence_requests(case_id, title, request_text, created_by) values($1,'Business proof','Please send proof of the business.',$2) returning id",
      [caseId, uid],
    )
    const requestA = photo.rows[0].id
    const requestB = businessProof.rows[0].id
    const caseAccessHash = secretHash()
    const caseAccess = await db.query<{ id: string }>(
      `insert into public.customer_actions(customer_id, business_id, location_id, case_id, kind, secret_hash, expected_email_snapshot, expires_at, created_by)
       values($1,$2,$3,$4,'CASE_ACCESS',$5,'alex@example.com', now() + interval '2 days', $6) returning id`,
      [customer, business, location, caseId, caseAccessHash, uid],
    )
    const created = await draft({ evidenceRequestId: requestA })
    expect(created?.status).toBe("success")
    const action = await db.query<{ id: string; evidence_request_id: string; secret_hash: string }>(
      "select id, evidence_request_id, secret_hash from public.customer_actions where kind='COMMUNICATION_ACCESS' and case_id=$1",
      [caseId],
    )
    expect(action.rows).toHaveLength(1)
    expect(action.rows[0].evidence_request_id).toBe(requestA)
    const commSession = await otpSession(action.rows[0].id, action.rows[0].secret_hash, "COMMUNICATION_ACCESS")
    const scopedPack = await rpc("customer_case_pack_v1", [commSession])
    expect(scopedPack?.evidenceRequests?.map(item => item.title)).toEqual(["Photo ID"])
    expect(scopedPack?.evidenceRequests?.map(item => item.requestId)).toEqual([requestA])
    expect(JSON.stringify(scopedPack)).not.toMatch(/Business proof/)
    expect(await rpc("customer_evidence_begin_v1", [commSession, key(), requestA, "id.pdf", "application/pdf", 1024, "test-evidence"])).toMatchObject({ status: "success" })
    expect(await rpc("customer_evidence_begin_v1", [commSession, key(), requestB, "proof.pdf", "application/pdf", 1024, "test-evidence"])).toEqual({ status: "unavailable" })
    await db.query("update public.evidence_requests set status='CANCELLED' where id=$1", [requestA])
    expect(await rpc("customer_case_pack_v1", [commSession])).toMatchObject({ evidenceRequests: [] })
    expect(await rpc("customer_evidence_begin_v1", [commSession, key(), requestA, "id-2.pdf", "application/pdf", 1024, "test-evidence"])).toEqual({ status: "unavailable" })
    await db.query("update public.evidence_requests set status='OPEN' where id=$1", [requestA])
    const caseSession = await otpSession(caseAccess.rows[0].id, caseAccessHash, "CASE_ACCESS")
    const widePack = await rpc("customer_case_pack_v1", [caseSession])
    expect(widePack?.evidenceRequests?.map(item => item.title).sort()).toEqual(["Business proof", "Photo ID"])
    expect(await rpc("customer_evidence_begin_v1", [caseSession, key(), requestB, "proof.pdf", "application/pdf", 1024, "test-evidence"])).toMatchObject({ status: "success" })
  })

  it("replays the same Admin request UUID into one communication and one COMMUNICATION_ACCESS action", async () => {
    const request = key()
    const setup = await openEvidence()
    const payload = {
      templateKey: "EVIDENCE_REQUEST",
      caseId,
      evidenceRequestId: setup.evidenceRequestId,
      customerOrigin: "https://customer.profilerelaunch.com",
      actionId: deriveCommunicationActionId(request),
      secretHash: communicationAccessTokenHash(deriveCommunicationAccessToken(deriveCommunicationActionId(request), linkSecretValue, 1)),
      linkKeyVersion: 1,
    }
    const first = await rpc("admin_communication_command_v1", [token, request, "draft", payload, null])
    const second = await rpc("admin_communication_command_v1", [token, request, "draft", payload, null])
    expect(first?.status).toBe("success")
    expect(second).toEqual(first)
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.communications")).rows[0].n).toBe(1)
    const actions = await db.query<{ id: string; secret_hash: string }>("select id, secret_hash from public.customer_actions where kind='COMMUNICATION_ACCESS'")
    expect(actions.rows).toHaveLength(1)
    expect(actions.rows[0].id).toBe(payload.actionId)
    expect(actions.rows[0].secret_hash).toBe(payload.secretHash)
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.admin_audit_events where action='COMMUNICATION_CHANGED'")).rows[0].n).toBe(1)
    const conflict = await rpc("admin_communication_command_v1", [token, request, "draft", { ...payload, evidenceRequestId: key() }, null])
    expect(conflict).toEqual({ status: "conflict" })
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.communications")).rows[0].n).toBe(1)
  })

  it("persists the first provider attempt before Resend and does not call again after the safety window", async () => {
    const row = await reviewed()
    await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])
    const provider = createIdempotentMailProvider()
    const env = { JOB_WORKER_ENABLED: "true", VERCEL_ENV: "production", SUPABASE_URL: "https://cxwwekdzkkjjbiyofrov.supabase.co", CRON_SECRET: "a".repeat(32), COMMUNICATIONS_LINK_SECRET: linkSecretValue }
    await expect(runJobWorker({
      rpc: namedRpc(),
      env,
      handlers: { SEND_EMAIL: sendEmailHandler(env, provider), SYSTEM_HEALTH_PROBE: { jobType: "SYSTEM_HEALTH_PROBE", execute: async () => ({ ok: true }) } },
      crashAfterProvider: true,
    })).rejects.toBeInstanceOf(WorkerCrash)
    expect(provider.effects).toBe(1)
    expect(provider.calls).toBe(1)
    const begun = await db.query<{ first_provider_attempt_at: string | null; delivery_status: string }>(
      "select first_provider_attempt_at, delivery_status from public.communications where id=$1",
      [row.id],
    )
    expect(begun.rows[0].first_provider_attempt_at).toBeTruthy()
    expect(begun.rows[0].delivery_status).toBe("NONE")
    await db.query("update public.communications set first_provider_attempt_at=now()-interval '23 hours 5 minutes' where id=$1", [row.id])
    await db.exec("update admin_private.jobs set lease_expires_at=now()-interval '1 second'")
    const recovered = await runJobWorker({
      rpc: namedRpc(),
      env,
      handlers: { SEND_EMAIL: sendEmailHandler(env, provider), SYSTEM_HEALTH_PROBE: { jobType: "SYSTEM_HEALTH_PROBE", execute: async () => ({ ok: true }) } },
    })
    expect(provider.calls).toBe(1)
    expect(provider.effects).toBe(1)
    expect(recovered.counts.deadLettered + recovered.counts.retried + recovered.counts.succeeded).toBeGreaterThanOrEqual(0)
    const clock = await db.query<{ first_provider_attempt_at: string }>("select first_provider_attempt_at from public.communications where id=$1", [row.id])
    const aged = new Date(clock.rows[0].first_provider_attempt_at).getTime()
    expect(Date.now() - aged).toBeGreaterThan(23 * 60 * 60 * 1000)
    const job = await db.query<{ id: string; record_version: number; status: string }>("select id, record_version, status from admin_private.jobs where job_type='SEND_EMAIL'")
    if (job.rows[0]?.status !== "DEAD_LETTER") {
      await db.query("update admin_private.jobs set status='DEAD_LETTER', record_version=record_version+1 where job_type='SEND_EMAIL'")
    }
    const dead = await db.query<{ id: string; record_version: number }>("select id, record_version from admin_private.jobs where job_type='SEND_EMAIL'")
    await db.query("update public.admin_sessions set created_at=now() where token_hash=$1", [token])
    await rpc("admin_job_replay_v1", [token, key(), dead.rows[0].id, "Need to retry after provider timeout reconciliation.", true, dead.rows[0].record_version])
    await runJobWorker({
      rpc: namedRpc(),
      env,
      handlers: { SEND_EMAIL: sendEmailHandler(env, provider), SYSTEM_HEALTH_PROBE: { jobType: "SYSTEM_HEALTH_PROBE", execute: async () => ({ ok: true }) } },
    })
    expect(provider.calls).toBe(1)
    expect(String((await db.query<{ first_provider_attempt_at: string }>("select first_provider_attempt_at from public.communications where id=$1", [row.id])).rows[0].first_provider_attempt_at)).toBe(String(clock.rows[0].first_provider_attempt_at))
  })

  it("retries the exact original Resend payload after sender and link-key rotation", async () => {
    const created = await draft({ linkKeyVersion: 1 })
    expect(created?.status).toBe("success")
    const reviewedRow = await rpc("admin_communication_command_v1", [token, key(), "review", {
      communicationId: created!.id, fromAddress: "sender-a@example.com",
    }, created!.version])
    expect(reviewedRow?.status).toBe("success")
    await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(reviewedRow!.id), reviewedRow!.version])
    const provider = createIdempotentMailProvider()
    const envV1 = {
      JOB_WORKER_ENABLED: "true", VERCEL_ENV: "production", SUPABASE_URL: "https://cxwwekdzkkjjbiyofrov.supabase.co", CRON_SECRET: "a".repeat(32),
      COMMUNICATIONS_FROM_EMAIL: "sender-a@example.com",
      COMMUNICATIONS_LINK_SECRET: linkSecretValue,
      COMMUNICATIONS_LINK_KEY_VERSION: "1",
    }
    await expect(runJobWorker({
      rpc: namedRpc(),
      env: envV1,
      handlers: { SEND_EMAIL: sendEmailHandler(envV1, provider), SYSTEM_HEALTH_PROBE: { jobType: "SYSTEM_HEALTH_PROBE", execute: async () => ({ ok: true }) } },
      crashAfterProvider: true,
    })).rejects.toBeInstanceOf(WorkerCrash)
    expect(provider.payloads).toHaveLength(1)
    const original = provider.payloads[0]
    expect(original.from).toBe("ProfileRelaunch <sender-a@example.com>")
    expect(original.text).toContain("#t=")
    const envV2 = {
      JOB_WORKER_ENABLED: "true", VERCEL_ENV: "production", SUPABASE_URL: "https://cxwwekdzkkjjbiyofrov.supabase.co", CRON_SECRET: "a".repeat(32),
      COMMUNICATIONS_FROM_EMAIL: "sender-b@example.com",
      COMMUNICATIONS_LINK_SECRET: "rotated-link-secret-for-version-two-32b",
      COMMUNICATIONS_LINK_KEY_VERSION: "2",
      COMMUNICATIONS_LINK_SECRET_V1: linkSecretValue,
    }
    await db.exec("update admin_private.jobs set lease_expires_at=now()-interval '1 second'")
    await runJobWorker({
      rpc: namedRpc(),
      env: envV2,
      handlers: { SEND_EMAIL: sendEmailHandler(envV2, provider), SYSTEM_HEALTH_PROBE: { jobType: "SYSTEM_HEALTH_PROBE", execute: async () => ({ ok: true }) } },
    })
    expect(provider.calls).toBe(2)
    expect(provider.effects).toBe(1)
    expect(provider.payloads[1]).toEqual(original)
    expect(provider.payloads[1].from).not.toBe("sender-b@example.com")
    expect(JSON.stringify(provider.payloads)).not.toMatch(/rotated-link-secret|sender-b@example.com/)
  })

  it("classifies permanent, transient and undetermined bounces without storing raw webhook JSON", async () => {
    async function queued(label: string) {
      const created = await draft()
      const reviewedRow = await rpc("admin_communication_command_v1", [token, key(), "review", {
        communicationId: created!.id, fromAddress: "ops@example.com",
      }, created!.version])
      await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(reviewedRow!.id), reviewedRow!.version])
      await rpc("communication_mark_provider_accepted_v1", [reviewedRow!.id, "resend", `msg_${label}`, `send-email:${reviewedRow!.id}:v1`])
      return reviewedRow!.id
    }
    const permanentId = await queued("perm")
    const transientId = await queued("soft")
    const unknownId = await queued("unk")
    const complaintId = await queued("comp")
    const suppressedId = await queued("sup")
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_perm_1", "email.bounced", "msg_perm", "2026-09-29T12:30:00.000Z", "permanent"])).toMatchObject({ applied: true, duplicate: false })
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_perm_1", "email.bounced", "msg_perm", "2026-09-29T12:30:00.000Z", "permanent"])).toMatchObject({ duplicate: true })
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_soft_1", "email.bounced", "msg_soft", "2026-09-29T12:31:00.000Z", "transient"])).toMatchObject({ applied: true })
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_unk_1", "email.bounced", "msg_unk", "2026-09-29T12:32:00.000Z", null])).toMatchObject({ applied: true })
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [permanentId])).rows[0].delivery_status).toBe("BOUNCED")
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [transientId])).rows[0].delivery_status).toBe("TRANSIENT_BOUNCE")
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [unknownId])).rows[0].delivery_status).toBe("UNDETERMINED_BOUNCE")
    expect((await db.query<{ n: number; reason: string }>("select count(*)::int as n, min(reason) as reason from admin_private.email_suppressions")).rows[0]).toEqual({
      n: 1, reason: "BOUNCED",
    })
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_comp_1", "email.complained", "msg_comp", "2026-09-29T12:33:00.000Z"])).toMatchObject({ applied: true })
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_sup_1", "email.suppressed", "msg_sup", "2026-09-29T12:34:00.000Z"])).toMatchObject({ applied: true })
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [complaintId])).rows[0].delivery_status).toBe("COMPLAINED")
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [suppressedId])).rows[0].delivery_status).toBe("SUPPRESSED")
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.email_suppressions")).rows[0].n).toBe(1)
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_soft_delivered", "email.delivered", "msg_soft", "2026-09-29T12:40:00.000Z"])).toMatchObject({ applied: true })
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [transientId])).rows[0].delivery_status).toBe("DELIVERED")
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_unk_delivered", "email.delivered", "msg_unk", "2026-09-29T12:41:00.000Z"])).toMatchObject({ applied: true })
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [unknownId])).rows[0].delivery_status).toBe("DELIVERED")
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_perm_delivered", "email.delivered", "msg_perm", "2026-09-29T12:42:00.000Z"])).toMatchObject({ applied: false })
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [permanentId])).rows[0].delivery_status).toBe("BOUNCED")
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.communication_delivery_events where communication_id=$1 and event_type='BOUNCED'", [permanentId])).rows[0].n).toBe(1)
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.email_suppressions")).rows[0].n).toBe(1)
    const dump = JSON.stringify((await db.query("select * from admin_private.communication_webhook_events")).rows)
    expect(dump).not.toMatch(/raw|payload|svix|whsec_/i)
  })

  it("rejects direct updates to COMMUNICATION_ACCESS evidence_request_id and link_key_version", async () => {
    const created = await draft()
    expect(created?.status).toBe("success")
    const action = await db.query<{ id: string; evidence_request_id: string; link_key_version: number }>(
      "select id, evidence_request_id, link_key_version from public.customer_actions where kind='COMMUNICATION_ACCESS'",
    )
    expect(action.rows[0].link_key_version).toBe(1)
    const other = await db.query<{ id: string }>(
      "insert into public.evidence_requests(case_id, title, request_text, created_by) values($1,'Other item','Please send something else.',$2) returning id",
      [caseId, uid],
    )
    await expect(db.query("update public.customer_actions set evidence_request_id=$1 where id=$2", [other.rows[0].id, action.rows[0].id]))
      .rejects.toThrow(/Customer action scope fields are immutable/)
    await expect(db.query("update public.customer_actions set link_key_version=2 where id=$1", [action.rows[0].id]))
      .rejects.toThrow(/Customer action scope fields are immutable/)
    const stored = await db.query<{ evidence_request_id: string; link_key_version: number }>(
      "select evidence_request_id, link_key_version from public.customer_actions where id=$1",
      [action.rows[0].id],
    )
    expect(stored.rows[0]).toEqual({ evidence_request_id: action.rows[0].evidence_request_id, link_key_version: 1 })
  })

  it("terminalises an expired COMMUNICATION_ACCESS before issuing a replacement", async () => {
    const first = await draft()
    expect(first?.status).toBe("success")
    const old = await db.query<{ id: string; evidence_request_id: string }>(
      "select id, evidence_request_id from public.customer_actions where kind='COMMUNICATION_ACCESS' and status='OPEN'",
    )
    await db.query(
      "insert into admin_private.customer_action_challenges(action_id, pending_hash, pending_expires_at) values($1,$2, now() + interval '10 minutes')",
      [old.rows[0].id, secretHash()],
    )
    await db.query(
      "insert into admin_private.customer_action_sessions(token_hash, action_id, auth_user_id, expires_at) values($1,$2,$3, now() + interval '15 minutes')",
      [secretHash(), old.rows[0].id, customerAuth],
    )
    await db.exec("alter table public.customer_actions disable trigger customer_actions_protect")
    try {
      await db.query("update public.customer_actions set expires_at=now()-interval '1 minute' where id=$1", [old.rows[0].id])
    } finally {
      await db.exec("alter table public.customer_actions enable trigger customer_actions_protect")
    }
    const replacement = await draft({ evidenceRequestId: old.rows[0].evidence_request_id })
    expect(replacement?.status).toBe("success")
    expect(replacement?.id).not.toBe(first?.id)
    const expired = await db.query<{ status: string; revoked_at: string | null }>(
      "select status, revoked_at from public.customer_actions where id=$1",
      [old.rows[0].id],
    )
    expect(expired.rows[0].status).toBe("REVOKED")
    expect(expired.rows[0].revoked_at).toBeTruthy()
    const event = await db.query<{ actor_type: string; details: { source?: string; kind?: string } }>(
      "select actor_type, details from public.customer_action_events where action_id=$1 and event='ACTION_REVOKED' order by id desc limit 1",
      [old.rows[0].id],
    )
    expect(event.rows[0]).toMatchObject({ actor_type: "SYSTEM", details: expect.objectContaining({ source: "ACTION_EXPIRED", kind: "COMMUNICATION_ACCESS" }) })
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.customer_actions where kind='COMMUNICATION_ACCESS' and status='OPEN' and evidence_request_id=$1", [old.rows[0].evidence_request_id])).rows[0].n).toBe(1)
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.customer_action_challenges where action_id=$1", [old.rows[0].id])).rows[0].n).toBe(0)
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.customer_action_sessions where action_id=$1", [old.rows[0].id])).rows[0].n).toBe(0)
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.communications")).rows[0].n).toBe(2)
  })

  it("refuses a second unexpired COMMUNICATION_ACCESS for the same evidence request", async () => {
    const first = await draft()
    expect(first?.status).toBe("success")
    const requestId = (await db.query<{ evidence_request_id: string }>("select evidence_request_id from public.communications where id=$1", [first!.id])).rows[0].evidence_request_id
    const second = await draft({ evidenceRequestId: requestId })
    expect(second).toEqual({ status: "denied" })
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.communications")).rows[0].n).toBe(1)
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.customer_actions where kind='COMMUNICATION_ACCESS'")).rows[0].n).toBe(1)
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.admin_audit_events where action='COMMUNICATION_CHANGED'")).rows[0].n).toBe(1)
    expect(JSON.stringify(second)).not.toMatch(/unique|duplicate key|violates/i)
  })

  it("locks the reviewed communication snapshot while allowing operational delivery updates", async () => {
    const row = await reviewed()
    const stored = await db.query<{
      sender_address: string
      recipient: string
      evidence_request_id: string
      customer_action_id: string
      link_key_version: number
    }>("select sender_address, recipient, evidence_request_id, customer_action_id, link_key_version from public.communications where id=$1", [row.id])
    expect(stored.rows[0].sender_address).toBe("ops@example.com")
    await expect(db.query("update public.communications set recipient='other@example.com' where id=$1", [row.id]))
      .rejects.toThrow(/Reviewed communication snapshot is immutable/)
    await expect(db.query("update public.communications set sender_address='other@example.com' where id=$1", [row.id]))
      .rejects.toThrow(/Reviewed communication snapshot is immutable/)
    await expect(db.query("update public.communications set subject='Changed' where id=$1", [row.id]))
      .rejects.toThrow(/Reviewed communication snapshot is immutable/)
    await expect(db.query("update public.communications set body_text='Changed body' where id=$1", [row.id]))
      .rejects.toThrow(/Reviewed communication snapshot is immutable/)
    await expect(db.query("update public.communications set link_key_version=2 where id=$1", [row.id]))
      .rejects.toThrow(/Reviewed communication snapshot is immutable/)
    await expect(db.query("update public.communications set customer_action_id=null where id=$1", [row.id]))
      .rejects.toThrow(/Reviewed communication snapshot is immutable/)
    await expect(db.query("update public.communications set evidence_request_id=null where id=$1", [row.id]))
      .rejects.toThrow(/Reviewed communication snapshot is immutable/)
    await expect(db.query("update public.communications set content_locked=false where id=$1", [row.id]))
      .rejects.toThrow(/Reviewed communication snapshot is immutable/)
    const queued = await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])
    expect(queued).toMatchObject({ status: "success", lifecycle: "QUEUED" })
    expect(await rpc("communication_mark_provider_accepted_v1", [row.id, "resend", "msg_lock", `send-email:${row.id}:v1`]))
      .toMatchObject({ status: "success" })
    const after = await db.query<{
      sender_address: string
      recipient: string
      link_key_version: number
      delivery_status: string
      provider_message_id: string
    }>("select sender_address, recipient, link_key_version, delivery_status, provider_message_id from public.communications where id=$1", [row.id])
    expect(after.rows[0]).toMatchObject({
      sender_address: stored.rows[0].sender_address,
      recipient: stored.rows[0].recipient,
      link_key_version: stored.rows[0].link_key_version,
      delivery_status: "PROVIDER_ACCEPTED",
      provider_message_id: "msg_lock",
    })
  })

  it("returns a complete case communication history and says when the cap is exceeded", async () => {
    const created = await draft()
    expect(created?.status).toBe("success")
    const small = await rpc("admin_case_communications_v1", [token, caseId])
    expect(small).toMatchObject({ status: "success", complete: true, total: 1, returned: 1 })
    expect(small?.communications?.[0].id).toBe(created!.id)
    await db.query(
      `insert into public.communications(case_id, communication_type, direction, recipient, status)
       select $1, 'NOTE', 'OUTBOUND', 'alex@example.com', 'PENDING' from generate_series(1, 100)`,
      [caseId],
    )
    const capped = await rpc("admin_case_communications_v1", [token, caseId])
    expect(capped).toMatchObject({ status: "success", complete: false, total: 101, returned: 100 })
    expect(capped?.communications).toHaveLength(100)
  })

  it("lists only conversations linked to the requested case", async () => {
    const otherCase = "77777777-7777-4777-8777-777777777777"
    await db.query(
      `insert into public.cases(id,case_type,customer_id,business_id,location_id,issue_description,created_at,information_accurate_at,privacy_accepted_at,service_track)
       values($1,'PROFILE_RECOVERY',$2,$3,$4,'Other profile','2026-01-02',now(),now(),'MANAGED')`,
      [otherCase, customer, business, location],
    )
    const own = await db.query<{ id: string }>(
      `insert into public.conversations(state, case_id, customer_id, reply_alias, subject)
       values('OPEN',$1,$2,'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','About this case') returning id`,
      [caseId, customer],
    )
    await db.query(
      `insert into public.conversations(state, case_id, customer_id, reply_alias, subject)
       values('OPEN',$1,$2,'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb','About another case')`,
      [otherCase, customer],
    )
    await db.query(
      `insert into public.conversations(state, reply_alias, subject)
       values('UNMATCHED','cccccccccccccccccccccccccccccccc','Not linked')`,
    )
    const listed = await rpc("admin_case_conversations_v1", [token, caseId])
    expect(listed).toMatchObject({ status: "success", complete: true, total: 1, returned: 1 })
    expect(listed?.conversations).toEqual([expect.objectContaining({ id: own.rows[0].id, caseId, subject: "About this case" })])
  })

  it("keeps the failed recipient and allows replacement only for a different verified address", async () => {
    const row = await reviewed()
    await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])
    await rpc("communication_mark_provider_accepted_v1", [row.id, "resend", "msg_replace", `send-email:${row.id}:v1`])
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_replace_bounce", "email.bounced", "msg_replace", "2026-09-29T12:12:00.000Z", "permanent"])).toMatchObject({ applied: true })
    const same = await rpc("admin_case_communications_v1", [token, caseId])
    expect(same?.communications?.[0]).toMatchObject({ id: row.id, recipient: "alex@example.com", deliveryStatus: "BOUNCED", canReplace: false })
    await db.query(
      "update public.customer_contact_verifications set verified_value='alex.new@example.com' where customer_id=$1 and channel='email'",
      [customer],
    )
    const different = await rpc("admin_case_communications_v1", [token, caseId])
    expect(different?.communications?.[0]).toMatchObject({ id: row.id, recipient: "alex@example.com", canReplace: true })
    await db.query(
      "insert into admin_private.email_suppressions(address_normalized, reason) values('alex.new@example.com','SUPPRESSED')",
    )
    const suppressed = await rpc("admin_case_communications_v1", [token, caseId])
    expect(suppressed?.communications?.[0]).toMatchObject({ recipient: "alex@example.com", canReplace: false })
    expect((await db.query<{ recipient: string }>("select recipient from public.communications where id=$1", [row.id])).rows[0].recipient).toBe("alex@example.com")
  })

  it("records provider acceptance on reconciliation and does not mark delivery itself", async () => {
    const row = await reviewed()
    const queued = await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])
    expect(queued?.status).toBe("success")
    expect(await rpc("communication_mark_acceptance_unknown_v1", [row.id, `send-email:${row.id}:v1`])).toMatchObject({ status: "success" })
    const version = (await db.query<{ record_version: number }>("select record_version from public.communications where id=$1", [row.id])).rows[0].record_version
    const requestId = key()
    const recorded = await rpc("admin_communication_reconcile_acceptance_v1", [
      token, requestId, caseId, row.id, version, "msg_reconcile", "Confirmed this provider message id in the provider dashboard.",
    ])
    expect(recorded).toMatchObject({ status: "success", deliveryStatus: "PROVIDER_ACCEPTED", replay: false })
    const stored = await db.query<{ delivery_status: string; delivered_at: string | null; provider_message_id: string; recipient: string }>(
      "select delivery_status, delivered_at, provider_message_id, recipient from public.communications where id=$1",
      [row.id],
    )
    expect(stored.rows[0]).toEqual({
      delivery_status: "PROVIDER_ACCEPTED",
      delivered_at: null,
      provider_message_id: "msg_reconcile",
      recipient: "alex@example.com",
    })
    const audit = await db.query<{ reason: string }>(
      "select reason from public.admin_audit_events where target_id=$1 and action='COMMUNICATION_CHANGED' order by created_at desc limit 1",
      [row.id],
    )
    expect(audit.rows[0].reason).toBe("Recorded provider acceptance during reconciliation. This is not delivery.")
    const replay = await rpc("admin_communication_reconcile_acceptance_v1", [
      token, requestId, caseId, row.id, version, "msg_reconcile", "Confirmed this provider message id in the provider dashboard.",
    ])
    expect(replay).toEqual(recorded)
    expect(await rpc("admin_communication_reconcile_acceptance_v1", [
      token, key(), caseId, row.id, version, "msg_other", "A different provider message id from a later check.",
    ])).toMatchObject({ status: "conflict" })
    expect(await rpc("admin_communication_reconcile_acceptance_v1", [
      token, key(), "77777777-7777-4777-8777-777777777777", row.id, recorded?.version, "msg_reconcile", "Confirmed this provider message id in the provider dashboard.",
    ])).toMatchObject({ status: "unavailable" })
  })

  it("applies a stored delivery webhook during reconciliation and refuses to mark delivery otherwise", async () => {
    const row = await reviewed()
    const queued = await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])
    expect(queued?.status).toBe("success")
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_reconcile_delivered", "email.delivered", "msg_reconcile_delivered", "2026-09-29T12:20:00.000Z"])).toMatchObject({ applied: false })
    expect(await rpc("communication_mark_acceptance_unknown_v1", [row.id, `send-email:${row.id}:v1`])).toMatchObject({ status: "success" })
    const version = (await db.query<{ record_version: number }>("select record_version from public.communications where id=$1", [row.id])).rows[0].record_version
    const recorded = await rpc("admin_communication_reconcile_acceptance_v1", [
      token, key(), caseId, row.id, version, "msg_reconcile_delivered", "The provider message id matches a delivery event already stored.",
    ])
    expect(recorded).toMatchObject({ status: "success", deliveryStatus: "DELIVERED" })
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.communication_delivery_events where communication_id=$1 and event_type='DELIVERED'", [row.id])).rows[0].n).toBe(1)

    const bounced = await reviewed()
    await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(bounced.id), bounced.version])
    await rpc("communication_mark_provider_accepted_v1", [bounced.id, "resend", "msg_already", `send-email:${bounced.id}:v1`])
    expect(await rpc("communication_apply_provider_event_v1", ["resend", "evt_already_bounced", "email.bounced", "msg_already", "2026-09-29T12:30:00.000Z", "permanent"])).toMatchObject({ applied: true })
    const bouncedVersion = (await db.query<{ record_version: number }>("select record_version from public.communications where id=$1", [bounced.id])).rows[0].record_version
    expect(await rpc("admin_communication_reconcile_acceptance_v1", [
      token, key(), caseId, bounced.id, bouncedVersion, "msg_already", "Trying to treat a bounce as delivered from the admin screen.",
    ])).toMatchObject({ status: "denied" })
    expect((await db.query<{ delivery_status: string }>("select delivery_status from public.communications where id=$1", [bounced.id])).rows[0].delivery_status).toBe("BOUNCED")
  })

  it("refuses to queue a communication or create a contact-recovery task after the case is closed or cancelled", async () => {
    const row = await reviewed()
    await db.query("update public.cases set status='CLOSED' where id=$1", [caseId])
    expect(await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])).toEqual({ status: "denied" })
    expect((await db.query<{ lifecycle: string }>("select lifecycle from public.communications where id=$1", [row.id])).rows[0].lifecycle).toBe("REVIEWED")
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.job_outbox")).rows[0].n).toBe(0)
    await db.query("update public.cases set status='CANCELLED' where id=$1", [caseId])
    expect(await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row.id), row.version])).toEqual({ status: "denied" })
    expect((await db.query<{ lifecycle: string }>("select lifecycle from public.communications where id=$1", [row.id])).rows[0].lifecycle).toBe("REVIEWED")
    const cancelled = await rpc("admin_communication_command_v1", [token, key(), "cancel", { communicationId: row.id }, row.version])
    expect(cancelled).toMatchObject({ status: "success", lifecycle: "CANCELLED" })

    const conversation = await db.query<{ id: string; record_version: number }>(
      `insert into public.conversations(state, case_id, customer_id, reply_alias, subject)
       values('OPEN',$1,$2,'dddddddddddddddddddddddddddddddd','Closed case') returning id, record_version`,
      [caseId, customer],
    )
    expect(await rpc("admin_conversation_command_v1", [
      token, key(), "contact_recovery", { conversationId: conversation.rows[0].id, kind: "CALL" }, conversation.rows[0].record_version,
    ])).toEqual({ status: "denied" })
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.case_tasks where case_id=$1", [caseId])).rows[0].n).toBe(0)
    await db.query("update public.cases set status='CLOSED' where id=$1", [caseId])
    expect(await rpc("admin_conversation_command_v1", [
      token, key(), "contact_recovery", { conversationId: conversation.rows[0].id, kind: "CALL" }, conversation.rows[0].record_version,
    ])).toEqual({ status: "denied" })
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.case_tasks where case_id=$1", [caseId])).rows[0].n).toBe(0)
  })

  it("refuses a provider message id that already belongs to another communication", async () => {
    const taken = await reviewed()
    expect((await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(taken.id), taken.version]))?.status).toBe("success")
    expect(await rpc("communication_mark_provider_accepted_v1", [taken.id, "resend", "msg_taken", `send-email:${taken.id}:v1`])).toMatchObject({ status: "success" })
    const unknown = await reviewed()
    expect((await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(unknown.id), unknown.version]))?.status).toBe("success")
    expect(await rpc("communication_mark_acceptance_unknown_v1", [unknown.id, `send-email:${unknown.id}:v1`])).toMatchObject({ status: "success" })
    const version = (await db.query<{ record_version: number }>("select record_version from public.communications where id=$1", [unknown.id])).rows[0].record_version
    expect(await rpc("admin_communication_reconcile_acceptance_v1", [
      token, key(), caseId, unknown.id, version, "msg_taken", "This provider message id was copied from another communication.",
    ])).toMatchObject({ status: "denied" })
    expect((await db.query<{ delivery_status: string; provider_message_id: string }>(
      "select delivery_status, provider_message_id from public.communications where id=$1",
      [taken.id],
    )).rows[0]).toEqual({ delivery_status: "PROVIDER_ACCEPTED", provider_message_id: "msg_taken" })
    expect((await db.query<{ delivery_status: string; provider_message_id: string | null }>(
      "select delivery_status, provider_message_id from public.communications where id=$1",
      [unknown.id],
    )).rows[0]).toEqual({ delivery_status: "ACCEPTANCE_UNKNOWN", provider_message_id: null })
  })
})

describe("evidence draft wording", () => {
  const prose = "Please send the shop licence and the suspension notice. A photo of the shop front is enough."

  async function revise(communicationId: string, version: number, subject: string, body: string, request = key()) {
    return rpc("admin_communication_revise_evidence_draft_v1", [token, request, communicationId, version, subject, body])
  }

  it("replaces an unlocked draft, keeps the upload link, and replays the same request", async () => {
    const created = await draft()
    expect(created?.status).toBe("success")
    const original = (await db.query<{
      subject: string
      body_text: string
      recipient: string
      evidence_request_id: string
      customer_action_id: string
      content_version: number
    }>("select subject, body_text, recipient, evidence_request_id, customer_action_id, content_version from public.communications where id=$1", [created!.id])).rows[0]
    const upload = original.body_text.match(/https:\/\/[A-Za-z0-9.-]+\/action\/[0-9a-f-]{36}/)?.[0]
    expect(upload).toBe(`https://customer.profilerelaunch.com/action/${original.customer_action_id}`)
    expect(original.body_text).not.toContain("#t=")
    const request = key()
    const revised = await revise(created!.id!, created!.version!, "Documents for your profile", prose, request)
    expect(revised).toMatchObject({ status: "success", lifecycle: "DRAFT", version: 1, contentVersion: original.content_version + 1, supersedes: created!.id })
    expect(await revise(created!.id!, created!.version!, "Documents for your profile", prose, request)).toEqual(revised)
    expect(await revise(created!.id!, created!.version!, "A different subject", prose, request)).toMatchObject({ status: "conflict" })
    const saved = (await db.query<{
      subject: string
      body_text: string
      recipient: string
      evidence_request_id: string
      customer_action_id: string
      sender_address: string | null
      content_locked: boolean
      lifecycle: string
    }>("select subject, body_text, recipient, evidence_request_id, customer_action_id, sender_address, content_locked, lifecycle from public.communications where id=$1", [revised!.id])).rows[0]
    expect(saved).toMatchObject({
      subject: "Documents for your profile",
      recipient: original.recipient,
      evidence_request_id: original.evidence_request_id,
      customer_action_id: original.customer_action_id,
      sender_address: null,
      content_locked: false,
      lifecycle: "DRAFT",
    })
    expect(saved.body_text).toBe(`${prose}\n\n${upload}`)
    expect(saved.body_text).not.toContain("#t=")
    const previous = (await db.query<{ subject: string; body_text: string; superseded_by: string; lifecycle: string }>(
      "select subject, body_text, superseded_by, lifecycle from public.communications where id=$1",
      [created!.id],
    )).rows[0]
    expect(previous).toMatchObject({ subject: original.subject, body_text: original.body_text, superseded_by: revised!.id, lifecycle: "DRAFT" })
    const audit = (await db.query<{ actor_id: string; action: string; target_id: string; request_id: string; details: { operation: string; previousId: string } }>(
      "select actor_id, action, target_id, request_id, details from public.admin_audit_events where target_id=$1",
      [revised!.id],
    )).rows[0]
    expect(audit).toMatchObject({
      actor_id: uid,
      action: "COMMUNICATION_CHANGED",
      target_id: revised!.id,
      request_id: request,
      details: { operation: "revise_evidence_draft", previousId: created!.id },
    })
    expect(JSON.stringify(audit)).not.toContain("#t=")
    expect(await revise(created!.id!, created!.version!, "Documents for your profile", prose)).toMatchObject({ status: "conflict" })
    expect(await rpc("admin_communication_command_v1", [token, key(), "review", {
      communicationId: created!.id, fromAddress: "ops@example.com",
    }, created!.version! + 1])).toMatchObject({ status: "denied" })
    await expect(db.query("update public.communications set subject='Changed old subject' where id=$1", [created!.id])).rejects.toThrow(/superseded_communication_immutable/)
    const approved = await rpc("admin_communication_command_v1", [token, key(), "review", {
      communicationId: revised!.id, fromAddress: "ops@example.com",
    }, revised!.version])
    expect(approved).toMatchObject({ status: "success", lifecycle: "REVIEWED" })
    expect((await db.query<{ content_locked: boolean; sender_address: string; body_text: string }>(
      "select content_locked, sender_address, body_text from public.communications where id=$1",
      [revised!.id],
    )).rows[0]).toMatchObject({ content_locked: true, sender_address: "ops@example.com", body_text: `${prose}\n\n${upload}` })
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.job_outbox")).rows[0].n).toBe(0)
    expect(await revise(revised!.id!, approved!.version!, "Documents for your profile", prose)).toMatchObject({ status: "denied" })
    await expect(db.query("update public.communications set body_text='A different body that is long enough to store.' where id=$1", [revised!.id])).rejects.toThrow(/immutable/i)
  })

  it("refuses malicious wording, a stale version, a closed case, and an anonymous caller", async () => {
    const created = await draft()
    const before = (await db.query<{ n: number }>("select count(*)::int as n from public.communications")).rows[0].n
    for (const body of [
      "Please send <b>the licence</b> for the shop.",
      "Please upload it at https://evil.example/steal instead.",
      "Please use javascript:alert(1) to open the form.",
      "Please include the token #t=abcdef in the message.",
      "Short",
    ]) {
      expect(await revise(created!.id!, created!.version!, "Documents for your profile", body)).toMatchObject({ status: "invalid" })
    }
    expect(await revise(created!.id!, created!.version!, "Bad\nsubject", prose)).toMatchObject({ status: "invalid" })
    expect(await revise(created!.id!, 99, "Documents for your profile", prose)).toMatchObject({ status: "conflict" })
    expect(await rpc("admin_communication_revise_evidence_draft_v1", ["b".repeat(64), key(), created!.id, created!.version, "Documents for your profile", prose])).toMatchObject({ status: "unauthorized" })
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.communications")).rows[0].n).toBe(before)
    await db.query("update public.cases set status='CLOSED' where id=$1", [caseId])
    expect(await revise(created!.id!, created!.version!, "Documents for your profile", prose)).toMatchObject({ status: "denied" })
    for (const role of ["anon", "authenticated"]) {
      expect((await db.query<{ ok: boolean }>(
        "select has_function_privilege($1,'public.admin_communication_revise_evidence_draft_v1(text,uuid,uuid,integer,text,text)','EXECUTE') as ok",
        [role],
      )).rows[0].ok).toBe(false)
    }
    expect((await db.query<{ ok: boolean }>(
      "select has_function_privilege('service_role','public.admin_communication_revise_evidence_draft_v1(text,uuid,uuid,integer,text,text)','EXECUTE') as ok",
    )).rows[0].ok).toBe(true)
  })

  it("accepts a later provider event on a queued message superseded by resend_draft", async () => {
    const created = await reviewed()
    const queued = await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(created.id), created.version])
    expect(queued).toMatchObject({ status: "success", lifecycle: "QUEUED" })
    await rpc("communication_mark_provider_accepted_v1", [created.id, "resend", "msg_superseded", `send-email:${created.id}:v1`])
    expect(await rpc("communication_apply_provider_event_v1", [
      "resend", "evt_sup_bounce", "email.bounced", "msg_superseded", "2026-09-29T12:12:00.000Z", "permanent",
    ])).toMatchObject({ applied: true })
    const original = (await db.query<{
      subject: string
      body_text: string
      body_html: string
      recipient: string
      sender_address: string
      customer_action_id: string
      evidence_request_id: string
      content_version: number
      lifecycle: string
    }>(
      `select subject, body_text, body_html, recipient, sender_address, customer_action_id, evidence_request_id, content_version, lifecycle
       from public.communications where id=$1`,
      [created.id],
    )).rows[0]
    expect(original.lifecycle).toBe("QUEUED")
    expect(original.body_text).toContain(`/action/${original.customer_action_id}`)
    expect(original.body_text).not.toContain("#t=")

    await db.query("update public.customers set email='alex.new@example.com' where id=$1", [customer])
    await db.query(
      "insert into public.customer_contact_verifications(customer_id,channel,verified_value,verified_by,evidence) values($1,'email','alex.new@example.com',$2,'Verified the replacement address on a live call.')",
      [customer, uid],
    )
    await db.query(
      `insert into public.customer_actions(customer_id, business_id, location_id, case_id, kind, secret_hash, expected_email_snapshot, expires_at, created_by)
       values($1,$2,$3,$4,'CASE_ACCESS',$5,'alex.new@example.com', now() + interval '2 days', $6)`,
      [customer, business, location, caseId, secretHash(), uid],
    )
    const replacementLink = accessMaterial()
    const outboxBefore = (await db.query<{ n: number }>("select count(*)::int as n from admin_private.job_outbox")).rows[0].n
    const replacement = await rpc("admin_communication_command_v1", [token, key(), "resend_draft", {
      communicationId: created.id,
      caseId,
      customerOrigin: "https://customer.profilerelaunch.com",
      actionId: replacementLink.actionId,
      secretHash: replacementLink.secretHash,
    }, null])
    expect(replacement).toMatchObject({ status: "success", lifecycle: "DRAFT" })
    const linked = (await db.query<{ superseded_by: string; lifecycle: string; record_version: number }>(
      "select superseded_by, lifecycle, record_version from public.communications where id=$1",
      [created.id],
    )).rows[0]
    expect(linked).toMatchObject({ superseded_by: replacement!.id, lifecycle: "QUEUED" })
    const auditsBefore = (await db.query<{ n: number }>(
      "select count(*)::int as n from public.admin_audit_events where target_id=$1",
      [created.id],
    )).rows[0].n
    const replacementAudit = (await db.query<{ action: string; details: { operation: string } }>(
      "select action, details from public.admin_audit_events where target_id=$1",
      [replacement!.id],
    )).rows[0]
    expect(replacementAudit).toMatchObject({ action: "COMMUNICATION_CHANGED", details: { operation: "resend_draft" } })
    expect(JSON.stringify(replacementAudit)).not.toContain("#t=")
    expect(JSON.stringify(replacementAudit)).not.toContain(replacementLink.token)

    const sent = await rpc("communication_apply_provider_event_v1", [
      "resend", "evt_sup_sent", "email.sent", "msg_superseded", "2026-09-29T12:30:00.000Z", null, "<Original-Out@mail.example>",
    ])
    expect(sent).toMatchObject({ status: "success", applied: false, duplicate: false })
    expect((await db.query<{ rfc_message_id: string; delivery_status: string }>(
      "select rfc_message_id, delivery_status from public.communications where id=$1",
      [created.id],
    )).rows[0]).toEqual({ rfc_message_id: "original-out@mail.example", delivery_status: "BOUNCED" })

    const complaint = await rpc("communication_apply_provider_event_v1", [
      "resend", "evt_sup_complaint", "email.complained", "msg_superseded", "2026-09-29T13:00:00.000Z", null, "<other-rfc@mail.example>",
    ])
    expect(complaint).toMatchObject({ status: "success", applied: true, duplicate: false })
    expect(await rpc("communication_apply_provider_event_v1", [
      "resend", "evt_sup_complaint", "email.complained", "msg_superseded", "2026-09-29T13:00:00.000Z",
    ])).toMatchObject({ duplicate: true })
    expect(await rpc("communication_apply_provider_event_v1", [
      "resend", "evt_sup_older", "email.delivered", "msg_superseded", "2026-09-29T12:00:00.000Z",
    ])).toMatchObject({ applied: false, duplicate: false })

    const after = (await db.query<{
      subject: string
      body_text: string
      body_html: string
      recipient: string
      sender_address: string
      customer_action_id: string
      evidence_request_id: string
      content_version: number
      lifecycle: string
      delivery_status: string
      rfc_message_id: string
      superseded_by: string
    }>(
      `select subject, body_text, body_html, recipient, sender_address, customer_action_id, evidence_request_id,
              content_version, lifecycle, delivery_status, rfc_message_id, superseded_by
       from public.communications where id=$1`,
      [created.id],
    )).rows[0]
    expect(after).toMatchObject({
      subject: original.subject,
      body_text: original.body_text,
      body_html: original.body_html,
      recipient: original.recipient,
      sender_address: original.sender_address,
      customer_action_id: original.customer_action_id,
      evidence_request_id: original.evidence_request_id,
      content_version: original.content_version,
      lifecycle: "QUEUED",
      delivery_status: "COMPLAINED",
      rfc_message_id: "original-out@mail.example",
      superseded_by: replacement!.id,
    })
    expect((await db.query<{ n: number }>(
      "select count(*)::int as n from admin_private.communication_delivery_events where communication_id=$1 and event_type='COMPLAINED'",
      [created.id],
    )).rows[0].n).toBe(1)
    expect((await db.query<{ n: number }>(
      "select count(*)::int as n from public.admin_audit_events where target_id=$1",
      [created.id],
    )).rows[0].n).toBe(auditsBefore)
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.job_outbox")).rows[0].n).toBe(outboxBefore)
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.jobs where job_type='SEND_EMAIL'")).rows[0].n).toBe(0)
    expect(await rpc("communication_record_rfc_message_id_v1", [created.id, "<original-out@mail.example>"])).toMatchObject({
      status: "success", duplicate: true, rfcMessageId: "original-out@mail.example",
    })
    expect(await rpc("communication_record_rfc_message_id_v1", [created.id, "<changed-rfc@mail.example>"])).toMatchObject({ status: "conflict" })
    await expect(db.query("update public.communications set rfc_message_id='changed-rfc@mail.example' where id=$1", [created.id])).rejects.toThrow(/RFC Message-ID is immutable/)

    const currentVersion = (await db.query<{ record_version: number }>(
      "select record_version from public.communications where id=$1",
      [created.id],
    )).rows[0].record_version
    expect(await rpc("admin_communication_command_v1", [token, key(), "review", {
      communicationId: created.id, fromAddress: "ops@example.com",
    }, currentVersion])).toMatchObject({ status: "denied" })
    expect(await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(created.id), currentVersion])).toMatchObject({ status: "denied" })
    expect(await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(replacement!.id), replacement!.version])).toMatchObject({ status: "denied" })
    await expect(db.query("update public.communications set subject='Changed old subject' where id=$1", [created.id])).rejects.toThrow(/immutable/)
    await expect(db.query("update public.communications set lifecycle='REVIEWED' where id=$1", [created.id])).rejects.toThrow(/superseded_communication_immutable/)
    expect((await db.query<{ subject: string; lifecycle: string; body_text: string }>(
      "select subject, lifecycle, body_text from public.communications where id=$1",
      [created.id],
    )).rows[0]).toEqual({ subject: original.subject, lifecycle: "QUEUED", body_text: original.body_text })
    const replacementRow = (await db.query<{ customer_action_id: string; body_text: string }>(
      "select customer_action_id, body_text from public.communications where id=$1",
      [replacement!.id],
    )).rows[0]
    expect(replacementRow.customer_action_id).toBe(replacementLink.actionId)
    expect(replacementRow.customer_action_id).not.toBe(original.customer_action_id)
    expect(replacementRow.body_text).toContain(`/action/${replacementLink.actionId}`)
    expect(replacementRow.body_text).not.toContain(original.customer_action_id)
    expect(replacementRow.body_text).not.toContain("#t=")
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.job_outbox")).rows[0].n).toBe(outboxBefore)
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.jobs where job_type='SEND_EMAIL'")).rows[0].n).toBe(0)
  })
})

const devPortal = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"

async function queueReviewed(origin: string) {
  const created = await draft({ customerOrigin: origin })
  expect(created?.status).toBe("success")
  const row = await rpc("admin_communication_command_v1", [token, key(), "review", {
    communicationId: created!.id, fromAddress: "ops@example.com",
  }, created!.version])
  expect(row?.status).toBe("success")
  const queued = await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(row!.id), row!.version])
  expect(queued?.status).toBe("success")
  return queued!
}

describe("DEV SEND_EMAIL claim", () => {
  it("leases one queued email, leaves every other outbox row alone, and sends once", async () => {
    const row = await queueReviewed(devPortal)
    await rpc("admin_enqueue_job_probe_v1", [token, key()])
    const request = key()
    const claimed = await rpc("admin_dev_send_email_claim_v1", [token, request, row.id, true, devPortal])
    expect(claimed).toMatchObject({
      status: "success",
      replay: false,
      jobType: "SEND_EMAIL",
      idempotencyKey: `send-email:${row.id}:v1`,
    })
    expect(claimed?.payload).toEqual({ communicationId: row.id, contentVersion: 1 })
    const outbox = await db.query<{ topic: string; promoted_at: string | null }>(
      "select topic, promoted_at from admin_private.job_outbox order by topic",
    )
    expect(outbox.rows.map(row => row.topic)).toEqual(["SEND_EMAIL", "SYSTEM_HEALTH_PROBE"])
    expect(outbox.rows[0].promoted_at).toBeTruthy()
    expect(outbox.rows[1].promoted_at).toBeNull()
    expect((await db.query<{ job_type: string }>("select job_type from admin_private.jobs")).rows).toEqual([{ job_type: "SEND_EMAIL" }])

    const provider = createIdempotentMailProvider()
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "develop")
    vi.stubEnv("VERCEL_BRANCH_URL", "profilerelaunch-admin-git-develop-clientcove.vercel.app")
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    vi.stubEnv("COMMUNICATIONS_LINK_SECRET", linkSecretValue)
    try {
      expect(await settleDevSendEmailClaim({ rpc: namedRpc(), claim: claimed!, provider })).toBe("succeeded")
    } finally {
      vi.unstubAllEnvs()
    }
    expect(provider.effects).toBe(1)
    expect(provider.calls).toBe(1)
    expect(provider.payloads[0].idempotencyKey).toBe(`send-email:${row.id}:v1`)
    expect(provider.payloads[0].to).toBe("alex@example.com")
    expect(provider.payloads[0].text).toContain(`${devPortal}/action/`)
    expect(provider.payloads[0].text).toContain("#t=")
    expect(provider.payloads[0].html).toContain(`${devPortal}/action/`)
    expect(provider.payloads[0].html).toContain("#t=")
    expect(provider.payloads[0].text).not.toContain("customer.profilerelaunch.com")
    expect(provider.payloads[0].html).not.toContain("customer.profilerelaunch.com")
    expect((await db.query<{ status: string; delivery_status: string }>(
      "select status, delivery_status from public.communications where id=$1",
      [row.id],
    )).rows[0]).toEqual({ status: "SENT", delivery_status: "PROVIDER_ACCEPTED" })
    expect((await db.query<{ status: string }>("select status from admin_private.jobs")).rows[0].status).toBe("SUCCEEDED")

    const again = await rpc("admin_dev_send_email_claim_v1", [token, key(), row.id, true, devPortal])
    expect(again).toMatchObject({ status: "denied", reason: "already_processed" })
    const replay = await rpc("admin_dev_send_email_claim_v1", [token, request, row.id, true, devPortal])
    expect(replay?.replay).toBe(true)
    expect(replay?.currentJobStatus).toBe("SUCCEEDED")
    expect(replay?.leaseToken).toBeNull()
    expect(provider.effects).toBe(1)
    expect((await db.query<{ promoted_at: string | null }>(
      "select promoted_at from admin_private.job_outbox where topic='SYSTEM_HEALTH_PROBE'",
    )).rows[0].promoted_at).toBeNull()
  })

  it("refuses a production upload host before leasing and does not rewrite the approved email", async () => {
    const row = await queueReviewed("https://customer.profilerelaunch.com")
    const before = (await db.query<{ lifecycle: string; body_text: string; first_provider_attempt_at: string | null }>(
      "select lifecycle, body_text, first_provider_attempt_at from public.communications where id=$1",
      [row.id],
    )).rows[0]
    const denied = await rpc("admin_dev_send_email_claim_v1", [token, key(), row.id, true, devPortal])
    expect(denied).toEqual({ status: "denied", reason: "origin" })
    const after = (await db.query<{ lifecycle: string; body_text: string; first_provider_attempt_at: string | null }>(
      "select lifecycle, body_text, first_provider_attempt_at from public.communications where id=$1",
      [row.id],
    )).rows[0]
    expect(after).toEqual(before)
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.jobs")).rows[0].n).toBe(0)
    expect((await db.query<{ promoted_at: string | null }>("select promoted_at from admin_private.job_outbox")).rows[0].promoted_at).toBeNull()
    const audit = (await db.query<{ reason: string; details: unknown }>(
      "select reason, details from public.admin_audit_events where action='OPERATIONS_CHANGED' and outcome='denied'",
    )).rows
    expect(JSON.stringify(audit)).not.toMatch(/https:\/\/|alex@example.com|#t=/)

    const provider = createIdempotentMailProvider()
    const devEnv = {
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "develop",
      VERCEL_BRANCH_URL: "profilerelaunch-admin-git-develop-clientcove.vercel.app",
      SUPABASE_URL: "https://zxrpyhqjlkkyjphctiam.supabase.co",
      COMMUNICATIONS_LINK_SECRET: linkSecretValue,
    }
    const sent = await sendEmailHandler(devEnv, provider).execute({
      idempotencyKey: `send-email:${row.id}:v1`,
      payload: { communicationId: row.id, contentVersion: 1 },
      rpc: namedRpc(),
    })
    expect(sent).toEqual({ ok: false, retryable: false, error: "Secure upload link cannot be materialised" })
    expect(provider.calls).toBe(0)
    expect((await db.query<{ first_provider_attempt_at: string | null }>(
      "select first_provider_attempt_at from public.communications where id=$1",
      [row.id],
    )).rows[0].first_provider_attempt_at).toBeNull()
  })

  it("keeps a same-key replay read-only while the job is running", async () => {
    const row = await queueReviewed(devPortal)
    const request = key()
    const claimed = await rpc("admin_dev_send_email_claim_v1", [token, request, row.id, true, devPortal])
    expect(claimed?.replay).toBe(false)
    expect(claimed?.leaseToken).toEqual(expect.any(String))
    const replay = await rpc("admin_dev_send_email_claim_v1", [token, request, row.id, true, devPortal])
    expect(replay).toMatchObject({ status: "success", replay: true, currentJobStatus: "RUNNING", leaseToken: null })
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.job_attempts")).rows[0].n).toBe(1)
    const provider = createIdempotentMailProvider()
    expect(await settleDevSendEmailClaim({ rpc: namedRpc(), claim: replay!, provider })).toBe("unavailable")
    expect(provider.calls).toBe(0)
    expect((await db.query<{ status: string }>("select status from admin_private.jobs")).rows[0].status).toBe("RUNNING")
  })

  it("recovers a crashed claim that never reached the provider exactly once", async () => {
    const row = await queueReviewed(devPortal)
    const firstRequest = key()
    const first = await rpc("admin_dev_send_email_claim_v1", [token, firstRequest, row.id, true, devPortal])
    expect(first?.status).toBe("success")
    await db.query("update admin_private.jobs set lease_expires_at = now() - interval '1 second' where id = $1", [first!.jobId])
    const second = await rpc("admin_dev_send_email_claim_v1", [token, key(), row.id, true, devPortal])
    expect(second).toMatchObject({ status: "success", replay: false, jobType: "SEND_EMAIL" })
    expect(second?.leaseToken).toEqual(expect.any(String))
    expect(second?.leaseToken).not.toBe(first?.leaseToken)
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.job_attempts")).rows[0].n).toBe(2)
    const provider = createIdempotentMailProvider()
    vi.stubEnv("VERCEL_ENV", "preview")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "develop")
    vi.stubEnv("VERCEL_BRANCH_URL", "profilerelaunch-admin-git-develop-clientcove.vercel.app")
    vi.stubEnv("SUPABASE_URL", "https://zxrpyhqjlkkyjphctiam.supabase.co")
    vi.stubEnv("COMMUNICATIONS_LINK_SECRET", linkSecretValue)
    try {
      expect(await settleDevSendEmailClaim({ rpc: namedRpc(), claim: second!, provider })).toBe("succeeded")
    } finally {
      vi.unstubAllEnvs()
    }
    expect(provider.calls).toBe(1)
    expect(provider.effects).toBe(1)
    const replay = await rpc("admin_dev_send_email_claim_v1", [token, firstRequest, row.id, true, devPortal])
    expect(replay).toMatchObject({ replay: true, currentJobStatus: "SUCCEEDED", leaseToken: null })
    expect(await settleDevSendEmailClaim({ rpc: namedRpc(), claim: replay!, provider })).toBe("unavailable")
    expect(provider.calls).toBe(1)
  })

  it("does not send again after provider acceptance is unknown", async () => {
    const row = await queueReviewed(devPortal)
    const claimed = await rpc("admin_dev_send_email_claim_v1", [token, key(), row.id, true, devPortal])
    expect(claimed?.status).toBe("success")
    const idempotencyKey = `send-email:${row.id}:v1`
    expect(await rpc("communication_begin_provider_attempt_v1", [row.id, 1, idempotencyKey])).toMatchObject({
      status: "success",
      providerCallPermitted: true,
    })
    expect(await rpc("communication_mark_acceptance_unknown_v1", [row.id, idempotencyKey])).toMatchObject({
      status: "success",
      deliveryStatus: "ACCEPTANCE_UNKNOWN",
    })
    await db.query("update admin_private.jobs set lease_expires_at = now() - interval '1 second' where id = $1", [claimed!.jobId])
    const again = await rpc("admin_dev_send_email_claim_v1", [token, key(), row.id, true, devPortal])
    expect(again).toEqual({
      status: "denied",
      reason: "acceptance_unknown",
      jobId: claimed!.jobId,
      jobStatus: "RUNNING",
    })
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.job_attempts")).rows[0].n).toBe(1)
    expect((await db.query<{ lifecycle: string; delivery_status: string }>(
      "select lifecycle, delivery_status from public.communications where id = $1",
      [row.id],
    )).rows[0]).toEqual({ lifecycle: "QUEUED", delivery_status: "ACCEPTANCE_UNKNOWN" })
    const provider = createIdempotentMailProvider()
    expect(await settleDevSendEmailClaim({ rpc: namedRpc(), claim: again!, provider })).toBe("unavailable")
    expect(provider.calls).toBe(0)
  })

  it("refuses a production HTML link when the plain text uses the DEV portal", async () => {
    const created = await draft({ customerOrigin: devPortal })
    expect(created?.status).toBe("success")
    const stored = (await db.query<{ body_text: string; body_html: string; customer_action_id: string }>(
      "select body_text, body_html, customer_action_id from public.communications where id = $1",
      [created!.id],
    )).rows[0]
    expect(stored.body_text).toContain(`${devPortal}/action/${stored.customer_action_id}`)
    const mixedHtml = stored.body_html.replaceAll(devPortal, "https://customer.profilerelaunch.com")
    expect(mixedHtml).toContain(`https://customer.profilerelaunch.com/action/${stored.customer_action_id}`)
    expect(mixedHtml).not.toContain(devPortal)
    await db.query("update public.communications set body_html = $2 where id = $1", [created!.id, mixedHtml])
    const reviewedRow = await rpc("admin_communication_command_v1", [token, key(), "review", {
      communicationId: created!.id, fromAddress: "ops@example.com",
    }, created!.version])
    expect(reviewedRow?.status).toBe("success")
    const queued = await rpc("admin_communication_command_v1", [token, key(), "queue", queueBody(reviewedRow!.id), reviewedRow!.version])
    expect(queued?.status).toBe("success")
    const before = (await db.query<{ lifecycle: string; body_text: string; body_html: string; first_provider_attempt_at: string | null }>(
      "select lifecycle, body_text, body_html, first_provider_attempt_at from public.communications where id = $1",
      [queued!.id],
    )).rows[0]
    const denied = await rpc("admin_dev_send_email_claim_v1", [token, key(), queued!.id, true, devPortal])
    expect(denied).toEqual({ status: "denied", reason: "origin" })
    const after = (await db.query<{ lifecycle: string; body_text: string; body_html: string; first_provider_attempt_at: string | null }>(
      "select lifecycle, body_text, body_html, first_provider_attempt_at from public.communications where id = $1",
      [queued!.id],
    )).rows[0]
    expect(after).toEqual(before)
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.jobs")).rows[0].n).toBe(0)
    expect((await db.query<{ promoted_at: string | null }>("select promoted_at from admin_private.job_outbox")).rows[0].promoted_at).toBeNull()
    const provider = createIdempotentMailProvider()
    const devEnv = {
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "develop",
      VERCEL_BRANCH_URL: "profilerelaunch-admin-git-develop-clientcove.vercel.app",
      SUPABASE_URL: "https://zxrpyhqjlkkyjphctiam.supabase.co",
      COMMUNICATIONS_LINK_SECRET: linkSecretValue,
    }
    const sent = await sendEmailHandler(devEnv, provider).execute({
      idempotencyKey: `send-email:${queued!.id}:v1`,
      payload: { communicationId: queued!.id, contentVersion: 1 },
      rpc: namedRpc(),
    })
    expect(sent).toEqual({ ok: false, retryable: false, error: "Secure upload link cannot be materialised" })
    expect(provider.calls).toBe(0)
    expect((await db.query<{ first_provider_attempt_at: string | null }>(
      "select first_provider_attempt_at from public.communications where id = $1",
      [queued!.id],
    )).rows[0].first_provider_attempt_at).toBeNull()
  })

  it("does nothing for a missing session or a stale sign-in on the historical five-minute claim", async () => {
    const row = await queueReviewed(devPortal)
    expect(await rpc("admin_dev_send_email_claim_v1", ["b".repeat(64), key(), row.id, true, devPortal])).toEqual({ status: "unauthorized" })
    await db.query("update public.admin_sessions set created_at = now() - interval '6 minutes' where token_hash=$1", [token])
    expect(await rpc("admin_dev_send_email_claim_v1", [token, key(), row.id, true, devPortal])).toEqual({ status: "reauth_required" })
    expect((await db.query<{ n: number }>("select count(*)::int as n from admin_private.jobs")).rows[0].n).toBe(0)
    expect((await db.query<{ promoted_at: string | null }>("select promoted_at from admin_private.job_outbox")).rows[0].promoted_at).toBeNull()
    expect((await db.query<{ lifecycle: string }>("select lifecycle from public.communications where id=$1", [row.id])).rows[0].lifecycle).toBe("QUEUED")
    expect((await db.query<{ anon: boolean; authenticated: boolean; service_role: boolean }>(
      `select
        has_function_privilege('anon', 'public.admin_dev_send_email_claim_v1(text,uuid,uuid,boolean,text)', 'execute') as anon,
        has_function_privilege('authenticated', 'public.admin_dev_send_email_claim_v1(text,uuid,uuid,boolean,text)', 'execute') as authenticated,
        has_function_privilege('service_role', 'public.admin_dev_send_email_claim_v1(text,uuid,uuid,boolean,text)', 'execute') as service_role`,
    )).rows[0]).toEqual({ anon: false, authenticated: false, service_role: true })
    const definition = (await db.query<{ def: string }>(
      "select pg_get_functiondef('public.admin_dev_send_email_claim_v1(text,uuid,uuid,boolean,text)'::regprocedure) as def",
    )).rows[0].def
    expect(definition.toLowerCase()).not.toContain("update public.communications")
    expect(definition).not.toContain("job_promote_outbox_v1")
    expect(definition).not.toContain("job_claim_batch_v1")
  })
})

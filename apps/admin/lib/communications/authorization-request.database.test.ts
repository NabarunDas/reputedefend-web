/**
 * Authorization request: draft RPC → review → queue → load_send → email worker.
 * Applied only inside this disposable database. Not applied to hosted DEV or
 * Production, and no provider is contacted.
 */
import { createHash, randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PGlite } from "@electric-sql/pglite"
import { renderAuthorizationRequest } from "../../../../lib/email/authorization-request"
import { applyChain, preparePlatform } from "../recovery/harness"
import { sendEmailHandler } from "./handler"

const db = new PGlite()
const admin = "c2760000-0000-4000-8000-0000000000a1"
const customer = "c2760000-0000-4000-8000-0000000000c1"
const customerAuth = "c2760000-0000-4000-8000-0000000000d1"
const business = "c2760000-0000-4000-8000-000000000022"
const location = "c2760000-0000-4000-8000-000000000023"
const caseId = "c2760000-0000-4000-8000-0000000000e1"
const adminToken = "d".repeat(64)
const origin = "https://customer.example"
const replyTo = "support@profilerelaunch.com"
const title = "Managed recovery service agreement"
const bodyText = "This is the owner-approved service wording for this exact case snapshot and must not be invented by the application."
const scopeText = "Restore the listed Google Business Profile for this case only."

type Json = Record<string, unknown> & {
  status?: string
  id?: string
  version?: number
  lifecycle?: string
  customerOrigin?: string | null
  customerActionId?: string | null
  casePublicRef?: string | null
  bodyText?: string
  bodyHtml?: string | null
  subject?: string
  templateKey?: string
}

const key = () => randomUUID()
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex")
const later = (hours = 48) => new Date(Date.now() + hours * 3600 * 1000).toISOString()

async function rpc<T = Json>(name: string, args: unknown[] = []) {
  const sql = `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as value`
  return (await db.query<{ value: T }>(sql, args)).rows[0].value
}

const signatures: Record<string, string[]> = {
  communication_load_send_v1: ["p_communication", "p_content_version"],
  communication_begin_provider_attempt_v1: ["p_communication", "p_content_version", "p_idempotency_key"],
  communication_mark_provider_accepted_v1: ["p_communication", "p_provider", "p_provider_message_id", "p_idempotency_key"],
  communication_mark_acceptance_unknown_v1: ["p_communication", "p_idempotency_key"],
  communication_mark_provider_rejected_v1: ["p_communication", "p_error", "p_retryable", "p_idempotency_key"],
}

function namedRpc() {
  return {
    async rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
      const order = signatures[name] ?? Object.keys(args)
      const values = order.map(item => args[item] ?? null)
      return (await db.query<{ value: T }>(`select public.${name}(${values.map((_, index) => `$${index + 1}`).join(",")}) as value`, values)).rows[0].value
    },
  }
}

beforeAll(async () => {
  await preparePlatform(db)
  await applyChain(db)
  await db.exec(`
    insert into auth.users(id, email, email_confirmed_at) values
      ('${admin}', 'admin@profilerelaunch.com', now()),
      ('${customerAuth}', 'alex@example.com', now());
    insert into public.admin_identity(singleton, auth_user_id, enabled) values (true, '${admin}', true)
      on conflict (singleton) do update set auth_user_id = excluded.auth_user_id, enabled = true;
    insert into public.admin_sessions(token_hash, auth_user_id, created_at) values ('${adminToken}', '${admin}', now());
    insert into public.customers(id, full_name, email) values ('${customer}', 'Alex', 'alex@example.com');
    insert into public.businesses(id, display_name) values ('${business}', 'North Harbour Clinic');
    insert into public.locations(id, business_id, country, location_name) values
      ('${location}', '${business}', 'UK', 'High Street');
    insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence) values
      ('${customer}', 'email', 'alex@example.com', '${admin}', 'Verified from a live call with the customer.');
    insert into public.business_memberships(customer_id, business_id, status, verified_at, verified_by, evidence) values
      ('${customer}', '${business}', 'verified', now(), '${admin}', 'Companies House match discussed on a live call.');
    insert into public.cases(
      id, case_type, customer_id, business_id, location_id, issue_description, created_at,
      information_accurate_at, privacy_accepted_at, service_track
    ) values (
      '${caseId}', 'PROFILE_RECOVERY', '${customer}', '${business}', '${location}',
      'Synthetic issue kept inside this database.', '2026-01-01', now(), now(), 'MANAGED'
    );
  `)
}, 180000)

afterAll(async () => { await db.close() })

describe("authorization request database integration", () => {
  it("drafts branded copy before review and sends the locked snapshot unchanged", async () => {
    const created = await rpc("admin_authorization_command_v1", [adminToken, key(), caseId, "create_agreement_action", {
      kind: "SERVICE_AGREEMENT",
      title,
      bodyText,
      scopeText,
      expiresAt: later(),
      secretHash: sha256(randomUUID()),
    }])
    expect(created?.status, JSON.stringify(created)).toBe("success")
    const caseRef = (await db.query<{ public_ref: string }>("select public_ref from public.cases where id = $1", [caseId])).rows[0].public_ref
    const portalUrl = `${origin}/portal/cases/${caseRef}/service`
    const rendered = renderAuthorizationRequest({
      kind: "SERVICE_AGREEMENT",
      caseRef,
      businessName: "North Harbour Clinic",
      locationName: "High Street",
      portalUrl,
      replyTo,
      expiresLabel: "28 December 2026",
    })
    expect(rendered).not.toBeNull()
    const drafted = await rpc("admin_draft_authorization_request_v1", [adminToken, key(), {
      caseId,
      actionId: created!.id,
      kind: "SERVICE_AGREEMENT",
      customerOrigin: origin,
      subject: rendered!.subject,
      bodyText: rendered!.text,
      bodyHtml: rendered!.html,
      fromAddress: "ops@example.com",
      replyTo,
    }])
    expect(drafted?.status, JSON.stringify(drafted)).toBe("success")
    const stored = (await db.query<{
      subject: string
      body_text: string
      body_html: string
      customer_action_id: string
      lifecycle: string
      content_locked: boolean
    }>("select subject, body_text, body_html, customer_action_id, lifecycle, content_locked from public.communications where id = $1", [drafted!.id])).rows[0]
    expect(stored.customer_action_id).toBe(created!.id)
    expect(stored.lifecycle).toBe("DRAFT")
    expect(stored.content_locked).toBe(false)
    expect(stored.subject).toBe(rendered!.subject)
    expect(stored.body_text).toBe(rendered!.text)
    expect(stored.body_html).toBe(rendered!.html)
    expect(stored.body_text).toContain(portalUrl)
    expect(stored.body_text).not.toContain("#t=")
    expect(stored.body_html).not.toContain("/action/")

    const reviewed = await rpc("admin_communication_command_v1", [adminToken, key(), "review", {
      communicationId: drafted!.id,
      fromAddress: "ops@example.com",
    }, drafted!.version])
    expect(reviewed?.status, JSON.stringify(reviewed)).toBe("success")
    const queued = await rpc("admin_communication_command_v1", [adminToken, key(), "queue", {
      communicationId: drafted!.id,
      sendEnabled: true,
      customerOrigin: origin,
    }, reviewed!.version])
    expect(queued?.status, JSON.stringify(queued)).toBe("success")

    const loaded = await rpc<Json>("communication_load_send_v1", [drafted!.id, 1])
    expect(loaded.status).toBe("success")
    expect(loaded.templateKey).toBe("CASE_UPDATE")
    expect(loaded.customerActionId).toBe(created!.id)
    expect(loaded.casePublicRef).toBe(caseRef)
    expect(loaded.customerOrigin).toBe(origin)
    expect(loaded.bodyText).toBe(rendered!.text)
    expect(loaded.bodyHtml).toBe(rendered!.html)
    expect(loaded.subject).toBe(rendered!.subject)

    const sent: Array<{ subject?: string; text: string; html?: string | null }> = []
    const result = await sendEmailHandler({ CUSTOMER_ORIGIN: origin }, {
      async send(message) {
        sent.push({ subject: message.subject, text: message.text, html: message.html })
        return { ok: true, providerMessageId: "msg_auth_db", replay: false }
      },
    }).execute({
      idempotencyKey: `send-email:${drafted!.id}:v1`,
      payload: { communicationId: drafted!.id, contentVersion: 1 },
      rpc: namedRpc(),
    })
    expect(result.ok).toBe(true)
    expect(sent[0]?.subject).toBe(rendered!.subject)
    expect(sent[0]?.text).toBe(rendered!.text)
    expect(sent[0]?.html).toBe(rendered!.html)
  })

  it("does not extract origin from a generic CASE_UPDATE without a service portal URL", async () => {
    const generic = await rpc("admin_communication_command_v1", [adminToken, key(), "draft", {
      templateKey: "CASE_UPDATE",
      caseId,
      fact: "We have reviewed the case details you sent.",
      effect: "No customer action is needed from this note.",
      nextStep: "We will write again if anything else is required.",
    }, null])
    expect(generic?.status, JSON.stringify(generic)).toBe("success")
    const reviewed = await rpc("admin_communication_command_v1", [adminToken, key(), "review", {
      communicationId: generic!.id,
      fromAddress: "ops@example.com",
    }, generic!.version])
    expect(reviewed?.status).toBe("success")
    const queued = await rpc("admin_communication_command_v1", [adminToken, key(), "queue", {
      communicationId: generic!.id,
      sendEnabled: true,
    }, reviewed!.version])
    expect(queued?.status).toBe("success")
    const loaded = await rpc<Json>("communication_load_send_v1", [generic!.id, 1])
    expect(loaded.status).toBe("success")
    expect(loaded.customerOrigin).toBeNull()
    expect(loaded.customerActionId).toBeNull()
  })

  async function revokeOpenActions() {
    const open = await db.query<{ id: string }>(
      "select id from public.customer_actions where case_id = $1 and status = 'OPEN'",
      [caseId],
    )
    for (const row of open.rows) {
      const revoked = await rpc("admin_authorization_command_v1", [adminToken, key(), caseId, "revoke_action", {
        actionId: row.id,
        confirmed: true,
        reason: "Obsolete authorization request regression.",
      }])
      expect(revoked?.status, JSON.stringify(revoked)).toBe("success")
    }
  }

  async function expireAction(actionId: string) {
    await db.exec("alter table public.customer_actions disable trigger customer_actions_protect")
    await db.query("update public.customer_actions set expires_at = now() - interval '1 minute' where id = $1", [actionId])
    await db.exec("alter table public.customer_actions enable trigger customer_actions_protect")
  }

  async function issueReviewedAuthorization() {
    await revokeOpenActions()
    const created = await rpc("admin_authorization_command_v1", [adminToken, key(), caseId, "create_agreement_action", {
      kind: "SERVICE_AGREEMENT",
      title,
      bodyText,
      scopeText,
      expiresAt: later(),
      secretHash: sha256(randomUUID()),
    }])
    expect(created?.status, JSON.stringify(created)).toBe("success")
    const caseRef = (await db.query<{ public_ref: string }>("select public_ref from public.cases where id = $1", [caseId])).rows[0].public_ref
    const rendered = renderAuthorizationRequest({
      kind: "SERVICE_AGREEMENT",
      caseRef,
      businessName: "North Harbour Clinic",
      locationName: "High Street",
      portalUrl: `${origin}/portal/cases/${caseRef}/service`,
      replyTo,
      expiresLabel: "28 December 2026",
    })!
    const drafted = await rpc("admin_draft_authorization_request_v1", [adminToken, key(), {
      caseId,
      actionId: created!.id,
      kind: "SERVICE_AGREEMENT",
      customerOrigin: origin,
      subject: rendered.subject,
      bodyText: rendered.text,
      bodyHtml: rendered.html,
      fromAddress: "ops@example.com",
      replyTo,
    }])
    expect(drafted?.status, JSON.stringify(drafted)).toBe("success")
    const reviewed = await rpc("admin_communication_command_v1", [adminToken, key(), "review", {
      communicationId: drafted!.id,
      fromAddress: "ops@example.com",
    }, drafted!.version])
    expect(reviewed?.status, JSON.stringify(reviewed)).toBe("success")
    return { actionId: created!.id as string, communicationId: drafted!.id as string, version: reviewed!.version as number }
  }

  async function jobCount(communicationId: string) {
    return (await db.query<{ n: number }>(
      "select count(*)::int as n from admin_private.jobs where job_type = 'SEND_EMAIL' and payload->>'communicationId' = $1",
      [communicationId],
    )).rows[0].n
  }

  async function trySend(communicationId: string) {
    const sent: string[] = []
    const result = await sendEmailHandler({ CUSTOMER_ORIGIN: origin }, {
      async send(message) {
        sent.push(message.text)
        return { ok: true, providerMessageId: "msg_obsolete", replay: false }
      },
    }).execute({
      idempotencyKey: `send-email:${communicationId}:v1`,
      payload: { communicationId, contentVersion: 1 },
      rpc: namedRpc(),
    })
    return { result, sent }
  }

  it("refuses to queue an expired, revoked or completed authorization request", async () => {
    const expired = await issueReviewedAuthorization()
    await expireAction(expired.actionId)
    const expiredQueue = await rpc("admin_communication_command_v1", [adminToken, key(), "queue", {
      communicationId: expired.communicationId,
      sendEnabled: true,
      customerOrigin: origin,
    }, expired.version])
    expect(expiredQueue).toMatchObject({ status: "denied", reason: "expired" })
    expect(await jobCount(expired.communicationId)).toBe(0)

    const revoked = await issueReviewedAuthorization()
    const revokeResult = await rpc("admin_authorization_command_v1", [adminToken, key(), caseId, "revoke_action", {
      actionId: revoked.actionId,
      confirmed: true,
      reason: "Revoked before the authorization request was queued.",
    }])
    expect(revokeResult?.status, JSON.stringify(revokeResult)).toBe("success")
    const revokedQueue = await rpc("admin_communication_command_v1", [adminToken, key(), "queue", {
      communicationId: revoked.communicationId,
      sendEnabled: true,
      customerOrigin: origin,
    }, revoked.version])
    expect(revokedQueue).toMatchObject({ status: "denied", reason: "revoked" })
    expect(await jobCount(revoked.communicationId)).toBe(0)

    const completed = await issueReviewedAuthorization()
    await db.query("update public.customer_actions set status = 'COMPLETED', completed_at = now() where id = $1", [completed.actionId])
    const completedQueue = await rpc("admin_communication_command_v1", [adminToken, key(), "queue", {
      communicationId: completed.communicationId,
      sendEnabled: true,
      customerOrigin: origin,
    }, completed.version])
    expect(completedQueue).toMatchObject({ status: "denied", reason: "completed" })
    expect(await jobCount(completed.communicationId)).toBe(0)
  })

  it("does not email an obsolete authorization request at provider dispatch", async () => {
    const live = await issueReviewedAuthorization()
    const queued = await rpc("admin_communication_command_v1", [adminToken, key(), "queue", {
      communicationId: live.communicationId,
      sendEnabled: true,
      customerOrigin: origin,
    }, live.version])
    expect(queued?.status, JSON.stringify(queued)).toBe("success")
    await expireAction(live.actionId)
    const loaded = await rpc<Json>("communication_load_send_v1", [live.communicationId, 1])
    expect(loaded.status).toBe("unavailable")
    const { result, sent } = await trySend(live.communicationId)
    expect(result.ok).toBe(false)
    expect(sent).toEqual([])
  })

  it("refuses a queue whose destination is not the configured customer portal origin", async () => {
    const issued = await issueReviewedAuthorization()
    const mismatched = await rpc("admin_communication_command_v1", [adminToken, key(), "queue", {
      communicationId: issued.communicationId,
      sendEnabled: true,
      customerOrigin: "https://evil.example",
    }, issued.version])
    expect(mismatched).toMatchObject({ status: "denied", reason: "destination" })
    expect(await jobCount(issued.communicationId)).toBe(0)
  })
})

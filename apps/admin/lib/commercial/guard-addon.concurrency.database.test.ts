/**
 * Two PostgreSQL sessions preparing the same Telloya offer.
 * PGlite has one connection, so it cannot show one prepare waiting on another.
 */
import { execFile as execFileCb, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { existsSync } from "node:fs"
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { migrationSql } from "../recovery/harness"
import { migrationChain } from "../recovery/manifest"

const execFile = promisify(execFileCb)
const pgBin = ["/usr/lib/postgresql/16/bin", "/usr/lib/postgresql/17/bin"].find(dir => existsSync(join(dir, "initdb")))
const port = "55494"
const admin = "c0b1c000-0000-4000-8000-0000000000aa"
const customer = "c0b1c000-0000-4000-8000-0000000000a1"
const token = "cf".repeat(32)
const reason = "The customer confirmed this commercial offer today."

let root = ""
let dataDir = ""
let socketDir = ""

const pgcryptoStatement = "CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;"
const pgcryptoStub = [
  "CREATE FUNCTION extensions.gen_random_uuid() RETURNS uuid LANGUAGE sql AS 'SELECT gen_random_uuid()';",
  "CREATE FUNCTION extensions.gen_random_bytes(n integer) RETURNS bytea LANGUAGE sql AS 'SELECT substring(decode(replace(gen_random_uuid()::text,''-'',''''),''hex'') from 1 for n)';",
  "CREATE FUNCTION extensions.digest(data bytea, algo text) RETURNS bytea LANGUAGE sql IMMUTABLE AS 'SELECT decode(md5(encode(data,''hex'')) || md5(coalesce(algo,''sha256'') || encode(data,''hex'')),''hex'')';",
  "CREATE FUNCTION extensions.digest(data text, algo text) RETURNS bytea LANGUAGE sql IMMUTABLE AS 'SELECT extensions.digest(convert_to(data,''UTF8''), algo)';",
].join(" ")

function psqlArgs(stopOnError = true) {
  const args = ["-h", socketDir, "-p", port, "-U", "postgres", "-d", "guardlock", "-X"]
  if (stopOnError) args.push("-v", "ON_ERROR_STOP=1")
  return args
}

async function psql(sql: string) {
  const result = await execFile(join(pgBin!, "psql"), [...psqlArgs(), "-t", "-A", "-c", sql], { env: { ...process.env, PGOPTIONS: "-c statement_timeout=20000" } })
  return result.stdout.trim()
}

function heldSession() {
  const child = spawn("stdbuf", ["-o0", "-e0", join(pgBin!, "psql"), ...psqlArgs(false)], { env: { ...process.env, PAGER: "cat" } })
  let out = ""
  let err = ""
  child.stdout.setEncoding("utf8")
  child.stderr.setEncoding("utf8")
  child.stdout.on("data", chunk => { out += chunk })
  child.stderr.on("data", chunk => { err += chunk })
  return {
    async query(sql: string) {
      const mark = `READY_${randomUUID().replace(/-/g, "")}`
      const start = out.length
      const errStart = err.length
      child.stdin.write(`${sql}\n\\echo ${mark}\n`)
      const deadline = Date.now() + 20000
      while (!out.slice(start).includes(mark)) {
        if (child.exitCode != null) throw new Error(`psql exited ${child.exitCode}\n${err}\n${out.slice(start)}`)
        if (Date.now() > deadline) throw new Error(`timeout\n${err}\n${out.slice(start)}`)
        await new Promise(resolve => setTimeout(resolve, 25))
      }
      return { stdout: out.slice(start).replace(mark, "").trim(), stderr: err.slice(errStart).trim() }
    },
    end() {
      child.stdin.end()
    },
  }
}

describe.skipIf(!pgBin)("concurrent Telloya offer preparation", () => {
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "guardlock-pg-"))
    dataDir = join(root, "data")
    socketDir = join(root, "socket")
    await mkdir(socketDir)
    await execFile(join(pgBin!, "initdb"), ["-D", dataDir, "--username=postgres", "--auth=trust", "--no-sync", "--locale=C"])
    await execFile(join(pgBin!, "pg_ctl"), [
      "-D", dataDir, "-l", join(root, "server.log"), "-w", "start",
      "-o", `-p ${port} -k ${socketDir} -c listen_addresses=`,
    ])
    await execFile(join(pgBin!, "createdb"), ["-h", socketDir, "-p", port, "-U", "postgres", "guardlock"])
    const prelude = `create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, deleted_at timestamptz, banned_until timestamptz);`
    const combined = [prelude, ...migrationChain.map(entry => migrationSql(entry.filename).replace(pgcryptoStatement, pgcryptoStub))].join("\n")
    const file = join(root, "chain.sql")
    await writeFile(file, combined)
    await execFile(join(pgBin!, "psql"), [...psqlArgs(), "-f", file], { timeout: 300000 })
  }, 300000)

  afterAll(async () => {
    if (dataDir) {
      await execFile(join(pgBin!, "pg_ctl"), ["-D", dataDir, "-m", "immediate", "-w", "stop"]).catch(() => undefined)
    }
    if (root) await rm(root, { recursive: true, force: true })
  })

  it("lets one prepare commit and makes the concurrent prepare conflict", async () => {
    const plan = randomUUID()
    const enquiry = randomUUID()
    await psql(`
      insert into auth.users(id, email, email_confirmed_at) values
        ('${admin}', 'admin@profilerelaunch.com', now()),
        ('c0b1c000-0000-4000-8000-0000000000d1', 'concurrent.guard@example.com', now());
      update public.admin_identity set auth_user_id = '${admin}', enabled = true where singleton;
      insert into public.admin_sessions(token_hash, auth_user_id) values ('${token}', '${admin}');
      insert into public.customers(id, full_name, email) values ('${customer}', 'Concurrent Owner', 'concurrent.guard@example.com');
      insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
      values ('${customer}', 'email', 'concurrent.guard@example.com', '${admin}', '${reason}');
      insert into public.product_catalogue(code, name, kind, status) values
        ('TELLOYA', 'Telloya', 'STANDALONE', 'DRAFT')
      on conflict (code) do nothing;
      insert into public.plan_versions(
        id, product_code, version_number, tier_code, status, effective_from, billing_cadence, currency,
        amount_minor, tax_behaviour, terms_ref
      ) values (
        '${plan}', 'TELLOYA', 1, 'GROWTH', 'DRAFT', now() - interval '1 day', 'MONTH', 'GBP',
        7900, 'NOT_APPLICABLE', 'TELLOYA-GROWTH-1'
      );
      insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
      values ('${plan}', 'TELLOYA', 1, 'LOCATION');
      insert into public.commercial_plan_conditions(
        id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
        base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
        status, approved_by, approved_at
      ) values (
        '${randomUUID()}', '${plan}', 'GROWTH', 'Growth', 300, false, 7900, 999, 25,
        admin_private.commercial_plan_conditions_hash_v1('GROWTH', 300, false, 7900, 999, 25),
        'APPROVED', '${admin}', now()
      );
      update public.plan_versions set status = 'APPROVED', approved_by = '${admin}', approved_at = now() where id = '${plan}';
    `)
    const title = "Telloya service agreement"
    const body = "This agreement covers the named Telloya service for the selected locations only."
    const cancellation = "Cancel in writing before the next billing date."
    const confirmations = JSON.stringify([{ key: "business_authority", label: "I can accept this offer for the business." }]).replace(/'/g, "''")
    await psql(`
      insert into public.commercial_agreement_versions(
        id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
        required_confirmations, status, approved_by, approved_at
      ) values (
        '${randomUUID()}', 'TELLOYA', 'TELLOYA-GROWTH-1', '${title}', '${body}', '${cancellation}',
        admin_private.commercial_agreement_hash_v1('TELLOYA', 'TELLOYA-GROWTH-1', '${title}', '${body}', '${cancellation}', '${confirmations}'::jsonb),
        '${confirmations}'::jsonb, 'APPROVED', '${admin}', now()
      );
      insert into public.enquiries(id, submission_key, fingerprint, source, payload, internal_status, ack_status)
      values (
        '${enquiry}', gen_random_uuid(), md5('concurrent-guard'), 'phone',
        jsonb_build_object(
          'fullName', 'Concurrent Owner', 'email', 'concurrent.guard@example.com', 'phone', '07123456789',
          'businessName', 'Concurrent Shop', 'country', 'United Kingdom', 'service', 'telloya',
          'subject', 'Telloya receptionist', 'details', 'Please set up Telloya for this shop.',
          'source', 'phone', 'planTier', 'growth', 'guardInterested', true, 'guardLocationCount', 2,
          'overageInterested', false
        ),
        'SKIPPED', 'SKIPPED'
      );
    `)
    const call = (operation: string, payload: Record<string, unknown>, version: number) =>
      `select public.admin_commercial_command_v1('${token}', '${randomUUID()}'::uuid, '${operation}', '${JSON.stringify(payload).replace(/'/g, "''")}'::jsonb, ${version})::text`
    const opened = JSON.parse(await psql(call("classify", { enquiryId: enquiry, product: "TELLOYA", reason }, 0)))
    expect(opened.status).toBe("success")
    const matched = JSON.parse(await psql(call("match_customer", { enquiryId: enquiry, customerId: customer, reason }, opened.version)))
    expect(matched.status).toBe("success")
    const business = JSON.parse(await psql(call("match_business", {
      enquiryId: enquiry, create: true, name: "Concurrent Shop", website: "", membership: "verified", reason,
    }, matched.version)))
    expect(business.status).toBe("success")
    const located = JSON.parse(await psql(call("select_locations", {
      enquiryId: enquiry, locationIds: [], create: true, locationName: "Concurrent yard", country: "United Kingdom", reason,
    }, business.version)))
    expect(located.status).toBe("success")

    const prepare = (key: string) => `select public.admin_commercial_command_v1('${token}', '${key}'::uuid, 'prepare_offer', '${JSON.stringify({ enquiryId: enquiry, planVersionId: plan, guardLocationIds: [], reason }).replace(/'/g, "''")}'::jsonb, ${located.version})::text;`
    const first = heldSession()
    const second = heldSession()
    try {
      await first.query("BEGIN;")
      await second.query("BEGIN;")
      const left = first.query(prepare(randomUUID()))
      const right = second.query(prepare(randomUUID()))
      const winner = await Promise.race([
        left.then(result => ({ who: "left" as const, result })),
        right.then(result => ({ who: "right" as const, result })),
      ])
      const loser = winner.who === "left" ? right : left
      if (winner.who === "left") await first.query("COMMIT;")
      else await second.query("COMMIT;")
      const loserResult = await loser
      if (winner.who === "left") await second.query("COMMIT;")
      else await first.query("COMMIT;")
      const parsed = [winner.result, loserResult].map(result => {
        const text = result.stdout
        const start = text.indexOf("{")
        const end = text.lastIndexOf("}")
        if (start < 0 || end < start) {
          throw new Error(`prepare did not return JSON\nSTDOUT:\n${text}\nSTDERR:\n${result.stderr}`)
        }
        return JSON.parse(text.slice(start, end + 1))
      })
      expect(parsed.map(item => item.status).sort()).toEqual(["conflict", "success"])
      expect(await psql("select count(*) from public.commercial_subscriptions")).toBe("1")
      expect(await psql("select amount_minor::text from public.commercial_subscriptions")).toBe("7900")
      expect(await psql("select count(*) from public.guard_subscriptions")).toBe("0")
      expect(await psql("select count(*) from public.service_provisions")).toBe("0")
    } finally {
      first.end()
      second.end()
    }
  }, 60000)

  it("queues one Telloya offer email when two requests arrive together", async () => {
    const plan = randomUUID()
    const enquiry = randomUUID()
    const customerId = "c0b1c000-0000-4000-8000-0000000000a2"
    const email = "concurrent.mail@example.com"
    await psql(`
      insert into auth.users(id, email, email_confirmed_at) values
        ('c0b1c000-0000-4000-8000-0000000000d2', '${email}', now());
      insert into public.customers(id, full_name, email) values ('${customerId}', 'Mail Owner', '${email}');
      insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
      values ('${customerId}', 'email', '${email}', '${admin}', '${reason}');
      insert into public.plan_versions(
        id, product_code, version_number, tier_code, status, effective_from, billing_cadence, currency,
        amount_minor, tax_behaviour, terms_ref
      ) values (
        '${plan}', 'TELLOYA', 2, 'BASIC', 'DRAFT', now() - interval '1 day', 'MONTH', 'GBP',
        4900, 'NOT_APPLICABLE', 'TELLOYA-BASIC-1'
      );
      insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
      values ('${plan}', 'TELLOYA', 1, 'LOCATION');
      insert into public.commercial_plan_conditions(
        id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
        base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
        status, approved_by, approved_at
      ) values (
        '${randomUUID()}', '${plan}', 'BASIC', 'Basic', 120, false, 4900, 999, 25,
        admin_private.commercial_plan_conditions_hash_v1('BASIC', 120, false, 4900, 999, 25),
        'APPROVED', '${admin}', now()
      );
      update public.plan_versions set status = 'APPROVED', approved_by = '${admin}', approved_at = now() where id = '${plan}';
      insert into public.commercial_agreement_versions(
        id, product_code, version_ref, title, body_text, cancellation_text, content_hash,
        required_confirmations, status, approved_by, approved_at
      ) values (
        '${randomUUID()}', 'TELLOYA', 'TELLOYA-BASIC-1', 'Telloya service agreement',
        'This agreement covers the named Telloya service for the selected locations only.',
        'Cancel in writing before the next billing date.',
        admin_private.commercial_agreement_hash_v1('TELLOYA', 'TELLOYA-BASIC-1', 'Telloya service agreement', 'This agreement covers the named Telloya service for the selected locations only.', 'Cancel in writing before the next billing date.', '[{"key":"business_authority","label":"I can accept this offer for the business."}]'::jsonb),
        '[{"key":"business_authority","label":"I can accept this offer for the business."}]'::jsonb,
        'APPROVED', '${admin}', now()
      );
      insert into public.enquiries(id, submission_key, fingerprint, source, payload, public_ref, internal_status, ack_status)
      values (
        '${enquiry}', gen_random_uuid(), md5('concurrent-mail'), 'telloya',
        jsonb_build_object(
          'fullName', 'Mail Owner', 'email', '${email}', 'phone', '07123456789',
          'businessName', 'Mail Shop', 'country', 'United Kingdom', 'service', 'telloya',
          'subject', 'Telloya receptionist', 'details', 'Please set up Telloya for this shop.',
          'source', 'telloya', 'planTier', 'basic', 'guardInterested', false, 'guardLocationCount', 0,
          'overageInterested', false
        ),
        'TY-26-RACE2A', 'SKIPPED', 'SKIPPED'
      );
      insert into admin_private.telloya_admin_demos(enquiry_id, status, completed_at)
      values ('${enquiry}', 'COMPLETED', now());
    `)
    const call = (operation: string, payload: Record<string, unknown>, version: number) =>
      `select public.admin_commercial_command_v1('${token}', '${randomUUID()}'::uuid, '${operation}', '${JSON.stringify(payload).replace(/'/g, "''")}'::jsonb, ${version})::text`
    const opened = JSON.parse(await psql(call("classify", { enquiryId: enquiry, product: "TELLOYA", reason }, 0)))
    expect(opened.status).toBe("success")
    const matched = JSON.parse(await psql(call("match_customer", { enquiryId: enquiry, customerId, reason }, opened.version)))
    expect(matched.status).toBe("success")
    const business = JSON.parse(await psql(call("match_business", {
      enquiryId: enquiry, create: true, name: "Mail Shop", website: "", membership: "verified", reason,
    }, matched.version)))
    expect(business.status).toBe("success")
    const located = JSON.parse(await psql(call("select_locations", {
      enquiryId: enquiry, locationIds: [], create: true, locationName: "Mail yard", country: "United Kingdom", reason,
    }, business.version)))
    expect(located.status).toBe("success")
    const prepared = JSON.parse(await psql(call("prepare_offer", {
      enquiryId: enquiry, planVersionId: plan, guardLocationIds: [], reason,
    }, located.version)))
    expect(prepared.status).toBe("success")
    const subscription = await psql(`select id::text || '|' || record_version::text from public.commercial_subscriptions where business_id = (select business_id from public.onboarding_requests where enquiry_id = '${enquiry}')`)
    const [subscriptionId, version] = subscription.split("|")
    const approvedContract = await psql(`select count(*) from admin_private.communication_templates where template_key = 'TELLOYA_OFFER' and status = 'APPROVED' and body_text_template = admin_private.telloya_offer_composer_contract_body_v1()`)
    if (approvedContract === "0") {
      const draft = await psql("select id::text || '|' || record_version::text from admin_private.communication_templates where template_key = 'TELLOYA_OFFER' and status = 'DRAFT' order by version desc limit 1")
      const [templateId, templateVersion] = draft.split("|")
      await psql(`update public.admin_sessions set created_at = now() where token_hash = '${token}'`)
      const approved = JSON.parse(await psql(`select public.admin_settings_command_v1('${token}', '${randomUUID()}'::uuid, 'approve_template_draft', jsonb_build_object('id', '${templateId}'), ${templateVersion})::text`))
      expect(approved.status).toBe("success")
    }
    await psql("insert into admin_private.telloya_offer_mail_control(singleton, mail_enabled) values (true, true)")
    const grantRef = `grant_${randomUUID().replaceAll("-", "")}`
    await psql(`insert into admin_private.telloya_offer_mail_test_owner_grants(
      grant_ref, purpose, bound_customer_id, bound_email_hash, enabled, expires_at, note
    ) values (
      '${grantRef}', 'telloya_offer_mail_test', '${customerId}'::uuid,
      md5(admin_private.normalize_email_v1('${email}')), true, now() + interval '1 hour', 'disposable'
    )`)
    const provisioned = JSON.parse(await psql(
      `select public.telloya_offer_mail_test_recipient_provision_v1('${grantRef}', '${randomUUID()}'::uuid, '${customerId}'::uuid, '${email}', 'disposable')::text`,
    ))
    expect(provisioned).toMatchObject({ status: "success", customerId, enabled: true })
    const send = (key: string) => `select public.telloya_offer_mail_v1('${token}', '${key}'::uuid, '${subscriptionId}'::uuid, ${version}, 'https://customer.profilerelaunch.com')::text;`
    const leftSession = heldSession()
    const rightSession = heldSession()
    try {
      await leftSession.query("BEGIN;")
      await rightSession.query("BEGIN;")
      const left = leftSession.query(send(randomUUID()))
      const right = rightSession.query(send(randomUUID()))
      const winner = await Promise.race([
        left.then(result => ({ who: "left" as const, result })),
        right.then(result => ({ who: "right" as const, result })),
      ])
      const loser = winner.who === "left" ? right : left
      if (winner.who === "left") await leftSession.query("COMMIT;")
      else await rightSession.query("COMMIT;")
      const loserResult = await loser
      if (winner.who === "left") await rightSession.query("COMMIT;")
      else await leftSession.query("COMMIT;")
      const parsed = [winner.result, loserResult].map(result => {
        const text = result.stdout
        const start = text.indexOf("{")
        const end = text.lastIndexOf("}")
        if (start < 0 || end < start) throw new Error(`mail did not return JSON\nSTDOUT:\n${text}\nSTDERR:\n${result.stderr}`)
        return JSON.parse(text.slice(start, end + 1)) as { status: string; deliveryStatus?: string }
      })
      expect(parsed.map(item => item.status).sort()).toEqual(["queued", "replay"])
      expect(parsed.every(item => item.deliveryStatus === "NONE")).toBe(true)
      expect(await psql(`select count(*) from public.communications where commercial_subscription_id = '${subscriptionId}'`)).toBe("1")
      expect(await psql(`select delivery_status from public.communications where commercial_subscription_id = '${subscriptionId}'`)).toBe("NONE")
      expect(await psql(`select subject from public.communications where commercial_subscription_id = '${subscriptionId}'`)).toBe("Your Telloya proposal — TY-26-RACE2A")
    } finally {
      leftSession.end()
      rightSession.end()
      await psql("delete from admin_private.telloya_offer_mail_control")
    }
  }, 60000)

  it("revokes while a concurrent queue either succeeds first or is denied after revoke", async () => {
    const plan = randomUUID()
    const enquiry = randomUUID()
    const customerId = "c0b1c000-0000-4000-8000-0000000000a3"
    const email = "concurrent.revoke@example.com"
    await psql(`
      insert into auth.users(id, email, email_confirmed_at) values
        ('c0b1c000-0000-4000-8000-0000000000d3', '${email}', now());
      insert into public.customers(id, full_name, email) values ('${customerId}', 'Revoke Owner', '${email}');
      insert into public.customer_contact_verifications(customer_id, channel, verified_value, verified_by, evidence)
      values ('${customerId}', 'email', '${email}', '${admin}', '${reason}');
      update public.plan_versions
        set status = 'RETIRED', retired_by = '${admin}', retired_at = now()
        where product_code = 'TELLOYA' and tier_code = 'BASIC' and status = 'APPROVED';
      insert into public.plan_versions(
        id, product_code, version_number, tier_code, status, effective_from, billing_cadence, currency,
        amount_minor, tax_behaviour, terms_ref
      ) values (
        '${plan}', 'TELLOYA', 3, 'BASIC', 'DRAFT', now() - interval '1 day', 'MONTH', 'GBP',
        4900, 'NOT_APPLICABLE', 'TELLOYA-BASIC-1'
      );
      insert into public.plan_components(plan_version_id, component_code, quantity_limit, scope)
      values ('${plan}', 'TELLOYA', 1, 'LOCATION');
      insert into public.commercial_plan_conditions(
        id, plan_version_id, tier_code, tier_label, included_minutes, minutes_rollover,
        base_amount_minor, guard_unit_amount_minor, overage_rate_minor, content_hash,
        status, approved_by, approved_at
      ) values (
        '${randomUUID()}', '${plan}', 'BASIC', 'Basic', 120, false, 4900, 999, 25,
        admin_private.commercial_plan_conditions_hash_v1('BASIC', 120, false, 4900, 999, 25),
        'APPROVED', '${admin}', now()
      );
      update public.plan_versions set status = 'APPROVED', approved_by = '${admin}', approved_at = now() where id = '${plan}';
      insert into public.enquiries(id, submission_key, fingerprint, source, payload, public_ref, internal_status, ack_status)
      values (
        '${enquiry}', gen_random_uuid(), md5('concurrent-revoke'), 'telloya',
        jsonb_build_object(
          'fullName', 'Revoke Owner', 'email', '${email}', 'phone', '07123456789',
          'businessName', 'Revoke Shop', 'country', 'United Kingdom', 'service', 'telloya',
          'subject', 'Telloya receptionist', 'details', 'Please set up Telloya for this shop.',
          'source', 'telloya', 'planTier', 'basic', 'guardInterested', false, 'guardLocationCount', 0,
          'overageInterested', false
        ),
        'TY-26-RVK2AA', 'SKIPPED', 'SKIPPED'
      );
      insert into admin_private.telloya_admin_demos(enquiry_id, status, completed_at)
      values ('${enquiry}', 'COMPLETED', now());
    `)
    const call = (operation: string, payload: Record<string, unknown>, version: number) =>
      `select public.admin_commercial_command_v1('${token}', '${randomUUID()}'::uuid, '${operation}', '${JSON.stringify(payload).replace(/'/g, "''")}'::jsonb, ${version})::text`
    const opened = JSON.parse(await psql(call("classify", { enquiryId: enquiry, product: "TELLOYA", reason }, 0)))
    expect(opened.status).toBe("success")
    const matched = JSON.parse(await psql(call("match_customer", { enquiryId: enquiry, customerId, reason }, opened.version)))
    expect(matched.status).toBe("success")
    const business = JSON.parse(await psql(call("match_business", {
      enquiryId: enquiry, create: true, name: "Revoke Shop", website: "", membership: "verified", reason,
    }, matched.version)))
    expect(business.status).toBe("success")
    const located = JSON.parse(await psql(call("select_locations", {
      enquiryId: enquiry, locationIds: [], create: true, locationName: "Revoke yard", country: "United Kingdom", reason,
    }, business.version)))
    expect(located.status).toBe("success")
    const prepared = JSON.parse(await psql(call("prepare_offer", {
      enquiryId: enquiry, planVersionId: plan, guardLocationIds: [], reason,
    }, located.version)))
    expect(prepared.status).toBe("success")
    const subscription = await psql(`select id::text || '|' || record_version::text from public.commercial_subscriptions where business_id = (select business_id from public.onboarding_requests where enquiry_id = '${enquiry}')`)
    const [subscriptionId, version] = subscription.split("|")
    const approvedContract = await psql(`select count(*) from admin_private.communication_templates where template_key = 'TELLOYA_OFFER' and status = 'APPROVED' and body_text_template = admin_private.telloya_offer_composer_contract_body_v1()`)
    if (approvedContract === "0") {
      const draft = await psql("select id::text || '|' || record_version::text from admin_private.communication_templates where template_key = 'TELLOYA_OFFER' and status = 'DRAFT' order by version desc limit 1")
      const [templateId, templateVersion] = draft.split("|")
      await psql(`update public.admin_sessions set created_at = now() where token_hash = '${token}'`)
      const approved = JSON.parse(await psql(`select public.admin_settings_command_v1('${token}', '${randomUUID()}'::uuid, 'approve_template_draft', jsonb_build_object('id', '${templateId}'), ${templateVersion})::text`))
      expect(approved.status).toBe("success")
    }
    await psql("insert into admin_private.telloya_offer_mail_control(singleton, mail_enabled) values (true, true) on conflict (singleton) do update set mail_enabled = true")
    const grantRef = `grant_${randomUUID().replaceAll("-", "")}`
    await psql(`insert into admin_private.telloya_offer_mail_test_owner_grants(
      grant_ref, purpose, bound_customer_id, bound_email_hash, enabled, expires_at, note
    ) values (
      '${grantRef}', 'telloya_offer_mail_test', '${customerId}'::uuid,
      md5(admin_private.normalize_email_v1('${email}')), true, now() + interval '1 hour', 'disposable'
    )`)
    const provisioned = JSON.parse(await psql(
      `select public.telloya_offer_mail_test_recipient_provision_v1('${grantRef}', '${randomUUID()}'::uuid, '${customerId}'::uuid, '${email}', 'disposable')::text`,
    ))
    expect(provisioned).toMatchObject({ status: "success", enabled: true })

    const queueSql = `select public.telloya_offer_mail_v1('${token}', '${randomUUID()}'::uuid, '${subscriptionId}'::uuid, ${version}, 'https://customer.profilerelaunch.com')::text;`
    const revokeSql = `select public.telloya_offer_mail_test_recipient_command_v1('${token}', '${randomUUID()}'::uuid, 'revoke', jsonb_build_object('customerId', '${customerId}', 'expectedVersion', ${provisioned.version}))::text;`
    const queueSession = heldSession()
    const revokeSession = heldSession()
    try {
      await queueSession.query("BEGIN;")
      await revokeSession.query("BEGIN;")
      const queuePromise = queueSession.query(queueSql)
      const revokePromise = revokeSession.query(revokeSql)
      const first = await Promise.race([
        queuePromise.then(result => ({ who: "queue" as const, result })),
        revokePromise.then(result => ({ who: "revoke" as const, result })),
      ])
      const secondPromise = first.who === "queue" ? revokePromise : queuePromise
      if (first.who === "queue") await queueSession.query("COMMIT;")
      else await revokeSession.query("COMMIT;")
      const secondResult = await secondPromise
      if (first.who === "queue") await revokeSession.query("COMMIT;")
      else await queueSession.query("COMMIT;")

      const parse = (result: { stdout: string; stderr: string }) => {
        const text = result.stdout
        const start = text.indexOf("{")
        const end = text.lastIndexOf("}")
        if (start < 0 || end < start) throw new Error(`expected JSON\nSTDOUT:\n${text}\nSTDERR:\n${result.stderr}`)
        return JSON.parse(text.slice(start, end + 1)) as { status: string; reason?: string; enabled?: boolean }
      }
      const firstParsed = parse(first.result)
      const secondParsed = parse(secondResult)
      const byWho = first.who === "queue"
        ? { queue: firstParsed, revoke: secondParsed }
        : { queue: secondParsed, revoke: firstParsed }
      expect(byWho.revoke).toMatchObject({ status: "success", enabled: false })
      expect(["queued", "denied"]).toContain(byWho.queue.status)
      if (byWho.queue.status === "denied") {
        expect(byWho.queue.reason).toBe("test_recipient_not_allowed")
        expect(await psql(`select count(*) from public.communications where commercial_subscription_id = '${subscriptionId}'`)).toBe("0")
      } else {
        expect(await psql(`select count(*) from public.communications where commercial_subscription_id = '${subscriptionId}'`)).toBe("1")
      }
      expect(await psql(
        `select admin_private.telloya_offer_mail_test_recipient_permitted_v1('${customerId}'::uuid, admin_private.normalize_email_v1('${email}'))::text`,
      )).toBe("false")
    } finally {
      queueSession.end()
      revokeSession.end()
      await psql("delete from admin_private.telloya_offer_mail_control")
    }
  }, 60000)
})

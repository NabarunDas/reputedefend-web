import { readFileSync, readdirSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  assessDevPaymentSchedule,
  observeDevPaymentWorkflow,
  PAYMENT_SCHEDULER,
} from "./payment-schedule"
import {
  DEV_PAYMENT_HEARTBEAT_FAILURE_CONDITIONS,
  DEV_PAYMENT_IDLE_HEARTBEAT,
  devPaymentScheduleUrl,
} from "./dev-payment-schedule"

const recovery = readFileSync(new URL("../../../../supabase/dev-only/dev_payment_event_recovery_v1.sql", import.meta.url), "utf8")
const schedule = readFileSync(new URL("../../../../supabase/dev-only/dev_payment_event_schedule.sql", import.meta.url), "utf8")
const preflight = readFileSync(new URL("../../../../supabase/dev-only/dev_payment_event_preflight.sql", import.meta.url), "utf8")
const productionRecovery = readFileSync(new URL("../../../../supabase/dev-only/production_payment_event_recovery_v1.sql", import.meta.url), "utf8")
const productionSchedule = readFileSync(new URL("../../../../supabase/dev-only/production_payment_event_schedule.sql", import.meta.url), "utf8")

describe("DEV payment schedule target", () => {
  it("accepts only the develop Admin preview origin", () => {
    expect(devPaymentScheduleUrl("https://profilerelaunch-admin-git-develop-clientcove.vercel.app")).toBe(
      "https://profilerelaunch-admin-git-develop-clientcove.vercel.app/api/internal/jobs/dev-payment-events",
    )
  })

  it("refuses production, other previews, and a secret in the URL", () => {
    expect(devPaymentScheduleUrl("https://admin.profilerelaunch.com")).toBeNull()
    expect(devPaymentScheduleUrl("https://profilerelaunch.com")).toBeNull()
    expect(devPaymentScheduleUrl("https://dev-hooks.profilerelaunch.com")).toBeNull()
    expect(devPaymentScheduleUrl("https://profilerelaunch-admin.vercel.app")).toBeNull()
    expect(devPaymentScheduleUrl("https://profilerelaunch-customer-git-develop-clientcove.vercel.app")).toBeNull()
    expect(devPaymentScheduleUrl("http://profilerelaunch-admin-git-develop-clientcove.vercel.app")).toBeNull()
    expect(devPaymentScheduleUrl("https://profilerelaunch-admin-git-develop-clientcove.vercel.app/api/internal/jobs/dev-payment-events")).toBeNull()
    expect(devPaymentScheduleUrl("https://profilerelaunch-admin-git-develop-clientcove.vercel.app?x-vercel-protection-bypass=secret")).toBeNull()
  })

  it("keeps the emergency GitHub dispatch on the same develop Admin origin", () => {
    const workflow = readFileSync(new URL("../../../../.github/workflows/dev-payment-event-worker.yml", import.meta.url), "utf8")
    expect(workflow).not.toMatch(/schedule:|cron:/)
    expect(workflow).toContain("github.ref == 'refs/heads/main' || github.ref == 'refs/heads/develop'")
    expect(workflow).toContain("https://profilerelaunch-admin-git-develop-[a-z0-9-]+\\.vercel.app")
    expect(workflow).toContain("x-vercel-protection-bypass")
    expect(workflow).not.toMatch(/--location|-L |x-vercel-protection-bypass=/)
    expect(workflow).not.toMatch(/echo .*(WORKER_SECRET|BYPASS|PREVIEW_ORIGIN)/)
  })

  it("documents pg_cron as the idle wake, matching mail's database heartbeat", () => {
    expect(DEV_PAYMENT_IDLE_HEARTBEAT).toEqual({
      scheduler: "pg_cron",
      httpTransport: "extensions.http",
      workflow: "dev-payment-event-worker.yml",
      cadenceSeconds: 1800,
      cron: "*/30 * * * *",
      cronJobName: "dev-payment-event-recovery",
      recoveryFunction: "dev_payment_event_recovery_v1",
      routePath: "/api/internal/jobs/dev-payment-events",
      defaultBranchOnly: true,
      idleDatabaseWake: true,
      emptyQueueHttpWake: true,
      scheduleInstalled: false,
      webhookWake: "settlement_events_only",
    })
    expect(DEV_PAYMENT_HEARTBEAT_FAILURE_CONDITIONS).toEqual([
      "pg_cron_uninstalled_or_job_missing",
      "http_extension_uninstalled_or_non_2xx",
      "vault_credentials_missing_or_invalid",
      "preview_protection_intercepted_authenticated_request",
      "develop_preview_origin_stale",
      "worker_gate_closed",
      "no_settlement_webhook_in_the_gap",
    ])
    const workflow = readFileSync(new URL("../../../../.github/workflows/dev-payment-event-worker.yml", import.meta.url), "utf8")
    expect(workflow).toContain("No schedule.")
    expect(workflow).toContain("/api/internal/jobs/dev-payment-events")
    expect(workflow).not.toMatch(/cron\.schedule/)
    expect(workflow).not.toContain("/api/internal/jobs/dev-mail-dispatch")
    expect(assessDevPaymentSchedule(observeDevPaymentWorkflow(workflow, { defaultBranch: "main", onDefaultBranch: true }))).toEqual({
      scheduled: false,
      reason: "database_recovery",
    })
    const cron = `${workflow}\n  schedule:\n    - cron: "*/30 * * * *"\n`
    expect(assessDevPaymentSchedule(observeDevPaymentWorkflow(cron, { defaultBranch: "main", onDefaultBranch: true }))).toEqual({
      scheduled: false,
      reason: "github_schedule_refused",
    })
    const vercel = readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")
    expect(vercel).not.toContain("crons")
    const mailSchedule = readFileSync(new URL("../../../../supabase/dev-only/dev_mail_dispatch_schedule.sql", import.meta.url), "utf8")
    expect(mailSchedule).toContain("cron.schedule")
    expect(mailSchedule).toContain("dev-mail-dispatch-recovery")
    expect(mailSchedule).not.toContain("dev-payment-events")
    expect(mailSchedule).not.toContain("dev-payment-event-recovery")
  })
})

describe("DEV payment pg_cron source-only SQL", () => {
  it("keeps recovery, schedule, and preflight out of the migration chain", () => {
    const migrations = readdirSync(new URL("../../../../supabase/migrations", import.meta.url))
    expect(migrations.some(name => name.includes("dev_payment_event_recovery"))).toBe(false)
    expect(migrations.some(name => name.includes("dev_payment_event_schedule"))).toBe(false)
    expect(recovery).toContain("NOT a migration")
    expect(schedule).toContain("NOT a migration")
    expect(preflight).toContain("NOT a migration")
    expect(recovery).not.toContain("supabase/migrations")
    expect(schedule).not.toContain("supabase/migrations")
  })

  it("stores Vault names, never secrets, and wakes with HTTP GET", () => {
    expect(recovery).toContain("dev_payment_event_url")
    expect(recovery).toContain("dev_payment_event_bearer")
    expect(recovery).toContain("dev_payment_event_bypass")
    expect(recovery).toContain("extensions.http")
    expect(recovery).toContain("extensions.http_set_curlopt")
    expect(recovery).toContain("CURLOPT_TIMEOUT_MS")
    expect(recovery).not.toContain("net.http_get")
    expect(recovery).not.toContain("net.http_post")
    expect(recovery).toContain("x-vercel-protection-bypass")
    expect(recovery).not.toMatch(/x-vercel-protection-bypass=/)
    expect(recovery).not.toMatch(/Bearer [A-Za-z0-9]/)
    expect(recovery).toContain("SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1")
    expect(recovery).not.toContain("FROM net._http_response")
    expect(recovery).not.toContain("WHERE url")
    expect(recovery).toContain("'SELECT public.dev_payment_event_recovery_v1()'")
    expect(schedule).toContain("public.dev_payment_event_reschedule_v1()")
    expect(schedule).not.toMatch(/Bearer [A-Za-z0-9]/)
    expect(schedule).not.toContain("decrypted_secret")
    expect(schedule).toContain("dev_payment_event_bearer")
    expect(schedule).toContain("1800")
    expect(schedule).toContain("*/30 * * * *")
  })

  it("HTTP-wakes on an empty eligible set after activation, unlike mail", () => {
    expect(recovery).toContain("wake', 'not_installed'")
    expect(recovery).toContain("wake', 'paused'")
    expect(recovery).toContain("wake', 'completed'")
    expect(recovery).toContain("extensions.http")
    expect(recovery).not.toContain("wake', 'not_needed'")
    const fn = recovery.indexOf("CREATE FUNCTION public.dev_payment_event_recovery_v1")
    const empty = recovery.indexOf("wake', 'not_installed'", fn)
    const network = recovery.lastIndexOf("extensions.http")
    expect(fn).toBeGreaterThan(0)
    expect(empty).toBeGreaterThan(fn)
    expect(network).toBeGreaterThan(0)
  })

  it("protects historical pending test payments and preserves mail", () => {
    expect(recovery).toContain("dev_payment_legacy_hold")
    expect(recovery).toContain("legacy_hold")
    expect(recovery).toContain("before_activation")
    expect(schedule).toContain("INSERT INTO admin_private.dev_payment_legacy_hold")
    expect(schedule).toContain("general dispatch schedule changed")
    expect(schedule).toContain("pack retry schedule changed")
    expect(schedule).toContain("general dispatch activation changed")
    expect(schedule).not.toMatch(/cron\.schedule\(\s*'dev-mail-dispatch-recovery'/)
    expect(schedule).not.toContain("dev_mail_dispatch_recovery_v1")
    expect(schedule).not.toMatch(/insert\s+into\s+admin_private\.dev_mail_dispatch_activation/i)
    expect(recovery).not.toContain("dev_mail_dispatch_bearer")
    expect(recovery).toContain("Do not reuse mail Vault names")
    expect(preflight).toContain("dev-mail-dispatch-recovery")
    expect(preflight).toContain("dev_mail_dispatch_bearer")
    expect(preflight).not.toMatch(/^\s*(insert|update|delete)\b/im)
    expect(preflight).not.toContain("cron.schedule")
    expect(preflight).not.toContain("cron.unschedule")
    expect(preflight).not.toMatch(/SELECT\s+decrypted_secret/i)
    expect(preflight).not.toMatch(/Bearer [A-Za-z0-9]/)
  })

  it("does not revoke pg_net tables and keeps payment HTTP on extensions.http", () => {
    expect(recovery).toContain("REVOKE ALL ON TABLE admin_private.dev_payment_event_http")
    expect(recovery).toContain("REVOKE ALL ON TABLE admin_private.dev_payment_legacy_hold")
    expect(recovery).not.toContain("REVOKE ALL ON TABLE net.http_request_queue")
    expect(recovery).not.toContain("REVOKE ALL ON TABLE net._http_response")
    expect(recovery).toContain("postgres cannot revoke")
    expect(schedule).toContain("http extension is not installed")
    expect(recovery).toContain("pg_try_advisory_xact_lock")
    expect(recovery).toContain("status_code integer NOT NULL")
    expect(recovery).not.toContain("request_id bigint")
    expect(recovery).toContain("GRANT EXECUTE ON FUNCTION public.dev_payment_event_recovery_v1() TO service_role")
    expect(recovery).not.toContain("GRANT EXECUTE ON FUNCTION public.dev_payment_event_recovery_v1()\n  TO anon")
    expect(recovery).toContain("profilerelaunch-admin-git-develop-")
    const mail = readFileSync(new URL("../../../../supabase/migrations/20261029010000_dev_mail_shared_dispatch_v1.sql", import.meta.url), "utf8")
    expect(mail).toContain("net.http_get")
  })

  it("holds commercial invoices, subscriptions, and queued payment confirmations", () => {
    expect(recovery).toContain("dev_payment_confirmation_legacy_hold")
    expect(recovery).toContain("dev_payment_confirmation_block_reason_v1")
    expect(recovery).toContain("PAYMENT_CONFIRMATION")
    expect(recovery).toContain("TELLOYA_PAYMENT_CONFIRMATION")
    expect(recovery).toContain("commercial_payment_invoice_candidates_v1")
    expect(recovery).toContain("commercial_payment_invoice_claim_v1")
    expect(schedule).toContain("invoice.paid")
    expect(schedule).toContain("customer.subscription.updated")
    expect(schedule).toContain("INSERT INTO admin_private.dev_payment_confirmation_legacy_hold")
    expect(preflight).toContain("pending_commercial_receipts")
    expect(preflight).toContain("pending_queued_confirmations")
  })

  it("requires disabling the GitHub scheduler on default main before activating pg_cron", () => {
    const install = readFileSync(new URL("../../docs/dev-payment-scheduler-install.md", import.meta.url), "utf8")
    expect(install).toContain("GitHub Actions schedules run only from the repository default branch (`main`)")
    expect(install).toMatch(/Changing `develop` \(or this PR branch\) does not disable the existing GitHub\s+scheduler/)
    expect(install).toContain("Disable the existing GitHub scheduler on the default branch `main` first")
    expect(install).toContain("Do not apply `dev_payment_event_schedule.sql` until")
    expect(schedule).toContain("Do not apply this file until the GitHub scheduler on the default")
    expect(schedule).toContain("Changing develop alone does not stop it")
  })

  it("validates supported cadence, active cron, and fresh heartbeat after activation", () => {
    expect(recovery).toContain("'cronActive'")
    expect(recovery).toContain("'supportedCadence'")
    expect(recovery).toContain("'heartbeat'")
    expect(recovery).toContain("'httpFresh'")
    expect(recovery).toContain("'lastHttpStatus'")
    expect(recovery).toContain("AND active IS TRUE")
    expect(recovery).toContain("v_heartbeat := 'fresh'")
    expect(recovery).toContain("v_heartbeat := 'stale'")
  })
})

describe("Production payment scheduler preparation", () => {
  it("uses the same design at 300 seconds and refuses to install", () => {
    expect(PAYMENT_SCHEDULER.production.defaultCadenceSeconds).toBe(300)
    expect(productionRecovery).toContain("NOT a migration")
    expect(productionRecovery).toContain("production_payment_event_url")
    expect(productionRecovery).toContain("production_payment_event_bearer")
    expect(productionRecovery).toContain("livemode' = 'true'")
    expect(productionRecovery).toContain("https://admin.profilerelaunch.com/api/internal/jobs/payment-events")
    expect(productionRecovery).toContain("extensions.http")
    expect(productionRecovery).not.toContain("net.http_get")
    expect(productionRecovery).not.toContain("dev_payment_event_bearer")
    expect(productionRecovery).not.toContain("dev_mail_dispatch_bearer")
    expect(productionRecovery).toContain("payment-event-recovery")
    expect(productionSchedule).toContain("RAISE EXCEPTION 'production_payment_event_schedule: not activated in this change'")
    expect(productionSchedule).toContain("300-second default cadence")
    expect(productionSchedule).not.toContain("cron.schedule")
    expect(productionRecovery).toContain("production_payment_schedule_approval")
    expect(productionRecovery).toContain("'unapproved'")
    expect(productionRecovery).not.toContain("REVOKE ALL ON TABLE net.http_request_queue")
    expect(productionSchedule).toContain("production_payment_event_reschedule_v1() also refuses")
    expect(productionSchedule).not.toMatch(/INSERT INTO admin_private\.production_payment_schedule_approval/i)
    expect(productionRecovery).not.toMatch(/INSERT INTO admin_private\.production_payment_schedule_approval/i)
  })
})

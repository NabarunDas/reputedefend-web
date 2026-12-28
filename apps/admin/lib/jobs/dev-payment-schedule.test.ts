import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  DEV_PAYMENT_HEARTBEAT_FAILURE_CONDITIONS,
  DEV_PAYMENT_IDLE_HEARTBEAT,
  devPaymentScheduleUrl,
} from "./dev-payment-schedule"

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

  it("keeps the GitHub schedule on the same develop Admin origin", () => {
    const workflow = readFileSync(new URL("../../../../.github/workflows/dev-payment-event-worker.yml", import.meta.url), "utf8")
    expect(workflow).toContain('cron: "*/30 * * * *"')
    expect(workflow).toContain("github.ref == 'refs/heads/main' || github.ref == 'refs/heads/develop'")
    expect(workflow).toContain("https://profilerelaunch-admin-git-develop-[a-z0-9-]+\\.vercel\\.app")
    expect(workflow).toContain("x-vercel-protection-bypass")
    expect(workflow).not.toMatch(/--location|-L |x-vercel-protection-bypass=/)
    expect(workflow).not.toMatch(/echo .*(WORKER_SECRET|BYPASS|PREVIEW_ORIGIN)/)
  })

  it("documents GitHub Actions as the idle wake, unlike mail's pg_cron heartbeat", () => {
    expect(DEV_PAYMENT_IDLE_HEARTBEAT).toEqual({
      scheduler: "github_actions",
      workflow: "dev-payment-event-worker.yml",
      cadenceSeconds: 1800,
      cron: "*/30 * * * *",
      routePath: "/api/internal/jobs/dev-payment-events",
      defaultBranchOnly: true,
      idleDatabaseWake: false,
      webhookWake: "settlement_events_only",
    })
    expect(DEV_PAYMENT_HEARTBEAT_FAILURE_CONDITIONS).toEqual([
      "github_schedule_skipped_or_delayed",
      "github_actions_disabled_or_secrets_missing",
      "preview_protection_intercepted_authenticated_request",
      "develop_preview_origin_stale",
      "worker_gate_closed",
      "no_settlement_webhook_in_the_gap",
    ])
    const workflow = readFileSync(new URL("../../../../.github/workflows/dev-payment-event-worker.yml", import.meta.url), "utf8")
    expect(workflow).toContain("GitHub runs this only from the default branch, which is main.")
    expect(workflow).toContain("/api/internal/jobs/dev-payment-events")
    expect(workflow).not.toMatch(/cron\.schedule/)
    expect(workflow).not.toContain("/api/internal/jobs/dev-mail-dispatch")
    const vercel = readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")
    expect(vercel).not.toContain("crons")
    const mailSchedule = readFileSync(new URL("../../../../supabase/dev-only/dev_mail_dispatch_schedule.sql", import.meta.url), "utf8")
    expect(mailSchedule).toContain("cron.schedule")
    expect(mailSchedule).toContain("dev-mail-dispatch-recovery")
    expect(mailSchedule).not.toContain("dev-payment-events")
  })
})

import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  DEFAULT_DEV_PAYMENT_CADENCE_SECONDS,
  DEFAULT_PRODUCTION_PAYMENT_CADENCE_SECONDS,
  DEV_PAYMENT_IDLE_CRON,
  parsePaymentCadenceSeconds,
  paymentLateAfterSeconds,
  PAYMENT_SCHEDULER,
  PRODUCTION_PAYMENT_PREPARED_CRON,
} from "./payment-schedule"

describe("payment scheduler cadence", () => {
  it("defaults DEV to 1800 seconds and Production to 300 seconds", () => {
    expect(DEFAULT_DEV_PAYMENT_CADENCE_SECONDS).toBe(1800)
    expect(DEFAULT_PRODUCTION_PAYMENT_CADENCE_SECONDS).toBe(300)
    expect(parsePaymentCadenceSeconds(undefined, "dev")).toBe(1800)
    expect(parsePaymentCadenceSeconds("", "dev")).toBe(1800)
    expect(parsePaymentCadenceSeconds(undefined, "production")).toBe(300)
    expect(parsePaymentCadenceSeconds("", "production")).toBe(300)
  })

  it("accepts a temporary DEV cadence without falling back to the Production default", () => {
    expect(parsePaymentCadenceSeconds("300", "dev")).toBe(300)
    expect(parsePaymentCadenceSeconds("120", "dev")).toBe(120)
    expect(parsePaymentCadenceSeconds("3600", "dev")).toBe(3600)
    expect(parsePaymentCadenceSeconds("30", "dev")).toBe(1800)
    expect(parsePaymentCadenceSeconds("86400", "dev")).toBe(1800)
    expect(parsePaymentCadenceSeconds("not-a-number", "dev")).toBe(1800)
  })

  it("accepts a Production cadence override and rejects values outside the shared range", () => {
    expect(parsePaymentCadenceSeconds("1800", "production")).toBe(1800)
    expect(parsePaymentCadenceSeconds("60", "production")).toBe(60)
    expect(parsePaymentCadenceSeconds("30", "production")).toBe(300)
    expect(parsePaymentCadenceSeconds("86400", "production")).toBe(300)
  })

  it("derives heartbeat lateness from the configured cadence", () => {
    expect(paymentLateAfterSeconds(1800)).toBe(3600)
    expect(paymentLateAfterSeconds(300)).toBe(600)
    expect(paymentLateAfterSeconds(120)).toBe(240)
  })
})

describe("payment scheduler lane isolation", () => {
  it("keeps separate workers, credentials, routes and activation", () => {
    expect(PAYMENT_SCHEDULER.dev.workerName).toBe("dev-payment-events")
    expect(PAYMENT_SCHEDULER.production.workerName).toBe("payment-events")
    expect(PAYMENT_SCHEDULER.dev.cadenceEnv).toBe("DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS")
    expect(PAYMENT_SCHEDULER.production.cadenceEnv).toBe("PAYMENT_EVENT_WORKER_CADENCE_SECONDS")
    expect(PAYMENT_SCHEDULER.dev.routePath).not.toBe(PAYMENT_SCHEDULER.production.routePath)
    expect(PAYMENT_SCHEDULER.dev.scheduleInstalled).toBe(true)
    expect(PAYMENT_SCHEDULER.production.scheduleInstalled).toBe(false)
    expect(PAYMENT_SCHEDULER.dev.idleScheduler).toBe("github_actions")
    expect(PAYMENT_SCHEDULER.production.idleScheduler).toBe("uninstalled")
    expect(PAYMENT_SCHEDULER.dev.webhookWake).toBe("settlement_events_only")
    expect(PAYMENT_SCHEDULER.production.webhookWake).toBe("settlement_events_only")
  })

  it("matches the installed DEV GitHub idle cron and leaves Production unscheduled", () => {
    expect(DEV_PAYMENT_IDLE_CRON).toBe("*/30 * * * *")
    expect(PRODUCTION_PAYMENT_PREPARED_CRON).toBe("*/5 * * * *")
    const workflow = readFileSync(new URL("../../../../.github/workflows/dev-payment-event-worker.yml", import.meta.url), "utf8")
    expect(workflow).toContain(`cron: "${DEV_PAYMENT_IDLE_CRON}"`)
    expect(workflow).toContain(PAYMENT_SCHEDULER.dev.routePath)
    expect(workflow).not.toContain(PAYMENT_SCHEDULER.production.routePath)
    expect(workflow).not.toContain("secrets.PAYMENT_EVENT_WORKER_SECRET")
    const workflows = readdirSync(new URL("../../../../.github/workflows", import.meta.url))
    expect(workflows.filter(name => name.includes("payment"))).toEqual(["dev-payment-event-worker.yml"])
    const vercel = readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")
    expect(vercel).not.toContain("crons")
    expect(vercel).not.toContain("payment-events")
    const webhook = readFileSync(new URL("../payments/webhook.ts", import.meta.url), "utf8")
    expect(webhook).toContain("runDevPaymentEventWorker")
    expect(webhook).not.toContain("runProductionPaymentEvent")
    expect(webhook).not.toContain("productionPaymentEventWorkerBlock")
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { jobWorkerConfig } from "./config"
import {
  parseProductionPaymentCadenceSeconds,
  parseProductionPaymentLateAfterSeconds,
  PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED,
  productionPaymentEventWorkerBlock,
  runProductionPaymentEventRequest,
} from "./payment-events"

const secret = "p".repeat(32)
const production = {
  VERCEL_ENV: "production",
  SUPABASE_URL: "https://cxwwekdzkkjjbiyofrov.supabase.co",
  PAYMENT_EVENT_WORKER_ENABLED: "true",
  PAYMENT_EVENT_WORKER_SECRET: secret,
  PAYMENT_EVENT_WORKER_CADENCE_SECONDS: "300",
  PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED: "true",
  JOB_WORKER_ENABLED: "true",
  CRON_SECRET: "c".repeat(32),
}

function apply(values: Record<string, string>) {
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value)
}

beforeEach(() => {
  vi.unstubAllEnvs()
})
afterEach(() => vi.unstubAllEnvs())

describe("Production payment event worker gate", () => {
  it("stays uninstalled even when Production credentials and enable flags are present", () => {
    expect(PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED).toBe(false)
    expect(productionPaymentEventWorkerBlock(production)).toBe("uninstalled")
    expect(productionPaymentEventWorkerBlock({
      ...production,
      PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED: undefined,
    })).toBe("uninstalled")
    expect(productionPaymentEventWorkerBlock({
      ...production,
      VERCEL_ENV: "preview",
    })).toBe("wrong_environment")
    expect(productionPaymentEventWorkerBlock({
      ...production,
      SUPABASE_URL: undefined,
    })).toBe("wrong_project")
    expect(productionPaymentEventWorkerBlock({
      ...production,
      SUPABASE_URL: "https://zxrpyhqjlkkyjphctiam.supabase.co",
    })).toBe("wrong_project")
  })

  it("does not let DEV payment flags or the generic job worker open Production reconciliation", () => {
    expect(productionPaymentEventWorkerBlock({
      VERCEL_ENV: "production",
      DEV_PAYMENT_EVENT_WORKER_ENABLED: "true",
      DEV_PAYMENT_EVENT_WORKER_SECRET: "d".repeat(32),
      DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS: "1800",
    })).toBe("wrong_project")
    expect(productionPaymentEventWorkerBlock({
      ...production,
      DEV_PAYMENT_EVENT_WORKER_ENABLED: "true",
      DEV_PAYMENT_EVENT_WORKER_SECRET: "d".repeat(32),
      DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS: "1800",
    })).toBe("uninstalled")
    expect(jobWorkerConfig({
      ...production,
      DEV_PAYMENT_EVENT_WORKER_ENABLED: "true",
    }).enabled).toBe(true)
    expect(jobWorkerConfig({
      ...production,
      DEV_PAYMENT_EVENT_WORKER_ENABLED: "true",
    }).workerName).toBe("admin-jobs")
  })

  it("defaults the Production cadence to 300 seconds and derives lateness from it", () => {
    expect(parseProductionPaymentCadenceSeconds({})).toBe(300)
    expect(parseProductionPaymentCadenceSeconds({ PAYMENT_EVENT_WORKER_CADENCE_SECONDS: "1800" })).toBe(1800)
    expect(parseProductionPaymentCadenceSeconds({ JOB_WORKER_CADENCE_SECONDS: "86400" })).toBe(300)
    expect(parseProductionPaymentLateAfterSeconds(300)).toBe(600)
    expect(parseProductionPaymentLateAfterSeconds(1800)).toBe(3600)
  })
})

describe("Production payment event route", () => {
  function req(authorization?: string) {
    return new NextRequest("https://admin.profilerelaunch.com/api/internal/jobs/payment-events", {
      headers: authorization ? { authorization } : {},
    })
  }

  it("refuses before any work, including when a bearer is presented", async () => {
    apply(production)
    const response = await runProductionPaymentEventRequest(req(`Bearer ${secret}`))
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ status: "disabled", reason: "uninstalled" })
  })

  it("refuses a Preview caller before treating it as Production", async () => {
    apply({ ...production, VERCEL_ENV: "preview" })
    const response = await runProductionPaymentEventRequest(req(`Bearer ${secret}`))
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ status: "disabled", reason: "wrong_environment" })
  })
})

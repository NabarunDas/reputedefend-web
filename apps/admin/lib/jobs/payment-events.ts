import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "../access"
import { productionDeploymentIdentityHolds } from "../../../../lib/isolation/resources"
import type { EnvMap } from "./config"
import {
  parsePaymentCadenceSeconds,
  paymentLateAfterSeconds,
  PAYMENT_SCHEDULER,
} from "./payment-schedule"

export const PAYMENT_EVENT_WORKER_NAME = PAYMENT_SCHEDULER.production.workerName

/**
 * Code latch for Batch 2. Environment flags and secrets alone cannot open
 * Production payment reconciliation while this is false. Flip only when the
 * Production schedule is deliberately installed.
 */
export const PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED = false

const reply = (body: Record<string, unknown>, status = 200) =>
  NextResponse.json(body, { status, headers: privateResponseHeaders })

/**
 * Closed unless Production, the Batch 2 schedule latch, the enable flag and a
 * dedicated secret all agree. DEV payment flags never open this lane. The
 * generic admin-jobs worker is a separate gate.
 */
export function productionPaymentEventWorkerBlock(env: EnvMap = process.env): string | null {
  parsePaymentCadenceSeconds(env.PAYMENT_EVENT_WORKER_CADENCE_SECONDS, "production")
  const installed = env.PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED === "true"
  const enabled = env.PAYMENT_EVENT_WORKER_ENABLED === "true"
  const secret = env.PAYMENT_EVENT_WORKER_SECRET
  if (env.VERCEL_ENV !== "production") return "wrong_environment"
  if (!productionDeploymentIdentityHolds({
    vercelEnv: env.VERCEL_ENV,
    supabaseUrl: env.SUPABASE_URL,
  })) return "wrong_project"
  if (!PRODUCTION_PAYMENT_SCHEDULE_ACTIVATED || !installed) return "uninstalled"
  if (!enabled) return "disabled"
  if (!secret || secret.length < 32) return "missing_secret"
  return null
}

export function parseProductionPaymentCadenceSeconds(env: EnvMap = process.env): number {
  return parsePaymentCadenceSeconds(env.PAYMENT_EVENT_WORKER_CADENCE_SECONDS, "production")
}

export function parseProductionPaymentLateAfterSeconds(
  cadence = parseProductionPaymentCadenceSeconds(),
): number {
  return paymentLateAfterSeconds(cadence)
}

export function productionPaymentEventWorkerSecret(env: EnvMap = process.env): string | null {
  const secret = env.PAYMENT_EVENT_WORKER_SECRET
  return secret && secret.length >= 32 ? secret : null
}

/**
 * Production trigger. Refuses before any database call while Batch 2 is
 * uninstalled. This does not process the payment queue and does not consult
 * the bearer until the schedule latch is flipped in a later change.
 */
export async function runProductionPaymentEventRequest(_request: NextRequest): Promise<NextResponse> {
  const block = productionPaymentEventWorkerBlock() ?? "uninstalled"
  if (block === "missing_secret") return reply({ status: "disabled", reason: block }, 503)
  return reply({ status: "disabled", reason: block }, 403)
}

import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { isStripeLiveSecret, isStripeTestSecret, isStripeWebhookSecret, type PaymentEnv } from "../../../../lib/payments/config"
import type { PaymentProvider } from "../../../../lib/payments/provider"
import { commercialPaymentSettlementEnabled, commercialPaymentVerificationEnabled } from "../../../../lib/payments/commercial-settlement"
import { refuseDevOperation } from "../../../../lib/isolation/dev-operations"
import { DEV_EVIDENCE_BUCKET } from "../../../../lib/isolation/resources"
import { isDevSupabaseUrl } from "../../../../lib/supabase/projects"
import { processStripeEventHandler } from "../payments/handlers"
import {
  observeCommercialCheckout,
  observeCommercialInvoice,
  retrieveCommercialLifecycleFacts,
  retrieveCommercialSettlementFacts,
} from "../payments/commercial-verification"
import { customerPortalOrigin } from "../auth/config"
import { backend } from "../auth/backend"
import { privateResponseHeaders } from "../access"
import { communicationsSendEnabled } from "../communications/gate"
import { settleDevSendEmailClaim, type DevSendClaim } from "../communications/dev-send"
import type { OutgoingMailProvider } from "../communications/mail"
import { cronAuthorized } from "./config"
import type { JobHandler, JobHandlerResult, JobRpc } from "./model"
import { devStripeClassificationProvider } from "./dev-stripe-one-shot"
import {
  DEFAULT_DEV_PAYMENT_CADENCE_SECONDS as SHARED_DEV_PAYMENT_CADENCE_SECONDS,
  parsePaymentCadenceSeconds,
  paymentLateAfterSeconds,
} from "./payment-schedule"

export const DEV_PAYMENT_EVENT_WORKER_NAME = "dev-payment-events"
export const DEFAULT_DEV_PAYMENT_CADENCE_SECONDS = SHARED_DEV_PAYMENT_CADENCE_SECONDS
const MAX_CLAIMS_PER_RUN = 5

const reply = (body: Record<string, unknown>, status = 200) =>
  NextResponse.json(body, { status, headers: privateResponseHeaders })

/**
 * Closed unless every DEV Preview condition is present. Absence is refusal.
 * The worker's branch-specific secrets are loaded only on a fresh develop deployment.
 * This does not read or enable the production worker.
 */
export function devPaymentEventWorkerBlock(env: PaymentEnv = process.env): string | null {
  const productionResource = refuseDevOperation({
    supabaseUrl: env.SUPABASE_URL,
    evidenceBucket: env.AWS_EVIDENCE_BUCKET,
    stripeSecretKey: env.STRIPE_SECRET_KEY,
  })
  if (productionResource) return productionResource
  if (env.VERCEL_ENV !== "preview") return "wrong_environment"
  if (env.VERCEL_GIT_COMMIT_REF !== "develop") return "wrong_branch"
  if (!isDevSupabaseUrl(env.SUPABASE_URL)) return "wrong_project"
  if (env.AWS_EVIDENCE_BUCKET !== DEV_EVIDENCE_BUCKET) return "wrong_bucket"
  if (env.DEV_PAYMENT_EVENT_WORKER_ENABLED !== "true") return "disabled"
  if (env.PAYMENTS_PROVIDER_MODE !== "stripe_test") return "wrong_mode"
  if (env.STRIPE_LIVE_ACTIVATION) return "live_activation"
  if (!isStripeTestSecret(env.STRIPE_SECRET_KEY) || isStripeLiveSecret(env.STRIPE_SECRET_KEY)) return "wrong_key"
  if (!isStripeWebhookSecret(env.STRIPE_WEBHOOK_SECRET)) return "payments_disabled"
  if (!env.DEV_PAYMENT_EVENT_WORKER_SECRET || env.DEV_PAYMENT_EVENT_WORKER_SECRET.length < 32) return "missing_secret"
  return null
}

/**
 * One extra cadence window after the expected interval, derived from the
 * configured cadence. LATE is the correct signal when the pg_cron idle wake
 * (or a settlement webhook) has not reached the develop Admin preview.
 * Widening this window hides a missed wake; it does not restore the schedule,
 * start a payment, or replay one.
 */
export function parseDevPaymentLateAfterSeconds(cadence = parseDevPaymentCadenceSeconds()): number {
  return paymentLateAfterSeconds(cadence)
}

/** Set only after the reviewed DEV database recovery job and activation row are in place. */
export function devPaymentScheduleInstalled(env: PaymentEnv = process.env): boolean {
  return env.DEV_PAYMENT_EVENT_WORKER_SCHEDULE_INSTALLED === "true"
}

export function parseDevPaymentCadenceSeconds(env: PaymentEnv = process.env): number {
  return parsePaymentCadenceSeconds(env.DEV_PAYMENT_EVENT_WORKER_CADENCE_SECONDS, "dev")
}

export function devPaymentEventWorkerSecret(env: PaymentEnv = process.env): string | null {
  const secret = env.DEV_PAYMENT_EVENT_WORKER_SECRET
  return secret && secret.length >= 32 ? secret : null
}

export class DevPaymentIsolationError extends Error {
  readonly rpcName: string
  constructor(rpcName: string) {
    super("Guard or unrelated work is not allowed on the DEV payment event worker.")
    this.name = "DevPaymentIsolationError"
    this.rpcName = rpcName
  }
}

const allowedRpc = new Set([
  "payment_provider_lane_status_v1",
  "payment_apply_provider_event_v1",
  "payment_confirmation_context_v1",
  "payment_queue_confirmation_v1",
  "commercial_payment_receipt_v1",
  "commercial_payment_preparation_for_session_v1",
  "commercial_payment_preparation_for_price_v1",
  "commercial_payment_invoice_candidates_v1",
  "commercial_payment_invoice_claim_v1",
  "commercial_payment_settle_initial_invoice_v1",
  "telloya_queue_payment_confirmation_v1",
  "commercial_payment_settle_renewal_invoice_v1",
  "commercial_payment_record_payment_failure_v1",
  "commercial_payment_apply_subscription_lifecycle_v1",
])

export function fenceDevPaymentRpc(rpc: JobRpc): JobRpc {
  return {
    async rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
      if (!allowedRpc.has(name)) throw new DevPaymentIsolationError(name)
      return rpc.rpc<T>(name, args ?? {})
    },
  }
}

/** True when this Checkout must stay queued for a separately gated Guard worker. */
export async function checkoutSessionIsGuard(
  provider: Pick<PaymentProvider, "retrieveCheckout">,
  objectId: string,
): Promise<boolean> {
  const session = await provider.retrieveCheckout(objectId)
  if (!session || session.livemode) return true
  return session.mode === "subscription" || Boolean(session.metadata.guardSubscriptionId)
}

type ClaimResult = {
  status?: string
  reason?: string
  eventId?: string
  eventType?: string
  objectId?: string
  jobId?: string
  jobType?: string
  idempotencyKey?: string
  payload?: Record<string, unknown>
  leaseToken?: string
  attempts?: number
  maxAttempts?: number
  jobStatus?: string
}

type Candidate = { eventId?: string; eventType?: string; objectId?: string }

/** Checkout must link the PaymentIntent before settlement, or an intent with no metadata is ignored. */
export function orderDevPaymentCandidates(events: Candidate[]): Candidate[] {
  const rank = (event: Candidate) => {
    const type = event.eventType || ""
    if (type.startsWith("checkout.session.")) return 0
    if (type.startsWith("invoice.")) return 1
    if (type.startsWith("payment_intent.")) return 2
    return 3
  }
  return [...events].sort((left, right) => rank(left) - rank(right))
}

export type DevPaymentRunCounts = {
  claimed: number
  succeeded: number
  retried: number
  deadLettered: number
  released: number
  skipped: number
  confirmationSent: number
}

const emptyCounts = (): DevPaymentRunCounts => ({
  claimed: 0, succeeded: 0, retried: 0, deadLettered: 0, released: 0, skipped: 0, confirmationSent: 0,
})

async function heartbeat(
  rpc: JobRpc,
  phase: "start" | "complete" | "success" | "error",
  error: string | null,
) {
  const cadence = parseDevPaymentCadenceSeconds()
  const deployment = process.env.VERCEL_DEPLOYMENT_ID
  await rpc.rpc("job_heartbeat_v1", {
    p_worker: DEV_PAYMENT_EVENT_WORKER_NAME,
    p_environment: "preview",
    p_phase: phase,
    p_error: error,
    p_deployment: deployment ? deployment.slice(0, 80) : null,
    p_expected_interval: cadence,
    p_late_after: parseDevPaymentLateAfterSeconds(cadence),
  })
}

async function settleClaim(input: {
  rpc: JobRpc
  claim: ClaimResult
  handler: JobHandler
  abandonAfterHandler: boolean
}): Promise<"succeeded" | "retry" | "dead_letter" | "released" | "skipped"> {
  const claim = input.claim
  if (!claim.jobId || !claim.leaseToken || !claim.idempotencyKey || !claim.payload || claim.jobType !== "PROCESS_STRIPE_EVENT") {
    return "skipped"
  }
  const fenced = fenceDevPaymentRpc(input.rpc)
  let result: JobHandlerResult
  try {
    result = await input.handler.execute({
      idempotencyKey: claim.idempotencyKey,
      payload: claim.payload,
      rpc: fenced,
    })
  } catch (error) {
    const isolated = error instanceof DevPaymentIsolationError
    if (isolated) {
      const released = await input.rpc.rpc<{ status?: string }>("dev_payment_event_release_v1", {
        p_job: claim.jobId,
        p_lease: claim.leaseToken,
        p_reason: "Guard-linked Stripe event was released without applying a payment.",
      })
      return released.status === "success" ? "released" : "skipped"
    }
    const failed = await input.rpc.rpc<{ status?: string; jobStatus?: string }>("job_fail_v1", {
      p_job: claim.jobId,
      p_lease: claim.leaseToken,
      p_error: "Stripe event processing failed unexpectedly.",
      p_retryable: true,
    })
    if (failed.jobStatus === "RETRY") return "retry"
    if (failed.jobStatus === "DEAD_LETTER") return "dead_letter"
    return "skipped"
  }
  if (input.abandonAfterHandler) {
    throw new Error("worker stopped after the event handler")
  }
  if (result.ok) {
    const completed = await input.rpc.rpc<{ status?: string; jobStatus?: string }>("job_complete_v1", {
      p_job: claim.jobId,
      p_lease: claim.leaseToken,
    })
    return completed.status === "success" && completed.jobStatus === "SUCCEEDED" ? "succeeded" : "skipped"
  }
  const failed = await input.rpc.rpc<{ status?: string; jobStatus?: string }>("job_fail_v1", {
    p_job: claim.jobId,
    p_lease: claim.leaseToken,
    p_error: result.error || "Stripe event processing failed",
    p_retryable: result.retryable,
  })
  if (failed.jobStatus === "RETRY") return "retry"
  if (failed.jobStatus === "DEAD_LETTER") return "dead_letter"
  return "skipped"
}

async function failCommercialLease(
  rpc: JobRpc,
  jobId: string,
  leaseToken: string,
  error: string,
  retryable: boolean,
): Promise<"retry" | "dead_letter" | "skipped"> {
  const failed = await rpc.rpc<{ status?: string; jobStatus?: string }>("job_fail_v1", {
    p_job: jobId,
    p_lease: leaseToken,
    p_error: error,
    p_retryable: retryable,
  })
  if (failed.jobStatus === "RETRY") return "retry"
  if (failed.jobStatus === "DEAD_LETTER") return "dead_letter"
  return "skipped"
}

function settleRpcForAction(action: string | null | undefined): string {
  if (action === "renewal_paid") return "commercial_payment_settle_renewal_invoice_v1"
  if (action === "payment_failed") return "commercial_payment_record_payment_failure_v1"
  if (action === "cancel_at_period_end" || action === "subscription_canceled") {
    return "commercial_payment_apply_subscription_lifecycle_v1"
  }
  return "commercial_payment_settle_initial_invoice_v1"
}

async function settleVerifiedCommercialInvoice(input: {
  rpc: JobRpc
  fenced: JobRpc
  provider: PaymentProvider
  eventId: string
  invoiceId: string
  eventType: string
}): Promise<{ claimed: boolean; result: "succeeded" | "retry" | "dead_letter" | "skipped" }> {
  const prepared = await retrieveCommercialSettlementFacts({
    rpc: input.fenced,
    provider: input.provider,
    eventId: input.eventId,
    invoiceId: input.invoiceId,
    eventType: input.eventType,
  })
  if (!prepared.ok) return { claimed: false, result: "skipped" }
  const claim = await input.fenced.rpc<ClaimResult>("commercial_payment_invoice_claim_v1", {
    p_event_id: input.eventId,
    p_price_id: prepared.priceId,
    p_stripe_customer_id: prepared.stripeCustomerId,
  })
  if (claim.status !== "success" || !claim.jobId || !claim.leaseToken) return { claimed: false, result: "skipped" }
  const latest = await retrieveCommercialSettlementFacts({
    rpc: input.fenced,
    provider: input.provider,
    eventId: input.eventId,
    invoiceId: input.invoiceId,
    eventType: input.eventType,
  })
  if (!latest.ok) {
    const providerGap = latest.reason === "provider_timeout" || latest.reason === "provider_incomplete"
    return {
      claimed: true,
      result: await failCommercialLease(
        input.rpc,
        claim.jobId,
        claim.leaseToken,
        providerGap
          ? "Commercial invoice evidence was not available."
          : "Commercial invoice identity changed before settlement.",
        latest.retryable,
      ),
    }
  }
  const settleName = settleRpcForAction(latest.action)
  let settled: { status?: string; retryable?: boolean }
  try {
    settled = await input.fenced.rpc<{ status?: string; retryable?: boolean }>(settleName, {
      p_job: claim.jobId,
      p_lease: claim.leaseToken,
      p_facts: latest.facts,
    })
  } catch {
    return {
      claimed: true,
      result: await failCommercialLease(input.rpc, claim.jobId, claim.leaseToken, "Commercial invoice settlement failed before commit.", true),
    }
  }
  if (settled.status === "settled" || settled.status === "already_processed") {
    if (settleName === "commercial_payment_settle_initial_invoice_v1") {
      const origin = (process.env.CUSTOMER_ORIGIN ?? "").replace(/\/$/, "")
      if (origin) {
        try {
          await input.fenced.rpc("telloya_queue_payment_confirmation_v1", {
            p_origin: origin,
            p_event_id: input.eventId,
          })
        } catch {
          // Settlement already recorded. Setup Centre can queue the missing confirmation once.
        }
      }
    }
    return { claimed: true, result: settled.status === "settled" ? "succeeded" : "skipped" }
  }
  if (settled.status === "denied") return { claimed: true, result: "skipped" }
  const retryable = settled.status === "pending" || settled.retryable === true
  return {
    claimed: true,
    result: await failCommercialLease(
      input.rpc,
      claim.jobId,
      claim.leaseToken,
      "Commercial invoice settlement was not applied.",
      retryable,
    ),
  }
}

async function settleVerifiedCommercialLifecycle(input: {
  rpc: JobRpc
  fenced: JobRpc
  provider: PaymentProvider
  eventId: string
  eventType: string
  subscriptionId: string
}): Promise<{ claimed: boolean; result: "succeeded" | "retry" | "dead_letter" | "skipped" }> {
  const prepared = await retrieveCommercialLifecycleFacts({
    rpc: input.fenced,
    provider: input.provider,
    eventId: input.eventId,
    eventType: input.eventType,
    subscriptionId: input.subscriptionId,
  })
  if (!prepared.ok) return { claimed: false, result: "skipped" }
  const claim = await input.fenced.rpc<ClaimResult>("commercial_payment_invoice_claim_v1", {
    p_event_id: input.eventId,
    p_price_id: prepared.priceId,
    p_stripe_customer_id: prepared.stripeCustomerId,
  })
  if (claim.status !== "success" || !claim.jobId || !claim.leaseToken) return { claimed: false, result: "skipped" }
  const latest = await retrieveCommercialLifecycleFacts({
    rpc: input.fenced,
    provider: input.provider,
    eventId: input.eventId,
    eventType: input.eventType,
    subscriptionId: input.subscriptionId,
  })
  if (!latest.ok) {
    const providerGap = latest.reason === "provider_timeout" || latest.reason === "provider_incomplete"
    return {
      claimed: true,
      result: await failCommercialLease(
        input.rpc,
        claim.jobId,
        claim.leaseToken,
        providerGap
          ? "Commercial subscription evidence was not available."
          : "Commercial subscription identity changed before settlement.",
        latest.retryable,
      ),
    }
  }
  let settled: { status?: string; retryable?: boolean }
  try {
    settled = await input.fenced.rpc<{ status?: string; retryable?: boolean }>("commercial_payment_apply_subscription_lifecycle_v1", {
      p_job: claim.jobId,
      p_lease: claim.leaseToken,
      p_facts: latest.facts,
    })
  } catch {
    return {
      claimed: true,
      result: await failCommercialLease(input.rpc, claim.jobId, claim.leaseToken, "Commercial subscription lifecycle failed before commit.", true),
    }
  }
  if (settled.status === "settled") return { claimed: true, result: "succeeded" }
  if (settled.status === "already_processed") return { claimed: true, result: "skipped" }
  if (settled.status === "denied") return { claimed: true, result: "skipped" }
  const retryable = settled.status === "pending" || settled.retryable === true
  return {
    claimed: true,
    result: await failCommercialLease(
      input.rpc,
      claim.jobId,
      claim.leaseToken,
      "Commercial subscription lifecycle was not applied.",
      retryable,
    ),
  }
}

async function deliverQueuedPaymentConfirmation(
  rpc: JobRpc,
  provider?: OutgoingMailProvider,
): Promise<number> {
  if (!communicationsSendEnabled()) return 0
  const origin = customerPortalOrigin()
  if (!origin) return 0
  const claimed = await rpc.rpc<DevSendClaim>("dev_payment_confirmation_claim_v1", {
    p_customer_origin: origin,
  })
  if (claimed.status !== "success" || claimed.replay === true) return 0
  const settled = await settleDevSendEmailClaim({ rpc, claim: claimed, provider })
  return settled === "succeeded" ? 1 : 0
}

export async function runDevPaymentEventWorker(options: {
  rpc: JobRpc
  handler?: JobHandler
  abandonAfterHandler?: boolean
  mailProvider?: OutgoingMailProvider
}): Promise<{ status: "disabled" | "success" | "error"; reason?: string; counts: DevPaymentRunCounts }> {
  const block = devPaymentEventWorkerBlock()
  if (block) return { status: "disabled", reason: block, counts: emptyCounts() }
  const counts = emptyCounts()
  const handler = options.handler ?? processStripeEventHandler()
  try {
    await heartbeat(options.rpc, "start", null)
    const listed = await options.rpc.rpc<{ status?: string; events?: Candidate[] }>("dev_payment_event_candidates_v1", {
      p_limit: 20,
    })
    const events = orderDevPaymentCandidates(listed.events ?? [])
    let provider: PaymentProvider | null = null
    for (const event of events) {
      if (counts.claimed >= MAX_CLAIMS_PER_RUN) break
      const eventId = event.eventId || ""
      const eventType = event.eventType || ""
      const objectId = event.objectId || ""
      if (!eventId || !eventType || !objectId) {
        counts.skipped += 1
        continue
      }
      let settlementClear = false
      const fenced = fenceDevPaymentRpc(options.rpc)
      if (eventType.startsWith("checkout.session.")) {
        try {
          provider ??= await devStripeClassificationProvider(options.rpc)
          const observed = await observeCommercialCheckout({
            rpc: fenced,
            provider,
            eventId,
            eventType,
            objectId,
          })
          if (observed.handled) {
            counts.skipped += 1
            continue
          }
          if (await checkoutSessionIsGuard(provider, objectId)) {
            counts.skipped += 1
            continue
          }
        } catch {
          counts.skipped += 1
          continue
        }
        settlementClear = true
      } else if (!eventType.startsWith("payment_intent.")) {
        counts.skipped += 1
        continue
      }
      const claim = await options.rpc.rpc<ClaimResult>("dev_payment_event_claim_v1", {
        p_event_id: eventId,
        p_settlement_clear: settlementClear,
      })
      if (claim.status !== "success") {
        counts.skipped += 1
        continue
      }
      counts.claimed += 1
      const outcome = await settleClaim({
        rpc: options.rpc,
        claim,
        handler,
        abandonAfterHandler: options.abandonAfterHandler === true && eventType.startsWith("payment_intent."),
      })
      if (outcome === "succeeded") counts.succeeded += 1
      else if (outcome === "retry") counts.retried += 1
      else if (outcome === "dead_letter") counts.deadLettered += 1
      else if (outcome === "released") counts.released += 1
      else counts.skipped += 1
    }
    if (commercialPaymentVerificationEnabled()) {
      try {
        provider ??= await devStripeClassificationProvider(options.rpc)
        const fenced = fenceDevPaymentRpc(options.rpc)
        const invoices = await fenced.rpc<{ events?: Candidate[] }>("commercial_payment_invoice_candidates_v1", { p_limit: 20 })
        for (const event of invoices.events ?? []) {
          if (counts.claimed >= MAX_CLAIMS_PER_RUN) break
          const eventId = event.eventId || ""
          const eventType = event.eventType || ""
          const objectId = event.objectId || ""
          if (!eventId || !eventType || !objectId) continue
          if (!commercialPaymentSettlementEnabled()) {
            counts.skipped += 1
            continue
          }
          if (eventType.startsWith("customer.subscription.")) {
            const settled = await settleVerifiedCommercialLifecycle({
              rpc: options.rpc,
              fenced,
              provider,
              eventId,
              eventType,
              subscriptionId: objectId,
            })
            if (settled.claimed) counts.claimed += 1
            if (settled.result === "succeeded") counts.succeeded += 1
            else if (settled.result === "retry") counts.retried += 1
            else if (settled.result === "dead_letter") counts.deadLettered += 1
            else counts.skipped += 1
            continue
          }
          if (!eventType.startsWith("invoice.")) {
            counts.skipped += 1
            continue
          }
          const observed = await observeCommercialInvoice({ rpc: fenced, provider, eventId, eventType, objectId })
          if (observed.status !== "verified") {
            counts.skipped += 1
            continue
          }
          const settled = await settleVerifiedCommercialInvoice({
            rpc: options.rpc,
            fenced,
            provider,
            eventId,
            invoiceId: objectId,
            eventType,
          })
          if (settled.claimed) counts.claimed += 1
          if (settled.result === "succeeded") counts.succeeded += 1
          else if (settled.result === "retry") counts.retried += 1
          else if (settled.result === "dead_letter") counts.deadLettered += 1
          else counts.skipped += 1
        }
      } catch {
        // A provider or candidate failure leaves the invoice receipt queued.
      }
    }
    counts.confirmationSent += await deliverQueuedPaymentConfirmation(options.rpc, options.mailProvider)
    await heartbeat(options.rpc, "complete", null)
    await heartbeat(options.rpc, "success", null)
    return { status: "success", counts }
  } catch {
    try {
      await heartbeat(options.rpc, "error", "Payment event worker failed.")
    } catch {
      // The queue remains leased until the lease expires. A later run can reclaim it.
    }
    return { status: "error", counts }
  }
}

function publicBody(result: { status: string; reason?: string; counts: DevPaymentRunCounts }, status: number) {
  if (result.status !== "success") {
    return reply({ status: result.status, reason: result.reason ?? "error" }, status)
  }
  return reply({ status: "success", ...result.counts })
}

/** Bearer-authenticated DEV trigger. Refuses before any database call when the gate is closed. */
export async function runDevPaymentEventRequest(request: NextRequest): Promise<NextResponse> {
  const block = devPaymentEventWorkerBlock()
  if (block && block !== "missing_secret") return reply({ status: "disabled", reason: block }, 403)
  const authorized = cronAuthorized(request.headers.get("authorization"), devPaymentEventWorkerSecret())
  if (authorized === "missing_secret") return reply({ status: "disabled", reason: "missing_secret" }, 503)
  if (authorized !== "ok") return reply({ status: "unauthorized" }, 401)
  if (block) return reply({ status: "disabled", reason: block }, 403)
  try {
    const result = await runDevPaymentEventWorker({ rpc: backend() })
    if (result.status === "disabled") return publicBody(result, 403)
    if (result.status === "error") return publicBody(result, 503)
    return publicBody(result, 200)
  } catch {
    return reply({ status: "error" }, 503)
  }
}

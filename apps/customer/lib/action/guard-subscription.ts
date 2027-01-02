import { NextRequest, NextResponse } from "next/server"
import { ACTION_UNAVAILABLE, privateResponseHeaders } from "@/lib/access"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { customerConfig, sessionCookie, customerRequestOriginAllowed } from "@/lib/config"
import { isUuid } from "../uuid"
import { paymentProvider, paymentProviderWithLane } from "../../../../lib/payments"
import { declaredLivemodeArgument, declaredLivemodeField, guardExternalPayment } from "../../../../lib/payments/lane-agreement"
import { isStripeTrialEndAllowed } from "../../../../lib/payments/model"
import { PaymentsDisabledError } from "../../../../lib/payments/provider"
import { trustedStripeUrl } from "../../../../lib/payments/stripe-url"
import { eligibilityEnquiryMessage } from "../../../../lib/commercial/eligibility-message"
import { guardSubscriptionsEnabled } from "../../../../lib/guard-billing/config"

const reply = (extra: Record<string, unknown> = {}, http = 401) =>
  NextResponse.json({ message: ACTION_UNAVAILABLE, ...extra }, { status: http, headers: privateResponseHeaders })

export type GuardProviderAuthority = {
  status?: string
  providerOperationId?: string
  idempotencyKey?: string
  stripeCustomerId?: string
  stripePriceId?: string
  stripeSubscriptionId?: string
  amountMinor?: number
  customerId?: string
  serviceOrderId?: string
  guardCoverageId?: string
  guardSubscriptionId?: string
  priceVersionId?: string
  continuationId?: string
  mode?: string
  reviewRequired?: boolean
  trialEnd?: string
  includedEndAt?: string
  reason?: string
  providerOperationStatus?: string
  subscriptionItemId?: string
  newStripePriceId?: string
  oldStripePriceId?: string
  periodEnd?: string
  cancelAtPeriodEnd?: boolean
  unapplied?: boolean
  scheduleId?: string
}

function samePresentField(original?: string, current?: string) {
  if (!original) return true
  return current === original
}

export function sameGuardProviderBinding(
  original: GuardProviderAuthority,
  current: GuardProviderAuthority,
) {
  if (current.status !== "success") return false
  if (!current.providerOperationId) return false
  if (current.providerOperationId !== original.providerOperationId) return false
  if (!samePresentField(original.idempotencyKey, current.idempotencyKey)) return false
  if (!samePresentField(original.guardSubscriptionId, current.guardSubscriptionId)) return false
  if (!samePresentField(original.stripeSubscriptionId, current.stripeSubscriptionId)) return false
  if (!samePresentField(original.subscriptionItemId, current.subscriptionItemId)) return false
  if (!samePresentField(original.newStripePriceId, current.newStripePriceId)) return false
  if (!samePresentField(original.oldStripePriceId, current.oldStripePriceId)) return false
  if (!samePresentField(original.customerId, current.customerId)) return false
  if (!samePresentField(original.serviceOrderId, current.serviceOrderId)) return false
  if (!samePresentField(original.periodEnd, current.periodEnd)) return false
  if (!samePresentField(original.stripeCustomerId, current.stripeCustomerId)) return false
  return true
}

export async function recheckGuardProviderAuthority(
  original: GuardProviderAuthority,
  loadCurrent: () => Promise<GuardProviderAuthority | null | undefined>,
) {
  const current = await loadCurrent()
  if (current == null || typeof current !== "object") return null
  if (current.status !== "success") return null
  if (current.unapplied) return current
  if (!sameGuardProviderBinding(original, current)) return null
  return current
}

async function readJson(request: NextRequest, limit: number) {
  const reader = request.body?.getReader(), decoder = new TextDecoder()
  let raw = "", size = 0
  if (reader) for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) { await reader.cancel(); return null }
    raw += decoder.decode(value, { stream: true })
  }
  raw += decoder.decode()
  try { return JSON.parse(raw || "{}") as Record<string, unknown> }
  catch { return null }
}

function originOk(request: NextRequest) {
  return customerRequestOriginAllowed(request.headers.get("origin"), request.nextUrl.origin)
}

export async function guardSubscriptionCommand(request: NextRequest) {
  const config = customerConfig()
  if (!config || !originOk(request) || request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply()
  const token = request.cookies.get(sessionCookie)?.value, key = request.headers.get("idempotency-key")
  const body = await readJson(request, 2048)
  if (!validToken(token) || !isUuid(key) || !body || typeof body.operation !== "string") return reply()
  const operations = [
    "start_checkout", "start_recovery", "request_period_end_cancellation",
    "undo_period_end_cancellation", "request_immediate_cancellation",
  ]
  if (!operations.includes(body.operation)) return reply()
  const operation = body.operation
  if (operation !== "request_immediate_cancellation" && !guardSubscriptionsEnabled()) {
    return NextResponse.json({
      message: ACTION_UNAVAILABLE, reason: "subscriptions_disabled",
    }, { status: 403, headers: privateResponseHeaders })
  }
  const stripeBound = operation !== "request_immediate_cancellation"
  const data = { idempotencyKey: isUuid(body.idempotencyKey) ? body.idempotencyKey : key, ...(stripeBound ? declaredLivemodeField() : {}) }
  try {
    if (stripeBound) await guardExternalPayment((name, args) => backend().rpc(name, args ?? {}))
    const result = await backend().rpc<{
      status?: string
      providerOperationId?: string
      idempotencyKey?: string
      stripeCustomerId?: string
      stripePriceId?: string
      stripeSubscriptionId?: string
      amountMinor?: number
      customerId?: string
      serviceOrderId?: string
      guardCoverageId?: string
      guardSubscriptionId?: string
      priceVersionId?: string
      continuationId?: string
      mode?: string
      reviewRequired?: boolean
      trialEnd?: string
      includedEndAt?: string
      reason?: string
      providerOperationStatus?: string
    }>("customer_guard_subscription_command_v1", {
      p_token_hash: tokenHash(token), p_request: key, p_operation: operation, p_data: data,
    })
    if (result.status === "eligibility_blocked") {
      return NextResponse.json({ status: "denied", message: eligibilityEnquiryMessage }, { status: 403, headers: privateResponseHeaders })
    }
    if (result.status === "invalid") return NextResponse.json({ message: ACTION_UNAVAILABLE }, { status: 400, headers: privateResponseHeaders })
    if (result.status === "denied") return NextResponse.json({ message: ACTION_UNAVAILABLE, reason: result.reason || result.status }, { status: 403, headers: privateResponseHeaders })
    if (result.status !== "success") return reply()
    if (operation === "request_immediate_cancellation") {
      return NextResponse.json({
        status: "ok",
        reviewRequired: true,
        message: "Immediate cancellation is with Finance for review. A refund is not promised until an approved amount is confirmed by Stripe.",
      }, { headers: privateResponseHeaders })
    }
    const scopedCurrent = () => backend().rpc<GuardProviderAuthority>("customer_guard_subscription_command_v1", {
      p_token_hash: tokenHash(token), p_request: key, p_operation: operation, p_data: data,
    })
    if (operation === "request_period_end_cancellation" || operation === "undo_period_end_cancellation") {
      return await settleGuardCancellation(result, operation === "request_period_end_cancellation", scopedCurrent)
    }
    return await openGuardSubscriptionCheckout(config.origin, result, scopedCurrent)
  } catch (error) {
    if (error instanceof PaymentsDisabledError) {
      return NextResponse.json({ status: "disabled", message: "Secure Stripe Checkout is not available yet." }, { status: 503, headers: privateResponseHeaders })
    }
    return reply({}, 503)
  }
}

export async function settleGuardCancellation(
  result: GuardProviderAuthority,
  cancel: boolean,
  recheckCurrent?: () => Promise<GuardProviderAuthority | null | undefined>,
) {
  if (!result.stripeSubscriptionId || !result.idempotencyKey || !result.providerOperationId) {
    return NextResponse.json({ status: "ok", message: "The request is recorded. Provider cancellation stays pending while Stripe is disabled." }, { headers: privateResponseHeaders })
  }
  if (result.providerOperationStatus === "SUCCEEDED") {
    return NextResponse.json({
      status: "ok",
      message: cancel
        ? "Cancellation is scheduled at period end. Already-paid service continues until paid-through."
        : "The scheduled cancellation was reversed for this location only.",
    }, { headers: privateResponseHeaders })
  }
  if (!guardSubscriptionsEnabled()) {
    return NextResponse.json({
      message: ACTION_UNAVAILABLE, reason: "subscriptions_disabled",
    }, { status: 403, headers: privateResponseHeaders })
  }
  const current = await recheckGuardProviderAuthority(result, recheckCurrent || (async () => result))
  if (current == null || current.providerOperationStatus === "SUCCEEDED") {
    if (current?.providerOperationStatus === "SUCCEEDED") {
      return NextResponse.json({
        status: "ok",
        message: cancel
          ? "Cancellation is scheduled at period end. Already-paid service continues until paid-through."
          : "The scheduled cancellation was reversed for this location only.",
      }, { headers: privateResponseHeaders })
    }
    return reply()
  }
  const lane = await guardExternalPayment((name, args) => backend().rpc(name, args ?? {}))
  const provider = lane ? paymentProviderWithLane(lane) : paymentProvider()
  const updated = await provider.setCancelAtPeriodEnd({
    id: current.stripeSubscriptionId || result.stripeSubscriptionId,
    idempotencyKey: current.idempotencyKey || result.idempotencyKey,
    cancel,
  })
  const after = await recheckGuardProviderAuthority(result, recheckCurrent || (async () => current))
  if (after == null || after.providerOperationId !== current.providerOperationId) return reply()
  await backend().rpc("guard_confirm_cancellation_v1", {
    p_operation: after.providerOperationId,
    p_object_id: updated.id,
    p_cancel: updated.cancelAtPeriodEnd,
    p_status: "SUCCEEDED",
  })
  return NextResponse.json({
    status: "ok",
    message: cancel
      ? "Cancellation is scheduled at period end. Already-paid service continues until paid-through."
      : "The scheduled cancellation was reversed for this location only.",
  }, { headers: privateResponseHeaders })
}

export async function openGuardSubscriptionCheckout(
  origin: string,
  result: GuardProviderAuthority,
  recheckCurrent?: () => Promise<GuardProviderAuthority | null | undefined>,
) {
  if (!guardSubscriptionsEnabled()) {
    return NextResponse.json({
      message: ACTION_UNAVAILABLE, reason: "subscriptions_disabled",
    }, { status: 403, headers: privateResponseHeaders })
  }
  const current = await recheckGuardProviderAuthority(result, recheckCurrent || (async () => result))
  if (current == null) return reply()
  result = current
  if (result.providerOperationStatus === "SUCCEEDED") {
    return NextResponse.json({
      status: "ok",
      mode: result.mode || "subscription",
      confirming: true,
      delayedUntil: result.trialEnd || result.includedEndAt || null,
      message: "Returning from Stripe does not start Guard billing. A confirmed invoice payment is required.",
    }, { headers: privateResponseHeaders })
  }
  const lane = await guardExternalPayment((name, args) => backend().rpc(name, args ?? {}))
  const provider = lane ? paymentProviderWithLane(lane) : paymentProvider()
  const stripeCustomer = result.stripeCustomerId || await ensureCustomer(result.customerId || "")
  const successUrl = `${origin}/pay/return`
  const cancelUrl = `${origin}/pay/return`
  const metadata = {
    customerId: result.customerId || "",
    serviceOrderId: result.serviceOrderId || "",
    guardSubscriptionId: result.guardSubscriptionId || "",
    priceVersionId: result.priceVersionId,
    guardCoverageId: result.guardCoverageId,
    continuationId: result.continuationId,
    providerOperationId: result.providerOperationId,
  }
  const includedBoundary = result.trialEnd || result.includedEndAt
  const includedAt = includedBoundary ? Date.parse(includedBoundary) : NaN
  const trialEnd = unixTrialEnd(includedBoundary)
  if (Number.isFinite(includedAt) && includedAt > Date.now() && !trialEnd) {
    return NextResponse.json({
      message: ACTION_UNAVAILABLE, reason: "included_trial_window_unsupported",
    }, { status: 403, headers: privateResponseHeaders })
  }
  const checkout = result.mode === "setup"
    ? await provider.createGuardRecoveryCheckout({
      idempotencyKey: result.idempotencyKey || "",
      stripeCustomerId: stripeCustomer,
      successUrl,
      cancelUrl,
      metadata,
    })
    : await provider.createSubscriptionCheckout({
      idempotencyKey: result.idempotencyKey || "",
      stripeCustomerId: stripeCustomer,
      stripePriceId: result.stripePriceId || "",
      successUrl,
      cancelUrl,
      metadata,
      ...(trialEnd ? { trialEnd } : {}),
    })
  const after = await recheckGuardProviderAuthority(result, recheckCurrent || (async () => result))
  if (after == null || after.providerOperationId !== result.providerOperationId) return reply()
  await backend().rpc("guard_record_provider_refs_v1", {
    p_operation: after.providerOperationId, p_object_id: checkout.id, p_object_type: "checkout.session",
  })
  const trusted = trustedStripeUrl(checkout.url, "checkout")
  if (!trusted) throw new PaymentsDisabledError("Stripe Checkout URL was rejected.")
  return NextResponse.json({
    status: "ok",
    checkoutUrl: trusted,
    mode: checkout.mode,
    confirming: true,
    delayedUntil: result.trialEnd || result.includedEndAt || null,
    message: "Returning from Stripe does not start Guard billing. A confirmed invoice payment is required.",
  }, { headers: privateResponseHeaders })
}

function unixTrialEnd(value?: string) {
  if (!value) return undefined
  const at = Date.parse(value)
  if (!Number.isFinite(at)) return undefined
  const seconds = Math.floor(at / 1000)
  if (!isStripeTrialEndAllowed(seconds)) return undefined
  return seconds
}

async function ensureCustomer(customerId: string): Promise<string> {
  const lane = await guardExternalPayment((name, args) => backend().rpc(name, args ?? {}))
  const prepared = await backend().rpc<{
    status?: string
    stripeCustomerId?: string
    providerOperationId?: string
    idempotencyKey?: string
  }>("payment_prepare_customer_v1", { p_customer: customerId, ...declaredLivemodeArgument() })
  if (prepared.stripeCustomerId) return prepared.stripeCustomerId
  const created = await (lane ? paymentProviderWithLane(lane) : paymentProvider()).createCustomer({
    idempotencyKey: prepared.idempotencyKey || "",
    customerId,
  })
  const mapped = await backend().rpc<{ status?: string; stripeCustomerId?: string }>("payment_record_customer_map_v1", {
    p_operation: prepared.providerOperationId, p_stripe_customer_id: created.id,
  })
  if (mapped.status !== "success" || !mapped.stripeCustomerId) throw new PaymentsDisabledError("Stripe customer mapping was rejected.")
  return mapped.stripeCustomerId
}

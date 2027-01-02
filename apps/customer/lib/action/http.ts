import { NextRequest, NextResponse } from "next/server"
import { ACTION_CODE_INVALID, ACTION_RATE_LIMITED, ACTION_UNAVAILABLE, privateResponseHeaders } from "@/lib/access"
import { backend, newToken, tokenHash, validToken } from "@/lib/backend"
import { cookieOptions, customerConfig, pendingCookie, sessionCookie, customerRequestOriginAllowed } from "@/lib/config"
import { validCustomerOtp } from "@/lib/otp"
import { stripUntrustedHostedInvoice } from "../../../../lib/payments/stripe-url"
import { CUSTOMER_ADMIN_EMAIL, ensureCustomerAuthIdentity } from "./identity"
import { queueAcceptedGuidedPayment } from "../payments/queue-accepted-guided-payment"
import { isUuid } from "../uuid"
import { declaredLivemodeField } from "../../../../lib/payments/lane-agreement"
import { recheckGuardProviderAuthority, type GuardProviderAuthority } from "./guard-subscription"

const reply = (extra: Record<string, unknown> = {}, http = 401) =>
  NextResponse.json({ message: ACTION_UNAVAILABLE, ...extra }, { status: http, headers: privateResponseHeaders })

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

function jsonRequest(request: NextRequest) {
  return request.headers.get("content-type")?.split(";")[0] === "application/json"
}

function plainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

function exactKeys(body: Record<string, unknown>, allowed: string[]) {
  const keys = Object.keys(body)
  return keys.length === allowed.length && allowed.every(key => keys.includes(key))
}

export async function exchange(request: NextRequest) {
  const config = customerConfig()
  if (!config || !originOk(request) || request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply()
  const body = await readJson(request, 2048)
  if (!body || !isUuid(body.actionId) || typeof body.secret !== "string" || !validToken(body.secret) || Object.keys(body).some(key => !["actionId", "secret"].includes(key))) {
    return reply()
  }
  try {
    const pending = newToken()
    const result = await backend().rpc<{ status?: string; maskedEmail?: string; kind?: string }>("customer_action_exchange_v1", {
      p_action: body.actionId, p_secret_hash: tokenHash(body.secret), p_pending_hash: tokenHash(pending),
    })
    if (result.status !== "ok") return reply()
    const response = NextResponse.json({ status: "ok", maskedEmail: result.maskedEmail, kind: result.kind }, { headers: privateResponseHeaders })
    response.cookies.set(pendingCookie, pending, { ...cookieOptions, maxAge: 600 })
    response.cookies.set(sessionCookie, "", { ...cookieOptions, maxAge: 0 })
    return response
  } catch { return reply() }
}

export async function sendOtp(request: NextRequest) {
  const config = customerConfig()
  if (!config || !originOk(request) || !jsonRequest(request)) return reply()
  const body = await readJson(request, 256)
  if (!body || !exactKeys(body, [])) return reply()
  const pending = request.cookies.get(pendingCookie)?.value
  if (!validToken(pending)) return reply()
  try {
    const started = await backend().rpc<{ status?: string; email?: string; maskedEmail?: string }>("customer_action_begin_otp_v1", { p_pending_hash: tokenHash(pending) })
    if (started.status === "rate_limited") return NextResponse.json({ message: ACTION_RATE_LIMITED }, { status: 429, headers: privateResponseHeaders })
    if (started.status !== "ok" || !started.email || started.email.toLowerCase() === CUSTOMER_ADMIN_EMAIL) return reply()
    const service = backend()
    if (!await ensureCustomerAuthIdentity(service.database.auth.admin, started.email)) return reply({}, 503)
    const { error } = await service.identity.auth.signInWithOtp({ email: started.email, options: { shouldCreateUser: false } })
    if (error) return reply({}, 503)
    const confirmed = await service.rpc<{ status?: string }>("customer_action_confirm_otp_sent_v1", { p_pending_hash: tokenHash(pending) })
    if (confirmed.status !== "ok") return reply()
    return NextResponse.json({ status: "ok", maskedEmail: started.maskedEmail }, { headers: privateResponseHeaders })
  } catch { return reply() }
}

export async function verifyOtp(request: NextRequest) {
  const config = customerConfig()
  if (!config || !originOk(request) || !jsonRequest(request)) return reply()
  const pending = request.cookies.get(pendingCookie)?.value
  const body = await readJson(request, 1024)
  if (!validToken(pending) || !body || !exactKeys(body, ["code"]) || !validCustomerOtp(body.code)) return reply()
  try {
    const allowed = await backend().rpc<{ status?: string; email?: string }>("customer_action_attempt_otp_v1", { p_pending_hash: tokenHash(pending) })
    if (allowed.status !== "ok" || !allowed.email) return reply()
    const service = backend()
    const { data, error } = await service.identity.auth.verifyOtp({ email: allowed.email, token: body.code, type: "email" })
    // A rejected code leaves the pending challenge in place and does not open a session.
    // Expired, exhausted, or mismatched challenges stay on the generic unavailable reply.
    if (!data?.session) {
      return NextResponse.json({ message: ACTION_CODE_INVALID, reason: "invalid_code" }, { status: 401, headers: privateResponseHeaders })
    }
    if (error || !data.user?.id || data.user.email?.toLowerCase() !== allowed.email || !data.user.email_confirmed_at) return reply()
    const revoked = await service.revokeProviderSession(data.session.access_token)
    if (!revoked || revoked.error) return reply()
    const token = newToken()
    const finished = await service.rpc<{ status?: string }>("customer_action_finish_otp_v1", {
      p_pending_hash: tokenHash(pending), p_session_hash: tokenHash(token), p_auth_user: data.user.id, p_email: allowed.email,
    })
    if (finished.status !== "ok") return reply()
    const session = await service.rpc<Record<string, unknown> | null>("customer_action_session_v1", { p_token_hash: tokenHash(token) })
    if (!session) {
      const failed = reply()
      failed.cookies.set(pendingCookie, "", { ...cookieOptions, maxAge: 0 })
      return failed
    }
    const response = NextResponse.json({ status: "ok", session: stripUntrustedHostedInvoice(session) }, { headers: privateResponseHeaders })
    response.cookies.set(sessionCookie, token, { ...cookieOptions, maxAge: 900 })
    response.cookies.set(pendingCookie, "", { ...cookieOptions, maxAge: 0 })
    return response
  } catch { return reply() }
}

export async function command(request: NextRequest) {
  const config = customerConfig()
  if (!config || !originOk(request) || !jsonRequest(request)) return reply()
  const token = request.cookies.get(sessionCookie)?.value, key = request.headers.get("idempotency-key")
  const body = await readJson(request, 2048)
  if (!validToken(token) || !isUuid(key) || !body || typeof body.operation !== "string" || !["accept", "decline", "revoke"].includes(body.operation)) return reply()
  const operation = body.operation
  const acceptKeys = ["operation", "accepted", "permissionVersion", "consentVersion", "quoteVersionId", "businessPurpose", "terms", "feeBasis"]
  if (operation === "accept") {
    const keys = Object.keys(body)
    if (body.accepted !== true || !keys.includes("operation") || !keys.includes("accepted") || keys.some(key => !acceptKeys.includes(key))) {
      return NextResponse.json({ message: ACTION_UNAVAILABLE }, { status: 400, headers: privateResponseHeaders })
    }
    if (body.quoteVersionId !== undefined && (typeof body.quoteVersionId !== "string" || !isUuid(body.quoteVersionId))) {
      return NextResponse.json({ message: ACTION_UNAVAILABLE }, { status: 400, headers: privateResponseHeaders })
    }
    if (body.businessPurpose !== undefined && !plainObject(body.businessPurpose)) {
      return NextResponse.json({ message: ACTION_UNAVAILABLE }, { status: 400, headers: privateResponseHeaders })
    }
    if (body.terms !== undefined && !plainObject(body.terms)) {
      return NextResponse.json({ message: ACTION_UNAVAILABLE }, { status: 400, headers: privateResponseHeaders })
    }
    if (body.feeBasis !== undefined && body.feeBasis !== null && !plainObject(body.feeBasis)) {
      return NextResponse.json({ message: ACTION_UNAVAILABLE }, { status: 400, headers: privateResponseHeaders })
    }
  }
  if (operation === "decline" && !exactKeys(body, ["operation"])) return reply()
  if (operation === "revoke" && (!exactKeys(body, ["operation", "confirmed"]) || body.confirmed !== true)) {
    return NextResponse.json({ message: ACTION_UNAVAILABLE }, { status: 400, headers: privateResponseHeaders })
  }
  const data = operation === "accept"
    ? {
      accepted: true,
      ...(typeof body.permissionVersion === "string" ? { permissionVersion: body.permissionVersion } : {}),
      ...(typeof body.consentVersion === "string" ? { consentVersion: body.consentVersion } : {}),
      ...(typeof body.quoteVersionId === "string" ? { quoteVersionId: body.quoteVersionId } : {}),
      ...(plainObject(body.businessPurpose) ? { businessPurpose: body.businessPurpose } : {}),
      ...(plainObject(body.terms) ? { terms: body.terms } : {}),
      ...(Object.hasOwn(body, "feeBasis") ? { feeBasis: body.feeBasis } : {}),
      ...(exactKeys(body, ["operation", "accepted"]) ? declaredLivemodeField() : {}),
    }
    : operation === "revoke" ? { confirmed: true } : {}
  try {
    const commandArgs = {
      p_token_hash: tokenHash(token), p_request: key, p_operation: operation, p_data: data,
    }
    const result = await backend().rpc<GuardProviderAuthority>("customer_action_command_v1", commandArgs)
    const scopedCurrent = () => backend().rpc<GuardProviderAuthority>("customer_action_command_v1", commandArgs)
    if (result.status === "invalid") return NextResponse.json({ message: ACTION_UNAVAILABLE }, { status: 400, headers: privateResponseHeaders })
    if (result.status !== "success") return reply()
    if (operation === "accept" && result.providerOperationId && result.stripeSubscriptionId && result.newStripePriceId && !result.unapplied) {
      const { guardSubscriptionsEnabled } = await import("../../../../lib/guard-billing/config")
      if (guardSubscriptionsEnabled() && result.subscriptionItemId && result.oldStripePriceId && result.periodEnd
        && result.providerOperationStatus !== "SUCCEEDED") {
        const { paymentProvider, paymentProviderWithLane } = await import("../../../../lib/payments")
        const { guardExternalPayment } = await import("../../../../lib/payments/lane-agreement")
        const current = await recheckGuardProviderAuthority(result, scopedCurrent)
        if (current == null) return reply()
        if (!current.unapplied && current.providerOperationStatus !== "SUCCEEDED" && current.providerOperationId
          && current.subscriptionItemId && current.oldStripePriceId && current.newStripePriceId
          && current.stripeSubscriptionId && current.periodEnd) {
          const periodEnd = Math.floor(Date.parse(current.periodEnd) / 1000)
          if (Number.isFinite(periodEnd)) {
            const lane = await guardExternalPayment((name, args) => backend().rpc(name, args ?? {}))
            const provider = lane ? paymentProviderWithLane(lane) : paymentProvider()
            const observed = await provider.retrieveSubscription(current.stripeSubscriptionId)
            const later = await recheckGuardProviderAuthority(result, scopedCurrent)
            if (later == null) return reply()
            if (later.unapplied) {
              /* Record-only: do not create or attach a schedule. */
            } else if (later.providerOperationId !== current.providerOperationId) {
              return reply()
            } else if (later.providerOperationStatus !== "SUCCEEDED" && later.oldStripePriceId
              && later.newStripePriceId && later.subscriptionItemId && later.stripeSubscriptionId && later.periodEnd) {
              const laterPeriodEnd = Math.floor(Date.parse(later.periodEnd) / 1000)
              if (!Number.isFinite(laterPeriodEnd)) return NextResponse.json({ status: "ok", message: "This action is complete." }, { headers: privateResponseHeaders })
              if (observed?.scheduleId) {
                if (later.scheduleId && later.scheduleId === observed.scheduleId) {
                  await backend().rpc("guard_record_price_schedule_v1", {
                    p_operation: later.providerOperationId,
                    p_schedule_id: observed.scheduleId,
                    p_subscription_item_id: later.subscriptionItemId,
                  })
                }
              } else {
                const schedule = await provider.createSubscriptionSchedule({
                  idempotencyKey: later.idempotencyKey || key,
                  subscriptionId: later.stripeSubscriptionId,
                  subscriptionItemId: later.subscriptionItemId,
                  currentPriceId: later.oldStripePriceId,
                  nextPriceId: later.newStripePriceId,
                  periodEnd: laterPeriodEnd,
                  customerId: later.stripeCustomerId,
                })
                const afterCreate = await recheckGuardProviderAuthority(result, scopedCurrent)
                if (afterCreate == null) return reply()
                if (afterCreate.unapplied) {
                  /* Record-only: do not attach this schedule. */
                } else if (afterCreate.providerOperationId !== later.providerOperationId) {
                  return reply()
                } else if (afterCreate.providerOperationStatus !== "SUCCEEDED") {
                  await backend().rpc("guard_record_price_schedule_v1", {
                    p_operation: afterCreate.providerOperationId,
                    p_schedule_id: schedule.id,
                    p_subscription_item_id: afterCreate.subscriptionItemId || later.subscriptionItemId,
                  })
                }
              }
            }
          }
        }
      }
    }
    if (operation === "accept") {
      try {
        await queueAcceptedGuidedPayment({
          token,
          acceptanceKey: key,
          result,
          rpc: "customer_action_queue_guided_payment_request_v1",
        })
      } catch { /* Acceptance stands. Step 7 can queue the email once. */ }
    }
    return NextResponse.json({ status: "ok", message: "This action is complete." }, { headers: privateResponseHeaders })
  } catch { return reply() }
}

import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "@/lib/access"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { customerRequestOriginAllowed } from "@/lib/config"
import { portalAvailable, portalSessionCookieName } from "@/lib/portal/config"
import { isUuid } from "@/lib/uuid"
import {
  commercialCheckoutPreparationOk,
  initiateCommercialCheckout,
  type CommercialCheckoutPreparation,
} from "../../../../../lib/payments/commercial-checkout-initiation"
import { createFakePaymentProvider } from "../../../../../lib/payments/fake"
import { paymentLane, paymentsEnabled } from "../../../../../lib/payments/config"
import { declaredLivemodeArgument, guardExternalPayment } from "../../../../../lib/payments/lane-agreement"
import { paymentProviderWithLane } from "../../../../../lib/payments"
import { PaymentsDisabledError, type PaymentProvider } from "../../../../../lib/payments/provider"
import { COMMERCIAL_VERIFICATION_MESSAGE } from "../../../../../lib/payments/commercial-settlement"
import { commercialCheckoutEnabled, telloyaStripeTestCheckoutAuthorized } from "./flag"
import { OFFER_REF } from "./offer-types"

const SIGN_IN = "Sign in again to continue."
const NOT_READY = "Payment setup is being prepared. Nothing has been paid and the service has not started."
const UNAVAILABLE = "We couldn't start secure payment for this offer just now. Nothing has been paid and the service has not started."
const STALE = "This page is out of date. Refresh it and try again."
const UNSUPPORTED = "This billing arrangement is not ready for secure payment. Nothing has been paid and the service has not started."
const RETURN_NOTE = "Returning from the payment page does not record a payment."
const CONFIRMING = COMMERCIAL_VERIFICATION_MESSAGE
const SESSION_CLOSED = "This payment session can no longer be used. If you completed Checkout, please don't start another payment while we check it. Your service hasn't started."
const SESSION_MISMATCH = "The recorded payment session does not match this offer. Don't start another payment. Your service hasn't started."

const reply = (message: string, http = 401) =>
  NextResponse.json({ message }, { status: http, headers: privateResponseHeaders })

type Prepared = CommercialCheckoutPreparation & {
  status?: string
  reason?: string
  existing?: boolean
  providerOperationStatus?: string
}

const PROVIDER_REF = {
  customer: /^cus_[A-Za-z0-9]+$/,
}

async function readJson(request: NextRequest, limit: number) {
  const reader = request.body?.getReader()
  const decoder = new TextDecoder()
  let raw = ""
  let size = 0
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

function preparedOk(value: unknown): value is Prepared & CommercialCheckoutPreparation {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const row = value as Prepared
  if (row.status !== "success") return false
  return commercialCheckoutPreparationOk(row)
}

async function providerForCheckout(): Promise<PaymentProvider> {
  const rpc = (name: string, args?: Record<string, unknown>) => backend().rpc(name, args ?? {})
  if (paymentsEnabled()) {
    const lane = await guardExternalPayment(rpc)
    if (!lane) throw new PaymentsDisabledError(NOT_READY)
    return paymentProviderWithLane(lane)
  }
  if (paymentLane() !== "local") throw new PaymentsDisabledError(NOT_READY)
  return createFakePaymentProvider()
}

async function ensureCustomer(customerId: string, provider: PaymentProvider): Promise<string> {
  const prepared = await backend().rpc<{
    status?: string
    stripeCustomerId?: string
    providerOperationId?: string
    idempotencyKey?: string
  }>("payment_prepare_customer_v1", { p_customer: customerId, ...declaredLivemodeArgument() })
  if (prepared.stripeCustomerId && PROVIDER_REF.customer.test(prepared.stripeCustomerId)) return prepared.stripeCustomerId
  const created = await provider.createCustomer({
    idempotencyKey: prepared.idempotencyKey || "",
    customerId,
  })
  const mapped = await backend().rpc<{ status?: string; stripeCustomerId?: string }>("payment_record_customer_map_v1", {
    p_operation: prepared.providerOperationId,
    p_stripe_customer_id: created.id,
  })
  if (mapped.status !== "success" || !mapped.stripeCustomerId || !PROVIDER_REF.customer.test(mapped.stripeCustomerId)) {
    throw new PaymentsDisabledError("Stripe customer mapping was rejected.")
  }
  return mapped.stripeCustomerId
}

const confirming = () => NextResponse.json({
  status: "confirming",
  message: CONFIRMING,
}, { headers: privateResponseHeaders })

/**
 * Opens the reserved commercial Checkout via the shared initiation adapter.
 * Product identity comes from backend preparation only. Telloya Stripe TEST
 * requires independent D10 activation; Complete keeps the existing payment
 * lane (including governed stripe_live). A returned URL is not payment evidence.
 */
export async function openCommercialCheckout(
  origin: string,
  prepared: Prepared,
  provider: PaymentProvider,
  offerRef: string,
) {
  if (!preparedOk(prepared)) throw new PaymentsDisabledError(UNAVAILABLE)
  if (!OFFER_REF.test(offerRef)) throw new PaymentsDisabledError(UNAVAILABLE)
  const telloyaTestAuthorized = prepared.productName === "Telloya" && telloyaStripeTestCheckoutAuthorized()
  const result = await initiateCommercialCheckout(prepared, {
    provider,
    origin,
    offerRef,
    telloyaStripeTestCheckoutAuthorized: telloyaTestAuthorized,
    ensureStripeCustomer: customerId => ensureCustomer(customerId, provider),
    recordPrice: async (operationId, priceId, productId) => {
      const recorded = await backend().rpc<{ status?: string }>("commercial_payment_record_price_v1", {
        p_operation: operationId,
        p_price_id: priceId,
        p_product_id: productId,
      })
      return recorded.status === "success"
    },
    recordCheckout: async (operationId, sessionId) => {
      const recorded = await backend().rpc<{ status?: string; activated?: boolean }>("commercial_payment_record_checkout_v1", {
        p_operation: operationId,
        p_session_id: sessionId,
      })
      return { ok: recorded.status === "success", activated: recorded.activated === true }
    },
  })
  if (result.status === "confirming") return confirming()
  if (result.status === "ready") {
    return NextResponse.json({
      status: "ok",
      checkoutUrl: result.checkoutUrl,
      message: `Continue to secure payment. ${RETURN_NOTE} Nothing has been paid and the service has not started.`,
    }, { headers: privateResponseHeaders })
  }
  if (result.reason === "session_mismatch") return reply(SESSION_MISMATCH, 409)
  if (result.reason === "session_closed") return reply(SESSION_CLOSED, 409)
  if (result.reason === "live_mode_refused" || result.reason === "stripe_test_network_unauthorised") {
    throw new PaymentsDisabledError(UNAVAILABLE)
  }
  if (result.reason === "price_mismatch") {
    throw new PaymentsDisabledError("Stripe Price does not match the approved commercial amount.")
  }
  if (result.reason === "checkout_url_rejected") {
    throw new PaymentsDisabledError("Stripe Checkout URL was rejected.")
  }
  throw new PaymentsDisabledError(UNAVAILABLE)
}

export async function portalCommercialPaymentCommand(request: NextRequest) {
  if (!portalAvailable()) return reply(NOT_READY, 404)
  if (!commercialCheckoutEnabled()) return reply(NOT_READY, 404)
  if (!originOk(request) || request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return reply(NOT_READY)
  }
  const token = request.cookies.get(portalSessionCookieName())?.value
  const key = request.headers.get("idempotency-key")
  const body = await readJson(request, 1024)
  if (!validToken(token) || !isUuid(key) || !body) return reply(SIGN_IN)
  if (Object.keys(body).length !== 1 || !Object.hasOwn(body, "selector")) return reply(NOT_READY)
  if (typeof body.selector !== "string" || !OFFER_REF.test(body.selector)) return reply(UNAVAILABLE, 404)
  try {
    if (paymentsEnabled()) await guardExternalPayment((name, args) => backend().rpc(name, args ?? {}))
    else if (paymentLane() !== "local") return reply(NOT_READY, 200)
    const prepared = await backend().rpc<Prepared | null>("customer_portal_commercial_payment_prepare_v1", {
      p_token_hash: tokenHash(token),
      p_request: key,
      p_selector: body.selector,
      ...declaredLivemodeArgument(),
    })
    if (prepared == null) return reply(SIGN_IN)
    if (prepared.status === "invalid") return reply(NOT_READY, 400)
    if (prepared.status === "unsupported") return reply(UNSUPPORTED, 409)
    if (prepared.status === "lane_mismatch") return reply(NOT_READY, 503)
    if (prepared.status === "conflict") return reply(STALE, 409)
    if (prepared.status === "unavailable") return reply(UNAVAILABLE, 409)
    if (prepared.status !== "success") return reply(UNAVAILABLE, 503)
    const provider = await providerForCheckout()
    return await openCommercialCheckout(request.nextUrl.origin, prepared, provider, body.selector)
  } catch (error) {
    if (error instanceof PaymentsDisabledError) return reply(error.message || NOT_READY, 503)
    return reply(UNAVAILABLE, 503)
  }
}

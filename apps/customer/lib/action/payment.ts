import { NextRequest, NextResponse } from "next/server"
import { ACTION_UNAVAILABLE, privateResponseHeaders } from "@/lib/access"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { customerConfig, sessionCookie, customerRequestOriginAllowed } from "@/lib/config"
import { isUuid } from "../uuid"
import { paymentProvider, paymentProviderWithLane } from "../../../../lib/payments"
import { CheckoutEmailUnverifiedError, CHECKOUT_EMAIL_UNVERIFIED_MESSAGE, readCheckoutPresentation } from "../../../../lib/payments/checkout-presentation"
import { ensureMappedStripeCustomer } from "../../../../lib/payments/customer-email"
import { declaredLivemodeArgument, declaredLivemodeField, guardExternalPayment } from "../../../../lib/payments/lane-agreement"
import { PaymentsDisabledError } from "../../../../lib/payments/provider"
import { eligibilityEnquiryMessage } from "../../../../lib/commercial/eligibility-message"
import { trustedStripeUrl } from "../../../../lib/payments/stripe-url"
import { paymentReturnUrl } from "@/lib/portal/payments/return-view"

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

export async function paymentCommand(request: NextRequest) {
  const config = customerConfig()
  if (!config || !originOk(request) || request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply()
  const token = request.cookies.get(sessionCookie)?.value, key = request.headers.get("idempotency-key")
  const body = await readJson(request, 2048)
  if (!validToken(token) || !isUuid(key) || !body || typeof body.operation !== "string") return reply()
  if (!["confirm_consent", "start_checkout"].includes(body.operation)) return reply()
  const operation = body.operation
  const data = operation === "confirm_consent"
    ? { accepted: body.accepted === true }
    : { idempotencyKey: isUuid(body.idempotencyKey) ? body.idempotencyKey : key, ...declaredLivemodeField() }
  if (operation === "confirm_consent" && data.accepted !== true) {
    return NextResponse.json({ message: ACTION_UNAVAILABLE }, { status: 400, headers: privateResponseHeaders })
  }
  try {
    if (operation === "start_checkout") {
      await guardExternalPayment((name, args) => backend().rpc(name, args ?? {}))
    }
    const command = () => backend().rpc<CustomerCheckoutAuthority>("customer_payment_command_v1", {
      p_token_hash: tokenHash(token), p_request: key, p_operation: operation, p_data: data,
    })
    const result = await command()
    if (result.status === "eligibility_blocked") {
      return NextResponse.json({ status: "denied", message: eligibilityEnquiryMessage }, { status: 403, headers: privateResponseHeaders })
    }
    if (result.status === "invalid") return NextResponse.json({ message: ACTION_UNAVAILABLE }, { status: 400, headers: privateResponseHeaders })
    if (result.status === "confirming") {
      return NextResponse.json({ status: "ok", confirming: true, message: "We’re confirming your payment." }, { headers: privateResponseHeaders })
    }
    if (result.status === "needs_cancel") {
      const cancelled = await settleRecoveryCancel(result, command)
      if (cancelled === "paid") {
        return NextResponse.json({ status: "ok", confirming: true, message: "We’re confirming your payment." }, { headers: privateResponseHeaders })
      }
      if (!cancelled) return NextResponse.json({ status: "denied", message: "The previous payment attempt cannot be closed yet." }, { status: 409, headers: privateResponseHeaders })
      const retryRequest = crypto.randomUUID()
      const retryCall = () => backend().rpc<CustomerCheckoutAuthority>("customer_payment_command_v1", {
        p_token_hash: tokenHash(token), p_request: retryRequest, p_operation: operation, p_data: data,
      })
      return await openCustomerCheckout(config.origin, await retryCall(), retryCall)
    }
    if (result.status !== "success") return reply()
    if (operation === "confirm_consent") {
      return NextResponse.json({ status: "ok", consentId: result.consentId, message: "Consent recorded. No fee is due today." }, { headers: privateResponseHeaders })
    }
    return await openCustomerCheckout(config.origin, result, command)
  } catch (error) {
    if (error instanceof CheckoutEmailUnverifiedError) {
      return NextResponse.json({ status: "disabled", message: CHECKOUT_EMAIL_UNVERIFIED_MESSAGE }, { status: 503, headers: privateResponseHeaders })
    }
    if (error instanceof PaymentsDisabledError) {
      return NextResponse.json({ status: "disabled", message: "Secure Stripe Checkout is not available yet." }, { status: 503, headers: privateResponseHeaders })
    }
    return reply({}, 503)
  }
}

export type CustomerCheckoutAuthority = {
  status?: string
  consentId?: string
  providerOperationId?: string
  idempotencyKey?: string
  attemptId?: string
  amountMinor?: number
  currency?: string
  mode?: string
  customerId?: string
  serviceOrderId?: string
  obligationId?: string
  orderRef?: string
  checkoutSessionId?: string
  paymentIntentId?: string
  message?: string
}

function sameBinding(left: CustomerCheckoutAuthority, right: CustomerCheckoutAuthority) {
  return left.customerId === right.customerId
    && left.serviceOrderId === right.serviceOrderId
    && left.obligationId === right.obligationId
}

function agreesWithReplacement(current: CustomerCheckoutAuthority, replaced: {
  providerOperationId?: string
  idempotencyKey?: string
  attemptId?: string
  checkoutSessionId?: string
}) {
  return current.providerOperationId === replaced.providerOperationId
    && current.idempotencyKey === replaced.idempotencyKey
    && (replaced.attemptId == null || current.attemptId === replaced.attemptId)
    && (replaced.checkoutSessionId == null || current.checkoutSessionId === replaced.checkoutSessionId)
}

function providerConfirming(session: { status: string; paymentStatus: string | null } | null | undefined) {
  return !!session && (
    session.status === "complete"
    || session.paymentStatus === "paid"
    || session.paymentStatus === "processing"
  )
}

function providerExpiredUnpaid(session: { status: string; paymentStatus: string | null } | null | undefined) {
  return !!session && session.status === "expired" && session.paymentStatus === "unpaid"
}

function sessionMatchesAuthority(
  session: { id: string; metadata?: Record<string, string> } | null | undefined,
  authority: CustomerCheckoutAuthority,
) {
  if (!session || session.id !== authority.checkoutSessionId) return false
  const meta = session.metadata || {}
  if (meta.customerId && meta.customerId !== authority.customerId) return false
  if (meta.serviceOrderId && meta.serviceOrderId !== authority.serviceOrderId) return false
  if (meta.obligationId && authority.obligationId && meta.obligationId !== authority.obligationId) return false
  if (meta.providerOperationId && meta.providerOperationId !== authority.providerOperationId) return false
  return true
}

export async function openCustomerCheckout(
  origin: string,
  result: CustomerCheckoutAuthority,
  recheckCurrent?: () => Promise<CustomerCheckoutAuthority | null | undefined>,
) {
  if (result.status === "confirming") {
    return NextResponse.json({ status: "ok", confirming: true, message: "We’re confirming your payment." }, { headers: privateResponseHeaders })
  }
  if (result.status !== "success") return reply()
  const rpc = (name: string, args?: Record<string, unknown>) => backend().rpc(name, args ?? {})
  const mode = result.mode === "setup" ? "setup" : "payment"
  const presentation = await readCheckoutPresentation(rpc, {
    customerId: result.customerId || "",
    serviceOrderId: result.serviceOrderId || "",
    amountMinor: result.amountMinor || 0,
    mode,
  })
  const lane = await guardExternalPayment(rpc)
  const provider = lane ? paymentProviderWithLane(lane) : paymentProvider()
  const reuseOpen = (session: { url: string | null; status: string; mode: string } | null | undefined) => {
    if (!session?.url || session.status !== "open") return null
    const trusted = trustedStripeUrl(session.url, "checkout")
    if (!trusted) throw new PaymentsDisabledError("Stripe Checkout URL was rejected.")
    return NextResponse.json({ status: "ok", checkoutUrl: trusted, mode: session.mode, confirming: true }, { headers: privateResponseHeaders })
  }
  const scopedCurrent = async () => {
    if (!recheckCurrent) return null
    const current = await recheckCurrent()
    if (current == null || typeof current !== "object") return null
    if (current.status === "confirming") return current
    if (current.status !== "success" || !current.providerOperationId) return null
    return current
  }
  const confirmingResponse = () => NextResponse.json(
    { status: "ok", confirming: true, message: "We’re confirming your payment." },
    { headers: privateResponseHeaders },
  )
  const reuseAuthorized = async (
    session: { id: string; url: string | null; status: string; mode: string; metadata?: Record<string, string> } | null | undefined,
    authority: CustomerCheckoutAuthority,
  ) => {
    const reused = reuseOpen(session)
    if (!reused || !session || !sessionMatchesAuthority(session, authority)) return null
    return reused
  }
  if (result.checkoutSessionId) {
    const original = result
    const observedId = result.checkoutSessionId
    const existing = await provider.retrieveCheckout(observedId)
    if (providerConfirming(existing)) return confirmingResponse()
    const reused = reuseOpen(existing)
    if (reused && existing) {
      const current = await scopedCurrent()
      if (current == null) return reply()
      if (current.status === "confirming") return confirmingResponse()
      if (!sameBinding(original, current)) return reply()
      if (current.checkoutSessionId === existing.id) {
        const authorized = await reuseAuthorized(existing, current)
        if (authorized) return authorized
        return reply()
      }
      if (current.checkoutSessionId) {
        const successor = await provider.retrieveCheckout(current.checkoutSessionId)
        if (providerConfirming(successor)) return confirmingResponse()
        const successorOpen = await reuseAuthorized(successor, current)
        if (successorOpen) return successorOpen
      }
      return reply()
    }
    if (providerExpiredUnpaid(existing) && existing && existing.id === observedId) {
      const current = await scopedCurrent()
      if (current == null) return reply()
      if (current.status === "confirming") return confirmingResponse()
      if (!sameBinding(original, current)) return reply()
      const stillOriginal = current.providerOperationId === original.providerOperationId
        && current.checkoutSessionId === observedId
        && (original.attemptId == null || current.attemptId === original.attemptId)
      if (!stillOriginal) {
        if (!current.checkoutSessionId) {
          result = current
        } else {
          const successor = await provider.retrieveCheckout(current.checkoutSessionId)
          if (providerConfirming(successor)) return confirmingResponse()
          const successorOpen = await reuseAuthorized(successor, current)
          if (successorOpen) return successorOpen
          return reply()
        }
      } else {
        if (!sessionMatchesAuthority(existing, original)) return reply()
        const replaced = await rpc("payment_replace_expired_checkout_v1", {
          p_operation: original.providerOperationId,
          ...declaredLivemodeArgument(),
        }) as {
          status?: string
          providerOperationId?: string
          idempotencyKey?: string
          attemptId?: string
          checkoutSessionId?: string
        }
        if (replaced.status !== "success" || !replaced.providerOperationId || !replaced.idempotencyKey) return reply()
        const after = await scopedCurrent()
        if (after == null) return reply()
        if (after.status === "confirming") return confirmingResponse()
        if (!sameBinding(original, after)) return reply()
        if (agreesWithReplacement(after, replaced)) {
          result = after
          if (result.checkoutSessionId) {
            const mapped = await provider.retrieveCheckout(result.checkoutSessionId)
            if (providerConfirming(mapped)) return confirmingResponse()
            const mappedOpen = await reuseAuthorized(mapped, result)
            if (mappedOpen) return mappedOpen
            return reply()
          }
        } else if (
          after.providerOperationId !== replaced.providerOperationId
          && after.providerOperationId !== original.providerOperationId
        ) {
          if (!after.checkoutSessionId) return reply()
          const later = await provider.retrieveCheckout(after.checkoutSessionId)
          if (providerConfirming(later)) return confirmingResponse()
          const laterOpen = await reuseAuthorized(later, after)
          if (laterOpen) return laterOpen
          return reply()
        } else {
          return reply()
        }
      }
    } else if (existing && existing.status !== "open") {
      return reply()
    }
  }
  const stripeCustomer = await ensureMappedStripeCustomer({
    rpc,
    customerId: result.customerId || "",
    verifiedEmail: presentation.verifiedEmail,
  })
  const successUrl = paymentReturnUrl(origin, result.orderRef)
  const cancelUrl = paymentReturnUrl(origin, result.orderRef)
  const metadata = {
    customerId: result.customerId || "",
    serviceOrderId: result.serviceOrderId || "",
    obligationId: result.obligationId,
    attemptId: result.attemptId,
    orderRef: result.orderRef,
    providerOperationId: result.providerOperationId,
  }
  const checkout = mode === "setup"
    ? await provider.createSetupCheckout({
      idempotencyKey: result.idempotencyKey || "",
      stripeCustomerId: stripeCustomer,
      successUrl,
      cancelUrl,
      metadata,
    })
    : await provider.createPaymentCheckout({
      idempotencyKey: result.idempotencyKey || "",
      stripeCustomerId: stripeCustomer,
      amountMinor: result.amountMinor || 0,
      currency: "GBP",
      serviceCode: presentation.serviceCode,
      successUrl,
      cancelUrl,
      metadata,
    })
  await backend().rpc("payment_record_provider_refs_v1", {
    p_operation: result.providerOperationId, p_object_id: checkout.id, p_object_type: "checkout.session",
  })
  const trusted = trustedStripeUrl(checkout.url, "checkout")
  if (!trusted) throw new PaymentsDisabledError("Stripe Checkout URL was rejected.")
  return NextResponse.json({ status: "ok", checkoutUrl: trusted, mode: checkout.mode, confirming: true }, { headers: privateResponseHeaders })
}

export async function settleRecoveryCancel(
  result: {
    status?: string
    paymentIntentId?: string
    providerOperationId?: string
    idempotencyKey?: string
  },
  recheckCurrent?: () => Promise<CustomerCheckoutAuthority | null | undefined>,
): Promise<boolean | "paid"> {
  if (recheckCurrent) {
    const current = await recheckCurrent()
    if (current?.status === "confirming") return "paid"
    if (current?.status !== "needs_cancel") return false
    result = { ...result, ...current }
  }
  if (!result.paymentIntentId || !result.providerOperationId || !result.idempotencyKey) return false
  const lane = await guardExternalPayment((name, args) => backend().rpc(name, args ?? {}))
  const provider = lane ? paymentProviderWithLane(lane) : paymentProvider()
  const cancelled = await provider.cancelPaymentIntent({
    id: result.paymentIntentId,
    idempotencyKey: result.idempotencyKey,
  })
  if (cancelled.alreadySucceeded) {
    await backend().rpc("payment_record_cancel_v1", {
      p_operation: result.providerOperationId,
      p_payment_intent_id: result.paymentIntentId,
      p_provider_status: "succeeded",
    })
    return "paid"
  }
  if (!cancelled.cancelled) return false
  const recorded = await backend().rpc<{ status?: string }>("payment_record_cancel_v1", {
    p_operation: result.providerOperationId,
    p_payment_intent_id: result.paymentIntentId,
    p_provider_status: cancelled.status,
  })
  return recorded.status === "success"
}

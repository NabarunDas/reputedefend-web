import { NextResponse } from "next/server"
import { normalizeRequestIntent, validateTelloyaEnquiry } from "@/lib/telloya-enquiry"
import { persistTelloyaEnquiry } from "@/lib/telloya-enquiry-intake"
import { getEnquiryCapabilities } from "@/lib/enquiry-contract"
import { legalIdentity } from "@/lib/legal"
import { consumePublicRateLimit } from "@shared/enquiry-rate-limit"
import { ENQUIRY_UNAVAILABLE } from "@shared/enquiry-delivery"
import {
  classifyEnquiryException,
  logEnquiryFailure,
  peekEnquiryBodyLimit,
  readBoundedJsonBody,
  telloyaEnquiryRequestId,
} from "@/lib/enquiry-http"
import {
  TURNSTILE_ACTIONS,
  readTurnstileToken,
  verifyTurnstileToken,
  withoutTurnstileToken,
} from "@shared/security/turnstile"

export const runtime = "nodejs"
export const maxDuration = 60

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function json(body: Record<string, unknown>, status: number, requestId: string) {
  return NextResponse.json(body, {
    status,
    headers: { "x-request-id": requestId },
  })
}

export async function POST(request: Request) {
  const requestId = telloyaEnquiryRequestId(request.headers.get("x-request-id"))
  const capabilities = getEnquiryCapabilities()
  if (!capabilities.submissionEnabled) {
    return json(
      {
        ok: false,
        message: `The enquiry system is being prepared for launch. Please email us at ${legalIdentity.contactEmail} to discuss your requirements.`,
        code: "SERVICE_UNAVAILABLE",
      },
      503,
      requestId,
    )
  }

  const declaredLimit = peekEnquiryBodyLimit(request, requestId)
  if (!declaredLimit.ok) {
    return json(
      { ok: false, message: "Please keep your message within the form limits." },
      declaredLimit.status,
      requestId,
    )
  }

  const limit = await consumePublicRateLimit(request)
  if (!limit.ok) {
    return json({ ok: false, message: ENQUIRY_UNAVAILABLE }, limit.status, requestId)
  }

  const body = await readBoundedJsonBody(request, requestId)
  if (!body.ok) {
    const message = body.status === 413
      ? "Please keep your message within the form limits."
      : "Unable to process this enquiry right now."
    return json({ ok: false, message }, body.status, requestId)
  }

  try {
    const input = body.value && typeof body.value === "object" && !Array.isArray(body.value)
      ? body.value as Record<string, unknown>
      : {}
    const turnstileAction = normalizeRequestIntent(input.requestIntent) === "personalised-demo"
      ? TURNSTILE_ACTIONS.telloyaDemo
      : TURNSTILE_ACTIONS.telloyaEnquiry
    const challenge = await verifyTurnstileToken({
      app: "telloya",
      action: turnstileAction,
      token: readTurnstileToken(input),
    })
    if (!challenge.ok) {
      logEnquiryFailure({ requestId, category: `turnstile_${challenge.reason}`, status: challenge.status })
      return json({ ok: false, message: challenge.message }, challenge.status, requestId)
    }

    const validation = validateTelloyaEnquiry(withoutTurnstileToken(input))

    if (!validation.valid) {
      return json(
        {
          ok: false,
          message: validation.error,
          errors: validation.errors,
        },
        400,
        requestId,
      )
    }

    const data = validation.data
    const submissionKey = typeof input.submissionKey === "string"
      ? input.submissionKey.trim()
      : ""

    if (!submissionKey || !UUID_PATTERN.test(submissionKey)) {
      return json(
        { ok: false, message: "Invalid submission. Please reload the page and try again." },
        400,
        requestId,
      )
    }

    const result = await persistTelloyaEnquiry(data, submissionKey)

    if (!result.ok || result.simulated || !result.persisted) {
      return json(
        { ok: false, message: result.message || "Unable to process this enquiry right now." },
        503,
        requestId,
      )
    }

    if (!result.enquiryRef || !/^TY-\d\d-[A-HJ-NP-Z2-9]{6}$/.test(result.enquiryRef)) {
      logEnquiryFailure({ requestId, category: "missing_reference", status: 500 })
      return json(
        { ok: false, message: "Unable to complete this enquiry right now." },
        500,
        requestId,
      )
    }

    return json(
      {
        ok: true,
        message: result.message,
        enquiryRef: result.enquiryRef,
        receiptEmailSent: result.receiptEmailSent,
        receiptEmailStatus: result.receiptEmailStatus,
        leadConversion: result.leadConversion === true,
      },
      200,
      requestId,
    )
  } catch (error) {
    logEnquiryFailure({
      requestId,
      category: classifyEnquiryException(error),
      status: 500,
    })
    return json(
      { ok: false, message: "Unable to process this enquiry right now." },
      500,
      requestId,
    )
  }
}

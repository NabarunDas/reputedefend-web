import { cookies } from "next/headers"
import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "@/lib/access"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { customerRequestOriginAllowed } from "@/lib/config"
import { portalAvailable, portalSessionCookieName } from "@/lib/portal/config"
import { isUuid } from "@/lib/uuid"
import { commercialSetupHandoverReadEnabled } from "./flag"
import { OFFER_REF } from "./offer-types"

export type ConnectionStage = "before_acceptance" | "waiting_for_telloya" | "ready" | "guide_acknowledged" | "confirmed" | "failed"

export type ConnectionLocation = {
  locationId: string
  locationName: string
  configurationVersion: number
  releaseId: string | null
  stage: ConnectionStage
  e164: string | null
  forwardingLabel: string | null
  carrierName: string | null
  existingNumberMasked: string | null
  customerConfirmed: boolean
  withdrawn: boolean
  guideShared?: boolean
  guideAcknowledged?: boolean
  serviceName?: string | null
  checkStatus?: "not_started" | "pending" | "failed" | "verified"
}

import { type TestSummary } from "./test-summary"

export { testSummaryRows, type TestSummary } from "./test-summary"

export type ConnectionView =
  | { status: "unauthenticated" }
  | { status: "unavailable" }
  | {
      status: "ready"
      reference: string
      businessName: string
      locations: ConnectionLocation[]
      summaries: TestSummary[]
      connectionMethod?: "existing_forwarding" | "managed_business_number" | "unknown"
      managedSetupStatus?: "pending" | "configured" | "verified" | "live" | null
    }

const SIGN_IN = "Sign in again to continue."
const CLOSED = "Telephone connection is not available right now."
const E164 = /^\+[1-9][0-9]{7,14}$/

function reply(message: string, http = 401) {
  return NextResponse.json({ message }, { status: http, headers: privateResponseHeaders })
}

function parseLocation(
  value: unknown,
  connectionMethod: "existing_forwarding" | "managed_business_number" | "unknown" = "existing_forwarding",
): ConnectionLocation | null {
  if (!value || typeof value !== "object") return null
  const row = value as Record<string, unknown>
  if (typeof row.locationId !== "string" || typeof row.locationName !== "string") return null
  if (typeof row.configurationVersion !== "number" || !Number.isInteger(row.configurationVersion) || row.configurationVersion < 1) return null
  if (row.stage !== "before_acceptance" && row.stage !== "waiting_for_telloya" && row.stage !== "ready" && row.stage !== "guide_acknowledged" && row.stage !== "confirmed" && row.stage !== "failed") return null
  if (row.verified !== false || row.live !== false) return null
  const e164 = row.e164 == null ? null : typeof row.e164 === "string" && E164.test(row.e164) ? row.e164 : null
  if (row.e164 != null && e164 == null) return null
  if ((row.stage === "before_acceptance" || row.stage === "waiting_for_telloya") && e164 != null) return null
  const releaseId = typeof row.releaseId === "string" && isUuid(row.releaseId) ? row.releaseId : null
  const guideShared = row.guideShared === true
  const guideAcknowledged = row.guideAcknowledged === true || row.stage === "guide_acknowledged"
  const managed = connectionMethod === "managed_business_number"
  if (managed) {
    if (guideShared || row.stage === "guide_acknowledged" || row.stage === "confirmed") return null
    if (row.forwardingLabel != null) return null
    if (releaseId != null) return null
    if (row.customerConfirmed === true) return null
  } else {
    if (guideShared && (e164 != null || releaseId != null || (row.stage !== "ready" && row.stage !== "guide_acknowledged"))) return null
    if (row.stage === "guide_acknowledged" && (!guideShared || row.customerConfirmed === true)) return null
    if (!guideShared && (row.stage === "ready" || row.stage === "confirmed" || row.stage === "failed") && releaseId == null) return null
  }
  if ((row.stage === "before_acceptance" || row.stage === "waiting_for_telloya") && releaseId != null) return null
  return {
    locationId: row.locationId,
    locationName: row.locationName,
    configurationVersion: row.configurationVersion,
    releaseId,
    stage: row.stage,
    e164,
    forwardingLabel: typeof row.forwardingLabel === "string" ? row.forwardingLabel : null,
    carrierName: typeof row.carrierName === "string" ? row.carrierName : null,
    existingNumberMasked: typeof row.existingNumberMasked === "string" ? row.existingNumberMasked : null,
    customerConfirmed: row.customerConfirmed === true,
    withdrawn: row.withdrawn === true,
    guideShared,
    guideAcknowledged,
    serviceName: typeof row.serviceName === "string" ? row.serviceName : null,
    checkStatus: row.checkStatus === "pending" || row.checkStatus === "failed" || row.checkStatus === "verified" || row.checkStatus === "not_started" ? row.checkStatus : undefined,
  }
}

export async function loadConnection(reference: string): Promise<ConnectionView> {
  if (!commercialSetupHandoverReadEnabled() || !OFFER_REF.test(reference)) return { status: "unavailable" }
  const token = (await cookies()).get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return { status: "unauthenticated" }
  try {
    const row = await backend().rpc<Record<string, unknown> | null>("customer_portal_connection_v1", {
      p_token_hash: tokenHash(token),
      p_selector: reference,
    })
    if (row == null) return { status: "unauthenticated" }
    if (row.status !== "ready" || !Array.isArray(row.locations) || row.live !== false || row.forwardingVerified !== false) {
      return { status: "unavailable" }
    }
    const connectionMethod = row.connectionMethod === "managed_business_number" || row.connectionMethod === "existing_forwarding" || row.connectionMethod === "unknown"
      ? row.connectionMethod
      : "unknown"
    const locations = row.locations.map(location => parseLocation(location, connectionMethod))
    if (locations.some(location => location == null)) return { status: "unavailable" }
    const managedSetupStatus = row.managedSetupStatus === "pending" || row.managedSetupStatus === "configured" || row.managedSetupStatus === "verified" || row.managedSetupStatus === "live"
      ? row.managedSetupStatus
      : null
    return {
      status: "ready",
      reference,
      businessName: typeof row.businessName === "string" ? row.businessName : "Your business",
      locations: locations as ConnectionLocation[],
      summaries: connectionMethod === "managed_business_number"
        ? []
        : await loadTestSummaries(token, reference, shownLocation(locations as ConnectionLocation[]), false),
      connectionMethod,
      managedSetupStatus,
    }
  } catch {
    return { status: "unavailable" }
  }
}

function shownLocation(locations: ConnectionLocation[]): string | null {
  const actionable = locations.find(location => location.stage === "ready" || location.stage === "guide_acknowledged" || location.stage === "failed" || location.stage === "confirmed")
  return (actionable ?? locations[0])?.locationId ?? null
}

export async function loadOwnedTestSummaryLocations(): Promise<string[] | null> {
  const token = (await cookies()).get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return null
  const summaries = await loadTestSummaries(token, null, null, false)
  return summaries.map(summary => summary.locationId)
}

async function loadTestSummaries(
  token: string,
  reference: string | null = null,
  locationId: string | null = null,
  record = true,
): Promise<TestSummary[]> {
  try {
    const row = await backend().rpc<{ label?: unknown; summaries?: unknown } | null>("customer_portal_telloya_test_summary_v1", {
      p_token_hash: tokenHash(token),
      p_reference: reference,
      p_location: locationId,
      p_record: record,
    })
    if (!row || row.label !== "controlled_test" || !Array.isArray(row.summaries)) return []
    const summaries: TestSummary[] = []
    for (const entry of row.summaries) {
      if (!entry || typeof entry !== "object") continue
      const item = entry as Record<string, unknown>
      if (typeof item.locationId !== "string" || !isUuid(item.locationId)) continue
      if (typeof item.summary !== "string" || item.summary.length === 0 || item.label !== "controlled_test") continue
      const optional = (key: string) => typeof item[key] === "string" && (item[key] as string).trim().length > 0 ? (item[key] as string).trim() : null
      summaries.push({
        summaryId: typeof item.summaryId === "string" && isUuid(item.summaryId) ? item.summaryId : undefined,
        locationId: item.locationId,
        createdAt: typeof item.createdAt === "string" ? item.createdAt : null,
        summary: item.summary,
        label: "controlled_test",
        viewed: item.viewed === true,
        callerName: optional("callerName"),
        callbackNumber: optional("callbackNumber"),
        serviceRequested: optional("serviceRequested"),
        jobLocation: optional("jobLocation"),
        callbackWindow: optional("callbackWindow"),
      })
    }
    return summaries
  } catch {
    return []
  }
}

const SUPPORTED_SERVICES = new Set(["3cx", "eight-x-eight", "bt-business", "gamma"])

async function saveConnection(token: string, requestId: string, body: Record<string, unknown>) {
  const slug = typeof body.catalogueSlug === "string" ? body.catalogueSlug : ""
  const serviceName = typeof body.serviceName === "string" ? body.serviceName.trim() : ""
  const carrierName = typeof body.carrierName === "string" ? body.carrierName.trim() : ""
  const businessTelephone = typeof body.businessTelephone === "string" ? body.businessTelephone.trim() : ""
  if (!E164.test(businessTelephone)) return reply("Enter the business number, including the country code.", 400)
  if (slug) {
    if (!SUPPORTED_SERVICES.has(slug) || serviceName.length === 0 || serviceName.length > 80) {
      return reply("Choose a published service, or tell us the provider name so Telloya can help.", 400)
    }
  } else if (!carrierName || carrierName.length > 80 || carrierName.toLowerCase() === "other") {
    return reply("Enter the telephone provider. This page will not invent forwarding codes.", 400)
  }
  try {
    const row = await backend().rpc<Record<string, unknown> | null>("customer_portal_save_connection_v1", {
      p_token_hash: tokenHash(token),
      p_request: requestId,
      p_payload: {
        reference: body.reference,
        locationId: body.locationId,
        configurationVersion: body.configurationVersion,
        businessTelephone,
        catalogueSlug: slug || null,
        serviceName: slug ? serviceName : null,
        carrierName: slug ? null : carrierName,
      },
    })
    if (row == null) return reply(SIGN_IN)
    if (row.status === "ok") {
      return NextResponse.json({
        message: row.released === true
          ? "Your details are saved. The answering number is now on this page. Setting up forwarding is not a technical check, and the receptionist is not answering live calls."
          : "Your details are saved. The provider guide is on this page. The answering number stays hidden until a safe connection test is available, and forwarding is not confirmed.",
      }, { headers: privateResponseHeaders })
    }
    return reply("We couldn't save that just now. Please try again shortly.", row.status === "conflict" ? 409 : 400)
  } catch {
    return reply("We couldn't save that just now. Please try again shortly.", 503)
  }
}

export async function forwardingConfirmation(request: NextRequest) {
  if (!portalAvailable() || !commercialSetupHandoverReadEnabled()) return reply(CLOSED, 403)
  if (!customerRequestOriginAllowed(request.headers.get("origin"), request.nextUrl.origin)) return reply("This request could not be verified.", 403)
  const requestId = request.headers.get("idempotency-key")
  if (!requestId || !isUuid(requestId)) return reply("Missing request key.", 400)
  const token = request.cookies.get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return reply(SIGN_IN)
  let body: Record<string, unknown>
  try {
    body = await request.json() as Record<string, unknown>
  } catch {
    return reply("Please check the form and try again.", 400)
  }
  if (typeof body.reference !== "string" || !OFFER_REF.test(body.reference) || !isUuid(body.locationId)) return reply("Please check the form and try again.", 400)
  if (typeof body.configurationVersion !== "number" || !Number.isInteger(body.configurationVersion) || body.configurationVersion < 1) {
    return reply("Please check the form and try again.", 400)
  }
  if (body.operation === "save") return saveConnection(token, requestId, body)
  if (body.operation !== "confirm" && body.operation !== "withdraw") return reply("Please check the form and try again.", 400)
  if (body.operation === "confirm" && (body.originalSettingsKept !== true || body.restorationKnown !== true)) {
    return reply("Confirm that you kept the original settings and that you know how to restore them. This confirmation is not a technical check.", 400)
  }
  const guideConfirmation = body.guideConfirmation === true
  if (!guideConfirmation && (typeof body.releaseId !== "string" || !isUuid(body.releaseId))) return reply("Please check the form and try again.", 400)
  if (guideConfirmation && body.releaseId != null) return reply("Please check the form and try again.", 400)
  try {
    const row = await backend().rpc<Record<string, unknown> | null>("customer_portal_forwarding_confirmation_v1", {
      p_token_hash: tokenHash(token),
      p_request: requestId,
      p_payload: {
        operation: body.operation,
        reference: body.reference,
        locationId: body.locationId,
        configurationVersion: body.configurationVersion,
        releaseId: guideConfirmation ? null : body.releaseId,
        guideConfirmation,
        originalSettingsKept: body.originalSettingsKept === true,
        restorationKnown: body.restorationKnown === true,
      },
    })
    if (row == null) return reply(SIGN_IN)
    if (row.status === "ok" && body.operation === "withdraw") {
      return NextResponse.json({
        message: guideConfirmation
          ? "Your acknowledgement has been withdrawn. Forwarding was not confirmed, and the answering number stays hidden."
          : "Your confirmation has been withdrawn. The earlier record stays in the history. The receptionist is not answering live calls.",
      }, { headers: privateResponseHeaders })
    }
    if (row.status === "ok" && guideConfirmation) {
      return NextResponse.json({
        message: "Your acknowledgement is recorded. The answering number stays hidden, forwarding is not confirmed, and the receptionist is not answering live calls.",
      }, { headers: privateResponseHeaders })
    }
    if (row.status === "ok") {
      return NextResponse.json({
        message: "Your confirmation is recorded. Telloya still needs to check the connection. The receptionist is not answering live calls.",
      }, { headers: privateResponseHeaders })
    }
    if (row.status === "conflict") return reply("This connection has changed. Refresh the page and try again.", 409)
    if (row.reason === "not_released") return reply("The answering number is not ready to share yet.", 403)
    if (row.status === "forbidden" || row.status === "denied" || row.status === "unavailable") return reply("Telephone connection is not available for this location.", 403)
    if (row.status === "invalid") return reply("Please check the form and try again.", 400)
    return reply("We couldn't save that just now. Please try again shortly.", 503)
  } catch {
    return reply("We couldn't save that just now. Please try again shortly.", 503)
  }
}

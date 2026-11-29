import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { validToken } from "../auth/backend"
import { authConfig, sessionCookie } from "../auth/config"
import { adminCommandOriginError } from "../auth/command-origin"
import { privateResponseHeaders } from "../access"
import { isUuid } from "../records/model"
import { telloyaSalesBootstrapAllowed } from "./telloya-sales-context"
import {
  completeTelloyaDemoHandoff,
  confirmTelloyaPendingAuthority,
  type TelloyaDemoHandoffResult,
} from "./telloya-demo-handoff-complete"
import {
  reconcileTelloyaSalesContext,
  type TelloyaSalesContextOperation,
} from "./telloya-sales-context-reconcile"

export { reconcileTelloyaSalesContext }
export type { TelloyaSalesContextOperation, TelloyaDemoHandoffResult }

export type TelloyaSalesContextHttpOperation = TelloyaSalesContextOperation | "confirm_authority"

const reply = (message: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ message, ...extra }, { status, headers: privateResponseHeaders })

const OPERATIONS = new Set(["bootstrap", "confirm_business", "confirm_location", "create_location", "confirm_authority"])

export function parseTelloyaSalesContextCommand(body: unknown): {
  enquiryId: string
  operation: TelloyaSalesContextHttpOperation
  businessId?: string
  locationId?: string
  locationName?: string
  country?: string
} | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null
  const record = body as Record<string, unknown>
  const enquiryId = record.enquiryId
  const operation = typeof record.operation === "string" ? record.operation : "bootstrap"
  if (!isUuid(enquiryId) || !OPERATIONS.has(operation)) return null
  if (operation === "confirm_business" && !isUuid(record.businessId)) return null
  if (operation === "confirm_location" && !isUuid(record.locationId)) return null
  if (operation === "create_location") {
    if (record.locationName !== undefined && (typeof record.locationName !== "string" || record.locationName.length > 200)) return null
    if (record.country !== undefined && (typeof record.country !== "string" || record.country.length > 100)) return null
  }
  return {
    enquiryId,
    operation: operation as TelloyaSalesContextHttpOperation,
    businessId: isUuid(record.businessId) ? record.businessId : undefined,
    locationId: isUuid(record.locationId) ? record.locationId : undefined,
    locationName: typeof record.locationName === "string" ? record.locationName : undefined,
    country: typeof record.country === "string" ? record.country : undefined,
  }
}

export async function telloyaSalesContextCommand(request: NextRequest) {
  const config = authConfig()
  if (!config) return reply("The workspace is unavailable. Please try again shortly.", 503)
  const originMessage = adminCommandOriginError(request.headers.get("origin"), request.nextUrl.origin, config, "Reload this page and try again.")
  if (originMessage) return reply(originMessage, 403)
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply("Reload this page and try again.", 415)
  const token = request.cookies.get(sessionCookie)?.value
  const key = request.headers.get("idempotency-key")
  if (!validToken(token)) return reply("Please sign in again.", 401)
  if (!isUuid(key)) return reply("Reload the form and try again.", 400)
  if (!telloyaSalesBootstrapAllowed()) {
    return reply("Telloya sales-context bootstrap stays closed outside Preview with the journey flag enabled.", 403)
  }
  try {
    const reader = request.body?.getReader()
    const decoder = new TextDecoder()
    let raw = "", size = 0
    if (reader) for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 8192) { await reader.cancel(); return reply("That request is too large.", 413) }
      raw += decoder.decode(value, { stream: true })
    }
    raw += decoder.decode()
    let body: unknown
    try { body = JSON.parse(raw) } catch { return reply("Please check the form and try again.", 400) }
    const parsed = parseTelloyaSalesContextCommand(body)
    if (!parsed) return reply("Check the enquiry before preparing the offer workspace.", 400)
    if (parsed.operation === "confirm_authority") {
      const result = await confirmTelloyaPendingAuthority({
        token,
        enquiryId: parsed.enquiryId,
        idempotencyKey: key,
      })
      return reply(result.message, result.status)
    }
    const result = await reconcileTelloyaSalesContext({
      token,
      enquiryId: parsed.enquiryId,
      operation: parsed.operation,
      businessId: parsed.businessId,
      locationId: parsed.locationId,
      locationName: parsed.locationName,
      country: parsed.country,
      idempotencyKey: key,
    })
    return reply(result.message, result.status, result.exception ? { exception: result.exception } : {})
  } catch {
    return reply("We couldn’t prepare the offer workspace. Reload the enquiry before trying again.", 503)
  }
}

/** Used after a successful COMPLETED demo transition. Never blocks demo recording. */
export async function reconcileTelloyaSalesContextAfterDemo(input: {
  token: string
  enquiryId: string
  idempotencyKey: string
  handoff?: {
    locationName: string
    country: string
    representativeName: string
    representativeRole: string
    authorityAttested: boolean
    authorityEvidence: string
  }
}): Promise<TelloyaDemoHandoffResult | null> {
  if (!telloyaSalesBootstrapAllowed()) return null
  try {
    return await completeTelloyaDemoHandoff(input)
  } catch {
    return { message: "Telloya sales-context bootstrap could not finish. Open the enquiry to retry." }
  }
}

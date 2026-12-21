import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "@/lib/access"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { customerRequestOriginAllowed } from "@/lib/config"
import { portalAvailable, portalSessionCookieName } from "@/lib/portal/config"
import { isUuid } from "@/lib/uuid"
import { commercialOfferAcceptEnabled } from "./flag"
import { OFFER_REF } from "./offer-types"

const SIGN_IN = "Sign in again to continue."
const NOT_READY = "Service details are not available right now. Refresh the page and try again."
const CONFIRM = "Confirm the agreement before continuing."
const STALE = "This page is out of date. Refresh it and try again. The offer has not been accepted."
const UNAVAILABLE = "We couldn't record acceptance for this offer just now. This does not say that there is no offer."
const RETRY = "We couldn't complete that step. Please try again shortly."
const CLOSED = "Acceptance is not available."
const OUTCOMES: Record<string, string> = {
  withdrawn: "This offer has been withdrawn. It cannot be accepted.",
  expired: "This offer has expired. It cannot be accepted.",
  superseded: "This offer has been replaced. It cannot be accepted.",
  changed: "This offer has changed. Refresh the page before doing anything else. It has not been accepted.",
  terms_pending: "The agreement for this offer is not available yet. It cannot be accepted.",
  conditions_pending: "The commercial terms for this offer are not available yet. It cannot be accepted.",
}

const KEYS = [
  "selector",
  "offerVersion",
  "priceMinor",
  "taxBehaviour",
  "taxMinor",
  "cadence",
  "agreementRef",
  "agreementAccepted",
  "recurringConsent",
  "confirmations",
  "conditions",
] as const

const CONDITION_KEYS = [
  "tier",
  "includedMinutes",
  "minutesRollover",
  "baseAmountMinor",
  "guardIncluded",
  "guardUnitMinor",
  "guardQuantity",
  "overagePermitted",
  "overageRateMinor",
  "overageOptIn",
  "overageCapMinor",
] as const

const MANAGED_CONDITION_KEYS = [
  "managedBusinessNumberIncluded",
  "managedBusinessNumberMinor",
  "managedRoutingMinutes",
] as const

const TIERS = new Set(["Basic", "Growth", "Pro", "Custom"])

const reply = (message: string, http = 401) =>
  NextResponse.json({ message }, { status: http, headers: privateResponseHeaders })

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

function integer(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) return null
  return value
}

function conditions(value: unknown, priceMinor: number): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  const extra = Object.keys(row).filter(name => !CONDITION_KEYS.includes(name as typeof CONDITION_KEYS[number]))
  if (CONDITION_KEYS.some(name => !Object.hasOwn(row, name))) return null
  if (extra.length !== 0 && (
    extra.length !== MANAGED_CONDITION_KEYS.length
    || MANAGED_CONDITION_KEYS.some(name => !extra.includes(name))
  )) return null
  if (typeof row.tier !== "string" || !TIERS.has(row.tier)) return null
  const includedMinutes = row.includedMinutes == null ? null : integer(row.includedMinutes, 1, 1_000_000)
  if (row.includedMinutes != null && includedMinutes == null) return null
  if (row.tier !== "Custom" && includedMinutes == null) return null
  if (typeof row.minutesRollover !== "boolean" || typeof row.guardIncluded !== "boolean") return null
  if (typeof row.overagePermitted !== "boolean" || typeof row.overageOptIn !== "boolean") return null
  const baseAmountMinor = integer(row.baseAmountMinor, 1, 100_000_000)
  const guardQuantity = integer(row.guardQuantity, 0, 20)
  const guardUnitMinor = row.guardUnitMinor == null ? null : integer(row.guardUnitMinor, 1, 100_000_000)
  const overageRateMinor = row.overageRateMinor == null ? null : integer(row.overageRateMinor, 1, 100_000_000)
  const overageCapMinor = row.overageCapMinor == null ? null : integer(row.overageCapMinor, 1, 100_000_000)
  if (baseAmountMinor == null || guardQuantity == null) return null
  if (row.guardUnitMinor != null && guardUnitMinor == null) return null
  if (row.overageRateMinor != null && overageRateMinor == null) return null
  if (row.overageCapMinor != null && overageCapMinor == null) return null
  if (row.guardIncluded !== guardQuantity > 0) return null
  if (row.guardIncluded && guardUnitMinor == null) return null
  if (row.overagePermitted !== (overageRateMinor != null)) return null
  const managedIncluded = extra.length === MANAGED_CONDITION_KEYS.length && row.managedBusinessNumberIncluded === true
  const managedMinor = row.managedBusinessNumberMinor == null ? null : integer(row.managedBusinessNumberMinor, 1, 100_000_000)
  const managedRoutingMinutes = row.managedRoutingMinutes == null ? null : integer(row.managedRoutingMinutes, 1, 1_000_000)
  if (extra.length !== 0 && !managedIncluded) return null
  if (managedIncluded && (managedMinor !== 999 || managedRoutingMinutes !== 1000)) return null
  if (!managedIncluded && (row.managedBusinessNumberMinor != null || row.managedRoutingMinutes != null)) return null
  if ((baseAmountMinor + (row.guardIncluded ? guardUnitMinor! * guardQuantity : 0) + (managedIncluded ? 999 : 0)) !== priceMinor) return null
  if (row.overageOptIn && (!row.overagePermitted || overageCapMinor == null)) return null
  if (!row.overageOptIn && overageCapMinor != null) return null
  return {
    tier: row.tier,
    includedMinutes,
    minutesRollover: row.minutesRollover,
    baseAmountMinor,
    guardIncluded: row.guardIncluded,
    guardUnitMinor,
    guardQuantity,
    overagePermitted: row.overagePermitted,
    overageRateMinor,
    overageOptIn: row.overageOptIn,
    overageCapMinor,
    ...(managedIncluded
      ? {
          managedBusinessNumberIncluded: true,
          managedBusinessNumberMinor: 999,
          managedRoutingMinutes: 1000,
        }
      : {}),
  }
}

function confirmations(value: unknown): Record<string, true> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  const keys = Object.keys(row)
  if (keys.length > 12) return null
  const clean: Record<string, true> = {}
  for (const key of keys) {
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(key) || row[key] !== true) return null
    clean[key] = true
  }
  return clean
}

export type CommercialOfferCommandData = {
  offerVersion: number
  priceMinor: number
  taxBehaviour: "NOT_APPLICABLE" | "INCLUSIVE" | "EXCLUSIVE"
  taxMinor: number | null
  cadence: "MONTH" | "YEAR" | "ONCE"
  agreementRef: string
  agreementAccepted: true
  recurringConsent: boolean
  confirmations: Record<string, true>
  conditions: Record<string, unknown>
}

/**
 * The same body checks the HTTP handler uses before calling the database.
 * Exported so the integrated offer-acceptance rehearsal can run the real
 * validator without spinning up Next.
 */
export function parseCommercialOfferCommandBody(body: unknown): {
  selector: string
  data: CommercialOfferCommandData
} | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null
  const row = body as Record<string, unknown>
  if (Object.keys(row).length !== KEYS.length || KEYS.some(name => !Object.hasOwn(row, name))) return null
  if (typeof row.selector !== "string" || !OFFER_REF.test(row.selector)) return null
  const offerVersion = integer(row.offerVersion, 1, 1_000_000)
  const priceMinor = integer(row.priceMinor, 1, 100_000_000)
  const taxMinor = row.taxMinor == null ? null : integer(row.taxMinor, 0, 100_000_000)
  if (offerVersion == null || priceMinor == null || (row.taxMinor != null && taxMinor == null)) return null
  if (row.taxBehaviour !== "NOT_APPLICABLE" && row.taxBehaviour !== "INCLUSIVE" && row.taxBehaviour !== "EXCLUSIVE") return null
  if (row.cadence !== "MONTH" && row.cadence !== "YEAR" && row.cadence !== "ONCE") return null
  if (typeof row.agreementRef !== "string" || row.agreementRef.trim().length < 1 || row.agreementRef.length > 200) return null
  if (row.agreementAccepted !== true || typeof row.recurringConsent !== "boolean") return null
  const checked = confirmations(row.confirmations)
  if (!checked) return null
  if ((row.cadence === "MONTH" || row.cadence === "YEAR") && row.recurringConsent !== true) return null
  if (row.cadence === "ONCE" && row.recurringConsent) return null
  const commercial = conditions(row.conditions, priceMinor)
  if (!commercial) return null
  return {
    selector: row.selector,
    data: {
      offerVersion,
      priceMinor,
      taxBehaviour: row.taxBehaviour,
      taxMinor,
      cadence: row.cadence,
      agreementRef: row.agreementRef,
      agreementAccepted: true,
      recurringConsent: row.recurringConsent,
      confirmations: checked,
      conditions: commercial,
    },
  }
}

export async function portalCommercialOfferCommand(request: NextRequest) {
  if (!portalAvailable()) return reply(NOT_READY, 404)
  if (!commercialOfferAcceptEnabled()) return reply(CLOSED, 404)
  if (!originOk(request) || request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return reply(NOT_READY)
  }
  const token = request.cookies.get(portalSessionCookieName())?.value
  const key = request.headers.get("idempotency-key")
  const body = await readJson(request, 8192)
  if (!validToken(token) || !isUuid(key) || !body) return reply(SIGN_IN)
  if (Object.keys(body).length !== KEYS.length || KEYS.some(name => !Object.hasOwn(body, name))) return reply(NOT_READY)
  if (typeof body.selector !== "string" || !OFFER_REF.test(body.selector)) return reply(UNAVAILABLE, 404)
  const parsed = parseCommercialOfferCommandBody(body)
  if (!parsed) return reply(CONFIRM, 400)

  try {
    const result = await backend().rpc<unknown>("customer_portal_commercial_offer_command_v1", {
      p_token_hash: tokenHash(token),
      p_request: key,
      p_selector: parsed.selector,
      p_data: parsed.data,
    })
    if (result == null) return reply(SIGN_IN)
    if (!result || typeof result !== "object" || Array.isArray(result)) return reply(RETRY, 503)
    const status = (result as { status?: unknown }).status
    if (status === "success") return NextResponse.json({ status: "success" }, { headers: privateResponseHeaders })
    if (status === "invalid") return reply(CONFIRM, 400)
    if (status === "conflict") return reply(STALE, 409)
    if (typeof status === "string" && OUTCOMES[status]) return reply(OUTCOMES[status], 409)
    if (status === "unavailable") return reply(UNAVAILABLE, 409)
    return reply(RETRY, 503)
  } catch {
    return reply(RETRY, 503)
  }
}

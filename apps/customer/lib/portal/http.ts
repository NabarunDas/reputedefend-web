import { NextRequest, NextResponse } from "next/server"
import { privateResponseHeaders } from "@/lib/access"
import { backend, newToken, tokenHash, validToken } from "@/lib/backend"
import { CUSTOMER_ADMIN_EMAIL, ensureCustomerAuthIdentity, ensureInvitedAuthIdentity } from "@/lib/action/identity"
import { customerBackendConfig, customerRequestOriginAllowed } from "@/lib/config"
import { validCustomerOtp } from "@/lib/otp"
import {
  INVITED_LOGIN_MESSAGE,
  INVITED_LOGIN_UNAVAILABLE,
  PORTAL_EMAIL_INVALID,
  PORTAL_LOGIN_MESSAGE,
  PORTAL_UNAVAILABLE,
  PORTAL_VERIFY_ERROR,
  normalizePortalEmail,
} from "./email"
import {
  PORTAL_IDLE_SECONDS,
  PORTAL_PENDING_SECONDS,
  PORTAL_SESSION_SECONDS,
  invitedLoginAvailable,
  portalAvailable,
  portalContinueCookieName,
  portalCookieOptions,
  portalInviteCookieName,
  portalPendingCookieName,
  portalSessionCookieName,
} from "./config"
import { productsHubEnabled } from "./products-hub"
import { commercialOfferReadEnabled, onboardingStatusReadEnabled } from "./onboarding/flag"
import { parseOnboardingStatus } from "./onboarding/types"
import {
  INVITED_CONTINUE_PORTAL,
  caseOwned,
  enquiryOwned,
  invitedContinueFromInvitation,
  parsePortalContinueToken,
  setupContinueFromInvitation,
} from "./invited-continue"
import { portalSessionFromToken, type PortalSession } from "./session"
import { telloyaWorkspaceEnabled } from "./telloya/flag"
import { telloyaProviderLane } from "./telloya/lane"
import {
  TURNSTILE_ACTIONS,
  readTurnstileToken,
  verifyTurnstileToken,
  withoutTurnstileToken,
  type TurnstileAction,
} from "../../../../lib/security/turnstile"

const refused = (http = 401) =>
  NextResponse.json({ message: PORTAL_UNAVAILABLE }, { status: http, headers: privateResponseHeaders })

const loginAccepted = () =>
  NextResponse.json({ message: PORTAL_LOGIN_MESSAGE }, { status: 200, headers: privateResponseHeaders })

const verifyDenied = () =>
  NextResponse.json({ message: PORTAL_VERIFY_ERROR }, { status: 401, headers: privateResponseHeaders })

const SESSION_ENDED = "Your session ended for security. Sign in again with a new email code."
const SIGN_OUT_FAILED = "We couldn't sign you out. Try again."

export type PortalDeadlines = {
  authenticatedAt: string
  expiresAt: string
  lastActivityAt: string
  idleExpiresAt: string
}

function deadlinesFrom(session: PortalSession): PortalDeadlines | null {
  const authenticatedAt = Date.parse(session.authenticatedAt)
  const expiresAt = Date.parse(session.expiresAt)
  if (!Number.isFinite(authenticatedAt) || !Number.isFinite(expiresAt)) return null
  const lastActivityAt = session.lastActivityAt ?? session.authenticatedAt
  const idleExpiresAt = session.idleExpiresAt ?? new Date(authenticatedAt + PORTAL_IDLE_SECONDS * 1000).toISOString()
  if (!Number.isFinite(Date.parse(lastActivityAt)) || !Number.isFinite(Date.parse(idleExpiresAt))) return null
  return { authenticatedAt: session.authenticatedAt, expiresAt: session.expiresAt, lastActivityAt, idleExpiresAt }
}

function sessionEnded() {
  return NextResponse.json({ message: SESSION_ENDED }, { status: 401, headers: privateResponseHeaders })
}

const LOGIN_START_BODY_LIMIT = 4096
const LOGIN_RESEND_BODY_LIMIT = 3072

function captchaReply(message: string, status: number, invited = false) {
  return NextResponse.json({ message }, { status, headers: invited ? invitedResponseHeaders : privateResponseHeaders })
}

async function requireTurnstile(action: TurnstileAction, body: Record<string, unknown> | null, invited = false) {
  const challenge = await verifyTurnstileToken({
    app: "customer",
    action,
    token: readTurnstileToken(body),
  })
  if (challenge.ok) return null
  return captchaReply(challenge.message, challenge.status, invited)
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

function jsonRequest(request: NextRequest) {
  return request.headers.get("content-type")?.split(";")[0] === "application/json"
}

function exactKeys(body: Record<string, unknown>, allowed: string[]) {
  const keys = Object.keys(body)
  return keys.length === allowed.length && allowed.every(key => keys.includes(key))
}

function withPending(response: NextResponse, pending: string) {
  const options = portalCookieOptions()
  response.cookies.set(portalPendingCookieName(), pending, { ...options, maxAge: PORTAL_PENDING_SECONDS })
  response.cookies.set(portalInviteCookieName(), "", { ...options, maxAge: 0 })
  return response
}

function clearContinueCookie(response: NextResponse) {
  const options = portalCookieOptions()
  response.cookies.set(portalContinueCookieName(), "", { ...options, maxAge: 0 })
  return response
}

function clearPortalCookies(response: NextResponse) {
  const options = portalCookieOptions()
  response.cookies.set(portalSessionCookieName(), "", { ...options, maxAge: 0 })
  response.cookies.set(portalPendingCookieName(), "", { ...options, maxAge: 0 })
  response.cookies.set(portalInviteCookieName(), "", { ...options, maxAge: 0 })
  return clearContinueCookie(response)
}

type LoginStart = { status?: string; email?: string; customerId?: string }

const invitedResponseHeaders = {
  ...privateResponseHeaders,
  "Referrer-Policy": "no-referrer",
} as const

const invitedJson = (body: unknown, status: number) =>
  NextResponse.json(body, { status, headers: invitedResponseHeaders })

async function sendTrustedOtp(email: string, pendingHash: string, confirmRpc = "customer_portal_confirm_otp_sent_v1", invitationHash = "") {
  if (!email || email.toLowerCase() === CUSTOMER_ADMIN_EMAIL) return false
  const service = backend()
  const invited = confirmRpc !== "customer_portal_confirm_otp_sent_v1"
  const identity = invited
    ? await ensureInvitedAuthIdentity(service.database.auth.admin, email)
    : await ensureCustomerAuthIdentity(service.database.auth.admin, email)
  if (!identity) return false
  const { error } = await service.identity.auth.signInWithOtp({ email, options: { shouldCreateUser: false } })
  if (error) return false
  if (confirmRpc === "customer_portal_confirm_otp_sent_v1") {
    await service.rpc(confirmRpc, { p_pending_hash: pendingHash })
    return true
  }
  const confirmed = await service.rpc<{ status?: string }>(confirmRpc, {
    p_pending_hash: pendingHash,
    p_invitation_hash: invitationHash,
  })
  return confirmed?.status === "ok"
}

export async function startLogin(request: NextRequest) {
  if (!portalAvailable()) return refused(404)
  if (!originOk(request) || !jsonRequest(request)) return refused()
  const body = await readJson(request, LOGIN_START_BODY_LIMIT)
  if (!body || !exactKeys(withoutTurnstileToken(body), ["email"])) return refused()
  const blocked = await requireTurnstile(TURNSTILE_ACTIONS.customerLogin, body)
  if (blocked) return blocked
  const email = normalizePortalEmail(body.email)
  if (!email) return NextResponse.json({ message: PORTAL_EMAIL_INVALID }, { status: 400, headers: privateResponseHeaders })
  const pending = newToken()
  const response = withPending(loginAccepted(), pending)
  try {
    const started = await backend().rpc<LoginStart>("customer_portal_begin_login_v1", {
      p_email: email, p_pending_hash: tokenHash(pending),
    })
    // Awaited so the provider accepts the OTP before this invocation ends.
    // GitHub issue #183 tracks the remaining timing difference.
    if (started.status === "ok" && started.email) await sendTrustedOtp(started.email, tokenHash(pending))
  } catch { /* The generic response is already enumeration-safe. */ }
  return response
}

export async function resendLogin(request: NextRequest) {
  if (!portalAvailable()) return refused(404)
  if (!originOk(request) || !jsonRequest(request)) return refused()
  const body = await readJson(request, LOGIN_RESEND_BODY_LIMIT)
  if (!body || !exactKeys(withoutTurnstileToken(body), [])) return refused()
  const blocked = await requireTurnstile(TURNSTILE_ACTIONS.customerLoginResend, body)
  if (blocked) return blocked
  const pending = request.cookies.get(portalPendingCookieName())?.value
  if (!validToken(pending)) return loginAccepted()
  try {
    const started = await backend().rpc<LoginStart>("customer_portal_begin_resend_v1", { p_pending_hash: tokenHash(pending) })
    // Resend uses the same awaited handoff. Issue #183 tracks the timing difference.
    if (started.status === "ok" && started.email) await sendTrustedOtp(started.email, tokenHash(pending))
  } catch { /* Same browser response either way. */ }
  return loginAccepted()
}

export async function verifyLogin(request: NextRequest) {
  if (!portalAvailable()) return refused(404)
  if (!originOk(request) || !jsonRequest(request)) return refused()
  const pending = request.cookies.get(portalPendingCookieName())?.value
  const body = await readJson(request, 1024)
  if (!validToken(pending) || !body || !exactKeys(body, ["code"]) || !validCustomerOtp(body.code)) {
    return verifyDenied()
  }
  try {
    const allowed = await backend().rpc<LoginStart>("customer_portal_attempt_otp_v1", { p_pending_hash: tokenHash(pending) })
    if (allowed.status !== "ok" || !allowed.email || allowed.email.toLowerCase() === CUSTOMER_ADMIN_EMAIL) return verifyDenied()
    const service = backend()
    const { data, error } = await service.identity.auth.verifyOtp({ email: allowed.email, token: body.code, type: "email" })
    const accessToken = data?.session?.access_token
    if (typeof accessToken !== "string" || !accessToken) return verifyDenied()
    const revoked = await service.revokeProviderSession(accessToken)
    if (!revoked || revoked.error) return verifyDenied()
    const user = data?.user
    const authEmail = user?.email
    if (error || !user?.id || !authEmail || authEmail.toLowerCase() !== allowed.email || !user.email_confirmed_at) {
      return verifyDenied()
    }
    const token = newToken()
    if (token === pending) return verifyDenied()
    const finished = await service.rpc<{ status?: string }>("customer_portal_finish_otp_v1", {
      p_pending_hash: tokenHash(pending),
      p_session_hash: tokenHash(token),
      p_auth_user: user.id,
      p_email: authEmail.toLowerCase(),
    })
    if (finished.status !== "ok") return verifyDenied()
    const session = await service.rpc<Record<string, unknown> | null>("customer_portal_session_v1", { p_token_hash: tokenHash(token) })
    if (!session) return verifyDenied()
    const continuePath = await returningContinuePath(
      tokenHash(token),
      request.cookies.get(portalContinueCookieName())?.value,
    )
    const payload = continuePath === INVITED_CONTINUE_PORTAL
      ? { status: "ok" }
      : { status: "ok", continuePath }
    const response = NextResponse.json(payload, { headers: privateResponseHeaders })
    const options = portalCookieOptions()
    response.cookies.set(portalSessionCookieName(), token, { ...options, maxAge: PORTAL_SESSION_SECONDS })
    response.cookies.set(portalPendingCookieName(), "", { ...options, maxAge: 0 })
    return clearContinueCookie(response)
  } catch { return verifyDenied() }
}

const invitedUnavailable = () => invitedJson({ message: INVITED_LOGIN_UNAVAILABLE }, 401)

const invitedAccepted = () => invitedJson({ message: INVITED_LOGIN_MESSAGE }, 200)

const invitedClosed = (http = 401) => invitedJson({ message: PORTAL_UNAVAILABLE }, http)

const invitedVerifyDenied = () => invitedJson({ message: PORTAL_VERIFY_ERROR }, 401)

function withInvite(response: NextResponse, pending: string, invitationHash: string) {
  const options = portalCookieOptions()
  response.cookies.set(portalPendingCookieName(), pending, { ...options, maxAge: PORTAL_PENDING_SECONDS })
  response.cookies.set(portalInviteCookieName(), invitationHash, { ...options, maxAge: PORTAL_PENDING_SECONDS })
  return clearContinueCookie(response)
}

function invitedCookies(request: NextRequest) {
  const pending = request.cookies.get(portalPendingCookieName())?.value
  const invitationHash = request.cookies.get(portalInviteCookieName())?.value
  if (!validToken(pending) || !validToken(invitationHash)) return null
  return { pending, invitationHash }
}

/** Invitation entrance. The response never includes an email, customer, or business. */
export async function startInvitedLogin(request: NextRequest) {
  if (!invitedLoginAvailable()) return invitedClosed(404)
  if (!originOk(request) || !jsonRequest(request)) return invitedClosed()
  const body = await readJson(request, LOGIN_START_BODY_LIMIT)
  const token = typeof body?.token === "string" ? body.token : undefined
  if (!body || !exactKeys(withoutTurnstileToken(body), ["token"]) || !validToken(token)) return invitedUnavailable()
  const blocked = await requireTurnstile(TURNSTILE_ACTIONS.customerInvite, body, true)
  if (blocked) return blocked
  const pending = newToken()
  const invitationHash = tokenHash(token)
  if (pending === token) return invitedUnavailable()
  try {
    const started = await backend().rpc<LoginStart>("customer_portal_begin_invited_login_v1", {
      p_invitation_hash: invitationHash,
      p_pending_hash: tokenHash(pending),
    })
    if (started.status !== "ok" || !started.email) return invitedUnavailable()
    const sent = await sendTrustedOtp(started.email, tokenHash(pending), "customer_portal_confirm_invited_otp_sent_v1", invitationHash)
    if (!sent) return invitedUnavailable()
  } catch {
    return invitedUnavailable()
  }
  return withInvite(invitedAccepted(), pending, invitationHash)
}

export async function resendInvitedLogin(request: NextRequest) {
  if (!invitedLoginAvailable()) return invitedClosed(404)
  if (!originOk(request) || !jsonRequest(request)) return invitedClosed()
  const body = await readJson(request, LOGIN_RESEND_BODY_LIMIT)
  const cookies = invitedCookies(request)
  if (!body || !exactKeys(withoutTurnstileToken(body), []) || !cookies) return invitedUnavailable()
  const blocked = await requireTurnstile(TURNSTILE_ACTIONS.customerInviteResend, body, true)
  if (blocked) return blocked
  try {
    const started = await backend().rpc<LoginStart>("customer_portal_begin_invited_resend_v1", {
      p_pending_hash: tokenHash(cookies.pending),
      p_invitation_hash: cookies.invitationHash,
    })
    if (started.status === "ok" && started.email) {
      await sendTrustedOtp(started.email, tokenHash(cookies.pending), "customer_portal_confirm_invited_otp_sent_v1", cookies.invitationHash)
    }
  } catch { /* The browser message stays the same. */ }
  return invitedAccepted()
}

export async function verifyInvitedLogin(request: NextRequest) {
  if (!invitedLoginAvailable()) return invitedClosed(404)
  if (!originOk(request) || !jsonRequest(request)) return invitedClosed()
  const cookies = invitedCookies(request)
  const body = await readJson(request, 1024)
  if (!cookies || !body || !exactKeys(body, ["code"]) || !validCustomerOtp(body.code)) return invitedVerifyDenied()
  try {
    const allowed = await backend().rpc<LoginStart>("customer_portal_attempt_invited_otp_v1", {
      p_pending_hash: tokenHash(cookies.pending),
      p_invitation_hash: cookies.invitationHash,
    })
    if (allowed.status !== "ok" || !allowed.email || allowed.email.toLowerCase() === CUSTOMER_ADMIN_EMAIL) return invitedVerifyDenied()
    const service = backend()
    const { data, error } = await service.identity.auth.verifyOtp({ email: allowed.email, token: body.code, type: "email" })
    const accessToken = data?.session?.access_token
    if (typeof accessToken !== "string" || !accessToken) return invitedVerifyDenied()
    const revoked = await service.revokeProviderSession(accessToken)
    if (!revoked || revoked.error) return invitedVerifyDenied()
    const user = data?.user
    const authEmail = user?.email
    if (error || !user?.id || !authEmail || authEmail.toLowerCase() !== allowed.email || !user.email_confirmed_at) return invitedVerifyDenied()
    const token = newToken()
    if (token === cookies.pending) return invitedVerifyDenied()
    const finished = await service.rpc<{ status?: string }>("customer_portal_finish_invited_otp_v1", {
      p_pending_hash: tokenHash(cookies.pending),
      p_session_hash: tokenHash(token),
      p_auth_user: user.id,
      p_email: authEmail.toLowerCase(),
      p_invitation_hash: cookies.invitationHash,
    })
    if (finished.status !== "ok") return invitedVerifyDenied()
    const session = await service.rpc<Record<string, unknown> | null>("customer_portal_session_v1", { p_token_hash: tokenHash(token) })
    if (!session) return invitedVerifyDenied()
    const continuePath = await invitedOfferContinuePath(tokenHash(token), cookies.invitationHash)
    const payload = continuePath === INVITED_CONTINUE_PORTAL
      ? { status: "ok" }
      : { status: "ok", continuePath }
    const response = invitedJson(payload, 200)
    const options = portalCookieOptions()
    response.cookies.set(portalSessionCookieName(), token, { ...options, maxAge: PORTAL_SESSION_SECONDS })
    response.cookies.set(portalPendingCookieName(), "", { ...options, maxAge: 0 })
    response.cookies.set(portalInviteCookieName(), "", { ...options, maxAge: 0 })
    return clearContinueCookie(response)
  } catch { return invitedVerifyDenied() }
}

async function invitedOfferContinuePath(sessionHash: string, invitationHash: string): Promise<string> {
  if (!productsHubEnabled() || !onboardingStatusReadEnabled() || !commercialOfferReadEnabled()) {
    return INVITED_CONTINUE_PORTAL
  }
  try {
    const bound = await backend().rpc<{ offerRef?: string } | null>("customer_portal_invitation_offer_ref_v1", {
      p_token_hash: sessionHash,
      p_invitation_hash: invitationHash,
    })
    const row = await backend().rpc<unknown>("customer_portal_onboarding_status_v1", { p_token_hash: sessionHash })
    const parsed = parseOnboardingStatus(row)
    if (!parsed) return INVITED_CONTINUE_PORTAL
    return invitedContinueFromInvitation(parsed.requests, bound?.offerRef ?? null)
  } catch {
    return INVITED_CONTINUE_PORTAL
  }
}

async function returningContinuePath(sessionHash: string, token: unknown): Promise<string> {
  const destination = parsePortalContinueToken(token)
  if (!destination) return INVITED_CONTINUE_PORTAL
  if (destination.kind === "offer") {
    return returningOfferContinuePath(sessionHash, destination.value)
  }
  if (destination.kind === "enquiry") {
    return returningEnquiryContinuePath(sessionHash, destination.value)
  }
  if (destination.kind === "telloya") {
    if (!telloyaWorkspaceEnabled()) return INVITED_CONTINUE_PORTAL
    return destination.path
  }
  if (destination.kind === "payments") {
    if (!productsHubEnabled()) return INVITED_CONTINUE_PORTAL
    return destination.path
  }
  if (destination.kind === "recovery") {
    if (!productsHubEnabled()) return INVITED_CONTINUE_PORTAL
    return destination.path
  }
  if (destination.kind === "case") {
    return returningCaseContinuePath(sessionHash, destination.path)
  }
  if (destination.kind === "setup") {
    return returningSetupContinuePath(sessionHash, destination.path, destination.value)
  }
  return INVITED_CONTINUE_PORTAL
}

async function returningCaseContinuePath(sessionHash: string, path: string): Promise<string> {
  const match = /^\/portal\/cases\/((?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6})(?:\/(service|payments|documents))?$/.exec(path)
  if (!match) return INVITED_CONTINUE_PORTAL
  try {
    const row = await backend().rpc<unknown>("customer_portal_case_v1", {
      p_token_hash: sessionHash,
      p_reference: match[1],
    })
    if (!caseOwned(row)) return INVITED_CONTINUE_PORTAL
    return path
  } catch {
    return INVITED_CONTINUE_PORTAL
  }
}

async function returningOfferContinuePath(sessionHash: string, offerRef: string): Promise<string> {
  if (!productsHubEnabled() || !onboardingStatusReadEnabled() || !commercialOfferReadEnabled()) {
    return INVITED_CONTINUE_PORTAL
  }
  try {
    const row = await backend().rpc<unknown>("customer_portal_onboarding_status_v1", { p_token_hash: sessionHash })
    const parsed = parseOnboardingStatus(row)
    if (!parsed) return INVITED_CONTINUE_PORTAL
    return invitedContinueFromInvitation(parsed.requests, offerRef)
  } catch {
    return INVITED_CONTINUE_PORTAL
  }
}

async function returningEnquiryContinuePath(sessionHash: string, selector: string): Promise<string> {
  if (!telloyaWorkspaceEnabled()) return INVITED_CONTINUE_PORTAL
  const environment = telloyaProviderLane()
  if (!environment) return INVITED_CONTINUE_PORTAL
  try {
    const row = await backend().rpc<unknown>("customer_portal_telloya_enquiry_v1", {
      p_token_hash: sessionHash,
      p_enquiry_selector: selector,
      p_environment: environment,
    })
    if (!enquiryOwned(row)) return INVITED_CONTINUE_PORTAL
    return `/portal/telloya/enquiries/${selector}`
  } catch {
    return INVITED_CONTINUE_PORTAL
  }
}

async function returningSetupContinuePath(sessionHash: string, path: string, token: string): Promise<string> {
  if (!productsHubEnabled()) return INVITED_CONTINUE_PORTAL
  if (token === "setup") return path
  const offerRef = token.startsWith("setup-conn-")
    ? token.slice("setup-conn-".length)
    : token.startsWith("setup-rx-")
      ? token.slice("setup-rx-".length)
      : null
  if (!offerRef) return INVITED_CONTINUE_PORTAL
  if (!onboardingStatusReadEnabled() || !commercialOfferReadEnabled()) return INVITED_CONTINUE_PORTAL
  try {
    const row = await backend().rpc<unknown>("customer_portal_onboarding_status_v1", { p_token_hash: sessionHash })
    const parsed = parseOnboardingStatus(row)
    if (!parsed) return INVITED_CONTINUE_PORTAL
    const suffix = token.startsWith("setup-conn-") ? "connection" : "receptionist"
    return setupContinueFromInvitation(parsed.requests, offerRef, suffix)
  } catch {
    return INVITED_CONTINUE_PORTAL
  }
}

export async function signOutPortal(request: NextRequest) {
  if (!portalAvailable()) return refused(404)
  if (!originOk(request) || !jsonRequest(request)) return refused()
  const body = await readJson(request, 256)
  if (!body || !exactKeys(body, [])) return refused()
  const token = request.cookies.get(portalSessionCookieName())?.value
  if (customerBackendConfig() && validToken(token)) {
    try {
      const revoked = await backend().rpc<{ status?: string }>("customer_portal_sign_out_v1", { p_token_hash: tokenHash(token) })
      if (revoked?.status !== "ok") {
        return NextResponse.json({ message: SIGN_OUT_FAILED }, { status: 503, headers: privateResponseHeaders })
      }
    } catch {
      return NextResponse.json({ message: SIGN_OUT_FAILED }, { status: 503, headers: privateResponseHeaders })
    }
  }
  return clearPortalCookies(NextResponse.json({ status: "ok" }, { headers: privateResponseHeaders }))
}

/** Read-only. Prefetch and polling hit this path and must not move last_activity_at. */
export async function readPortalSession(request: NextRequest) {
  if (!portalAvailable()) return refused(404)
  if (request.method !== "GET" && request.method !== "HEAD") return refused()
  const token = request.cookies.get(portalSessionCookieName())?.value
  const session = await portalSessionFromToken(token)
  const deadlines = session ? deadlinesFrom(session) : null
  if (!deadlines) {
    const response = sessionEnded()
    return validToken(token) ? clearPortalCookies(response) : response
  }
  return NextResponse.json({ status: "ok", ...deadlines }, { headers: privateResponseHeaders })
}

type TouchResult = {
  status?: string
  unchanged?: boolean
  authenticatedAt?: string
  expiresAt?: string
  lastActivityAt?: string
  idleExpiresAt?: string
}

/** Confirms a still-valid session and records genuine activity. An expired row is not rewritten. */
export async function touchPortalSession(request: NextRequest) {
  if (!portalAvailable()) return refused(404)
  if (!originOk(request) || !jsonRequest(request)) return refused()
  const body = await readJson(request, 256)
  if (!body || !exactKeys(body, [])) return refused()
  const token = request.cookies.get(portalSessionCookieName())?.value
  if (!validToken(token)) return sessionEnded()
  try {
    const touched = await backend().rpc<TouchResult>("customer_portal_touch_session_v1", { p_token_hash: tokenHash(token) })
    if (touched?.status !== "ok" || !touched.authenticatedAt || !touched.expiresAt || !touched.lastActivityAt || !touched.idleExpiresAt) {
      const response = sessionEnded()
      return touched?.status === "expired" ? clearPortalCookies(response) : response
    }
    return NextResponse.json({
      status: "ok",
      unchanged: touched.unchanged === true,
      authenticatedAt: touched.authenticatedAt,
      expiresAt: touched.expiresAt,
      lastActivityAt: touched.lastActivityAt,
      idleExpiresAt: touched.idleExpiresAt,
    }, { headers: privateResponseHeaders })
  } catch {
    return NextResponse.json({ message: "We couldn't confirm your session. Try again." }, { status: 503, headers: privateResponseHeaders })
  }
}

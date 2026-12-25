/**
 * Response content-security policies.
 *
 * Next.js writes inline bootstrap scripts into statically rendered marketing
 * HTML. A per-request nonce would make those pages dynamic and bypass the CDN
 * cache, so production keeps 'unsafe-inline' and does not use a nonce.
 * 'unsafe-eval' is limited to the development server. Production, preview, and
 * test responses do not allow it.
 *
 * Google Analytics hosts are listed so the marketing script can load after
 * consent. They are not a reason to load analytics before that choice.
 */

const GOOGLE_TAG_HOST = "https://www.googletagmanager.com"
const GOOGLE_ANALYTICS_CONNECT = [
  "https://www.google-analytics.com",
  "https://*.google-analytics.com",
  GOOGLE_TAG_HOST,
  "https://analytics.google.com",
]
const GOOGLE_ANALYTICS_IMAGES = [
  "https://www.google-analytics.com",
  "https://*.google-analytics.com",
  GOOGLE_TAG_HOST,
]

export const turnstileChallengeOrigin = "https://challenges.cloudflare.com"

function scriptSources(extra = "") {
  const evaluation = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""
  return `script-src 'self' 'unsafe-inline'${evaluation}${extra}`
}

function join(directives) {
  return directives.join("; ")
}

function withTurnstileFrame(frameSrc, turnstile) {
  if (!turnstile) return frameSrc
  if (frameSrc === "'none'") return turnstileChallengeOrigin
  return `${frameSrc} ${turnstileChallengeOrigin}`
}

export function marketingContentSecurityPolicy({ frameSrc = "'none'", turnstile = false } = {}) {
  const turnstileOrigin = turnstile ? ` ${turnstileChallengeOrigin}` : ""
  return join([
    "default-src 'self'",
    scriptSources(` ${GOOGLE_TAG_HOST}${turnstileOrigin}`),
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: ${GOOGLE_ANALYTICS_IMAGES.join(" ")}`,
    "font-src 'self'",
    `connect-src 'self' ${GOOGLE_ANALYTICS_CONNECT.join(" ")}${turnstileOrigin}`,
    `frame-src ${withTurnstileFrame(frameSrc, turnstile)}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
  ])
}

const BRAND_EMAIL_IMAGE_ORIGIN = "https://profilerelaunch.com"

// Public Telloya film. ProfileRelaunch marketing uses Turnstile on frame-src when enabled.
export const telloyaStreamFrameOrigin = "https://customer-k6b36ti9xjcfwdlg.cloudflarestream.com"

function privateAppDirectives(imageSources = "'self' data:") {
  return [
    "default-src 'self'",
    scriptSources(` ${turnstileChallengeOrigin}`),
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    `img-src ${imageSources}`,
    "font-src 'self'",
    `connect-src 'self' https://*.amazonaws.com ${turnstileChallengeOrigin}`,
    `frame-src ${turnstileChallengeOrigin}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
  ]
}

export function privateAppContentSecurityPolicy() {
  return join(privateAppDirectives())
}

// Stored customer email HTML keeps its public logo. A sandboxed preview has an
// opaque origin, so img-src 'self' does not match that image. Admin allows this
// one origin and no other external image host.
export function adminContentSecurityPolicy() {
  return join(privateAppDirectives(`'self' data: ${BRAND_EMAIL_IMAGE_ORIGIN}`))
}

/**
 * Browser signalling for the controlled web call. retell-client-js-sdk 3.0.4
 * posts the WebRTC offer with the page fetch to
 * https://api.retellai.com/webrtc-proxy/{callId}/v1/webrtc/sessions.
 * That request does not go through the server adapter. The private API key
 * stays on the server. This origin is added only on the controlled-test
 * documents. A document loaded under the baseline policy keeps that policy
 * across client-side navigation until a full load of one of those routes.
 */
export const retellSignallingOrigin = "https://api.retellai.com"

export function controlledTestContentSecurityPolicy() {
  const connect = `connect-src 'self' https://*.amazonaws.com ${turnstileChallengeOrigin}`
  return join(privateAppDirectives(`'self' data: ${BRAND_EMAIL_IMAGE_ORIGIN}`).map(directive =>
    directive === connect ? `${connect} ${retellSignallingOrigin}` : directive,
  ))
}

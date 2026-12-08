import { retellSignallingOrigin } from "../../../../lib/security/content-security-policy.mjs"

export type SignallingPreflight = "ready" | "policy"

const probeUrl = `${retellSignallingOrigin}/webrtc-proxy/`

function violationBlocksSignalling(event: Event): boolean {
  const record = event as Event & { effectiveDirective?: string; blockedURI?: string }
  const directive = record.effectiveDirective ?? ""
  const blocked = record.blockedURI ?? ""
  return directive.startsWith("connect-src") && blocked.startsWith(retellSignallingOrigin)
}

/**
 * A document loaded on another Admin screen keeps connect-src 'self' across
 * client-side navigation. The probe carries no API key and no call token.
 * A content-security violation means the request never left the browser.
 * A network failure is not treated as a policy block.
 */
export async function prepareControlledCallSignalling(): Promise<SignallingPreflight> {
  let blocked = false
  const onViolation = (event: Event) => {
    if (violationBlocksSignalling(event)) blocked = true
  }
  document.addEventListener("securitypolicyviolation", onViolation)
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 2000)
  try {
    await fetch(probeUrl, { method: "GET", mode: "no-cors", cache: "no-store", credentials: "omit", signal: controller.signal })
  } catch {
    // The violation listener is the policy signal. A refused or slow connection is not.
  } finally {
    window.clearTimeout(timer)
    document.removeEventListener("securitypolicyviolation", onViolation)
  }
  return blocked ? "policy" : "ready"
}

export function signallingPolicyMessage(): string {
  return "This page was opened from another Admin screen, so the browser is still blocking the audio signalling connection. Reload this setup page before starting the test. No provider call was opened."
}

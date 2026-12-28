import { cookies } from "next/headers"
import { validToken } from "@/lib/backend"
import { invitedLoginAvailable, portalAvailable, portalInviteCookieName, portalPendingCookieName } from "@/lib/portal/config"
import { INVITED_LOGIN_UNAVAILABLE } from "@/lib/portal/email"
import { turnstileBrowserConfig } from "../../../../../../lib/security/turnstile"
import { InvitedLoginClient } from "../[token]/invited-login-client"

export const metadata = { title: "Sign in", referrer: "no-referrer" as const }

export default async function InvitedLoginContinuePage() {
  if (!portalAvailable() || !invitedLoginAvailable()) {
    return <section>
      <h1>Invitation unavailable</h1>
      <p>This invitation is not available right now. Contact ProfileRelaunch if you need a new link.</p>
    </section>
  }
  const jar = await cookies()
  const pending = jar.get(portalPendingCookieName())?.value
  const invitation = jar.get(portalInviteCookieName())?.value
  if (!validToken(pending) || !validToken(invitation)) {
    return <section className="auth-card">
      <p className="eyebrow">CUSTOMER PORTAL</p>
      <h1>Invitation unavailable</h1>
      <p role="alert">{INVITED_LOGIN_UNAVAILABLE}</p>
    </section>
  }
  const turnstile = turnstileBrowserConfig("customer")
  return <InvitedLoginClient token="" initialPhase="code" turnstile={turnstile.enabled ? { siteKey: turnstile.siteKey } : undefined} />
}

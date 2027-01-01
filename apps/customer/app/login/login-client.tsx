"use client"
import Image from "next/image"
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { replaceAuthenticatedDocument, replaceInvitedContinueDocument } from "@/lib/portal/account/document"
import { INVITED_CONTINUE_PORTAL, invitedContinuePath } from "@/lib/portal/invited-continue"
import { brandLogoLight, brandName, marketingOrigin } from "@/lib/brand"
import { PORTAL_EMAIL_INVALID, PORTAL_UNAVAILABLE, PORTAL_VERIFY_ERROR, normalizePortalEmail, portalLoginNotice } from "@/lib/portal/email"
import { CUSTOMER_OTP_PATTERN } from "@/lib/otp"
import { TURNSTILE_ACTIONS, TURNSTILE_TOKEN_FIELD, TURNSTILE_USER_MESSAGE } from "../../../../lib/security/turnstile-public"
import { TurnstileField, type TurnstileFieldHandle } from "../../../../lib/security/turnstile-widget"
import { OtpInput } from "./otp-input"
import { ConnectivityNotice } from "../../../../lib/connectivity-notice"

async function postJson(path: string, body: Record<string, unknown>) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    credentials: "same-origin",
  })
  const payload = await response.json().catch(() => null) as {
    message?: string
    status?: string
    continuePath?: string
  } | null
  return { ok: response.ok, status: response.status, payload }
}

/**
 * `preview` holds a painted sign-in phase for a local visual fixture.
 * The login page does not pass it, and it is not read from the request.
 */
export function LoginClient({ preview, sessionEnded = false, turnstile }: {
  sessionEnded?: boolean
  turnstile?: { siteKey: string }
  preview?: {
    phase?: "email" | "code" | "done"
    email?: string
    code?: string
    error?: string
    resendIn?: number
    pending?: "" | "send" | "resend" | "verify"
  }
} = {}) {
  const [phase, setPhase] = useState<"email" | "code" | "done">(preview?.phase ?? "email")
  const [email, setEmail] = useState(preview?.email ?? "")
  const [typedEmail, setTypedEmail] = useState(preview?.phase === "email" ? "" : preview?.email ?? "")
  const [code, setCode] = useState(preview?.code ?? "")
  const [error, setError] = useState(preview?.error ?? "")
  const [pending, setPending] = useState<"" | "send" | "resend" | "verify">(preview?.pending ?? "")
  const [resendIn, setResendIn] = useState(preview?.resendIn ?? 0)
  const [continuePath, setContinuePath] = useState(INVITED_CONTINUE_PORTAL)
  const codeInput = useRef<HTMLInputElement>(null)
  const turnstileRef = useRef<TurnstileFieldHandle>(null)
  const pendingRef = useRef(false)
  const busy = pending !== ""

  async function withTurnstile(body: Record<string, unknown>) {
    if (!turnstile?.siteKey) return body
    const token = await turnstileRef.current?.waitForToken() ?? ""
    if (!token) return null
    return { ...body, [TURNSTILE_TOKEN_FIELD]: token }
  }

  useEffect(() => {
    if (phase === "code") codeInput.current?.focus()
  }, [phase])

  useEffect(() => {
    if (phase !== "done" || preview) return
    if (continuePath === INVITED_CONTINUE_PORTAL) replaceAuthenticatedDocument("portal")
    else replaceInvitedContinueDocument(continuePath)
  }, [continuePath, phase, preview])

  useEffect(() => {
    if (preview || resendIn <= 0) return
    const timer = window.setInterval(() => setResendIn(current => (current > 0 ? current - 1 : 0)), 1000)
    return () => window.clearInterval(timer)
  }, [preview, resendIn])

  async function sendCode(event: FormEvent) {
    event.preventDefault()
    if (pendingRef.current) return
    setError("")
    const typed = email.trim()
    if (!normalizePortalEmail(typed)) {
      setError(PORTAL_EMAIL_INVALID)
      return
    }
    pendingRef.current = true
    setPending("send")
    try {
      const payload = await withTurnstile({ email: typed })
      if (!payload) {
        setError(TURNSTILE_USER_MESSAGE.retry)
        return
      }
      const result = await postJson("/api/portal/auth/start", payload)
      if (result.status === 400) {
        setError(PORTAL_EMAIL_INVALID)
        return
      }
      if (result.status === 403 || result.status === 503) {
        setError(typeof result.payload?.message === "string" && result.payload.message
          ? result.payload.message
          : TURNSTILE_USER_MESSAGE.retry)
        return
      }
      if (!result.ok) {
        setError(PORTAL_UNAVAILABLE)
        return
      }
      setTypedEmail(typed)
      setCode("")
      setPhase("code")
      setResendIn(60)
    } catch {
      setError(PORTAL_UNAVAILABLE)
    } finally {
      pendingRef.current = false
      setPending("")
      turnstileRef.current?.reset()
    }
  }

  async function resend() {
    if (resendIn > 0 || pendingRef.current) return
    pendingRef.current = true
    setError("")
    setPending("resend")
    try {
      const payload = await withTurnstile({})
      if (!payload) {
        setError(TURNSTILE_USER_MESSAGE.retry)
        return
      }
      const result = await postJson("/api/portal/auth/resend", payload)
      if (result.status === 403 || result.status === 503) {
        setError(typeof result.payload?.message === "string" && result.payload.message
          ? result.payload.message
          : TURNSTILE_USER_MESSAGE.retry)
      } else if (!result.ok) setError(PORTAL_UNAVAILABLE)
      else setResendIn(60)
    } catch {
      setError(PORTAL_UNAVAILABLE)
    } finally {
      pendingRef.current = false
      setPending("")
      turnstileRef.current?.reset()
    }
  }

  async function verify(event: FormEvent) {
    event.preventDefault()
    if (pendingRef.current) return
    setError("")
    if (!CUSTOMER_OTP_PATTERN.test(code)) return
    pendingRef.current = true
    setPending("verify")
    try {
      const result = await postJson("/api/portal/auth/verify", { code })
      if (!result.ok || result.payload?.status !== "ok") {
        setError(PORTAL_VERIFY_ERROR)
        return
      }
      setContinuePath(invitedContinuePath(result.payload.continuePath))
      setPhase("done")
    } catch {
      setError(PORTAL_VERIFY_ERROR)
    } finally {
      pendingRef.current = false
      setPending("")
    }
  }

  if (phase === "done") {
    return (
      <LoginGateway phase="done" live={!preview}>
        <section className="login-auth-card" data-phase="done">
          <SignInSteps current="code" />
          <h1>You&apos;re signed in</h1>
          <p className="auth-done" role="status">Opening your customer portal.</p>
        </section>
      </LoginGateway>
    )
  }

  if (phase === "email") {
    return (
      <LoginGateway phase="email" live={!preview}>
        <section className="login-auth-card" data-phase="email">
          <SignInSteps current="email" />
          <p className="login-mobile-step">Step 1 of 2 · Email</p>
          <h1>Welcome back.</h1>
          <p className="login-auth-sub">Sign in to your customer portal</p>
          {sessionEnded ? (
            <p className="notice-danger" role="status">
              Your session ended for security. Sign in again with a new email code.
              Unsaved answers on an open page are not kept. After you sign in, you&apos;ll see the last saved draft for that account.
            </p>
          ) : null}
          <p className="lead">
            Enter your email address and we&apos;ll send you an eight-digit sign-in code. No password needed.
            If you received an invitation or offer email, the link in that email opens this secure sign-in and emails a one-time code.
            This page does not say whether an account exists.
          </p>
          <form className="login-auth-form" onSubmit={sendCode} aria-busy={pending === "send"}>
            <label htmlFor="portal-email">Email address</label>
            <div className="login-email-field">
              <span className="login-email-icon" aria-hidden="true">
                <EmailIcon />
              </span>
              <input
                id="portal-email"
                name="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                maxLength={320}
                placeholder="you@example.com"
                value={email}
                onChange={event => setEmail(event.target.value)}
                required
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "portal-email-error" : undefined}
              />
            </div>
            {error ? <p id="portal-email-error" className="notice-danger" role="alert">{error}</p> : null}
            {turnstile?.siteKey ? (
              <TurnstileField
                ref={turnstileRef}
                siteKey={turnstile.siteKey}
                action={TURNSTILE_ACTIONS.customerLogin}
                className="turnstile-field"
              />
            ) : null}
            <button type="submit" className="login-primary" disabled={busy}>
              {pending === "send" ? "Sending code…" : "Send sign-in code"}
            </button>
          </form>
          <p className="auth-note login-secure-note">
            <span className="login-secure-icon" aria-hidden="true"><ShieldIcon /></span>
            Secure, passwordless sign-in.
          </p>
          <p className="login-support-line">
            Having trouble signing in?{" "}
            <a href={`${marketingOrigin}/contact`}>Contact support</a>
          </p>
        </section>
      </LoginGateway>
    )
  }

  return (
    <LoginGateway phase="code" live={!preview}>
      <section className="login-auth-card" data-phase="code">
        <SignInSteps current="code" />
        <div className="login-verify-mark" aria-hidden="true">
          <EmailCheckIcon />
        </div>
        <h1>Check your email.</h1>
        <p className="lead" role="status">{portalLoginNotice(typedEmail)}</p>
        <form className="login-auth-form" onSubmit={verify} aria-busy={pending === "verify"}>
          <label htmlFor="portal-code">Verification code</label>
          <OtpInput
            id="portal-code"
            value={code}
            onChange={setCode}
            inputRef={codeInput}
            invalid={Boolean(error)}
            describedBy={error ? "portal-code-error" : undefined}
          />
          {error ? <p id="portal-code-error" className="notice-danger" role="alert">{error}</p> : null}
          <button
            type="submit"
            className="login-primary"
            disabled={busy || !CUSTOMER_OTP_PATTERN.test(code)}
          >
            {pending === "verify" ? "Verifying…" : "Verify and sign in"}
          </button>
        </form>
        {turnstile?.siteKey ? (
          <TurnstileField
            ref={turnstileRef}
            siteKey={turnstile.siteKey}
            action={TURNSTILE_ACTIONS.customerLoginResend}
            className="turnstile-field"
          />
        ) : null}
        <div className="login-code-actions">
          <button type="button" className="login-text-action" disabled={busy || resendIn > 0} onClick={resend}>
            {resendIn > 0 ? <>Resend code (<span className="auth-count">{resendIn}</span>)</> : "Resend code"}
          </button>
          <button
            type="button"
            className="login-text-action"
            disabled={busy}
            onClick={() => { setPhase("email"); setCode(""); setError(""); setResendIn(0) }}
          >
            Change email
          </button>
        </div>
        <p className="login-spam-hint">Can&apos;t find the email? Check your spam or junk folder.</p>
      </section>
    </LoginGateway>
  )
}

function LoginGateway({ phase, live = true, children }: { phase: "email" | "code" | "done"; live?: boolean; children: ReactNode }) {
  return (
    <div className="login-gateway" data-phase={phase}>
      <aside className="login-brand-panel" aria-label={`${brandName} customer portal`}>
        <div className="login-brand-copy">
          <Image
            src={brandLogoLight}
            alt={brandName}
            width={1932}
            height={446}
            sizes="(max-width: 900px) 168px, 220px"
            className="login-brand-logo"
            priority
          />
          <p className="login-brand-kicker">Your connected business</p>
          <h2 className="login-brand-title"><span>Your business.</span>{" "}<em>All in one place.</em></h2>
          <p className="login-brand-lead">One secure account for the services that support your business.</p>
        </div>
        <div className="login-brand-art" aria-hidden="true">
          <ConnectedServicesArt />
        </div>
        <ProductStrip />
        <p className="login-brand-foot">Connected by {brandName}.</p>
      </aside>
      <div className="login-auth-panel">
        {live ? <ConnectivityNotice /> : null}
        {children}
        <div className="login-mobile-portfolio">
          <p className="login-mobile-portfolio-label">Our products</p>
          <ProductStrip compact />
        </div>
      </div>
    </div>
  )
}


/** Decorative, original portfolio artwork. No marketing copy or simulated live UI. */
function ConnectedServicesArt() {
  return (
    <svg className="login-brand-art-image" viewBox="0 0 600 360" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="gateway-atmosphere" cx="50%" cy="45%" r="67%">
          <stop stopColor="#256849" stopOpacity=".68" />
          <stop offset=".54" stopColor="#0A382B" stopOpacity=".5" />
          <stop offset="1" stopColor="#001A15" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="gateway-ribbon" x1="0" y1="1" x2="1" y2="0">
          <stop stopColor="#508D65" stopOpacity="0" />
          <stop offset=".46" stopColor="#C5E8B4" stopOpacity=".6" />
          <stop offset=".75" stopColor="#D4C4A8" stopOpacity=".42" />
          <stop offset="1" stopColor="#508D65" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="gateway-metal" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#F4E5B7" />
          <stop offset=".45" stopColor="#C6AB74" />
          <stop offset="1" stopColor="#8EA98B" />
        </linearGradient>
        <linearGradient id="gateway-tile" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#215741" />
          <stop offset="1" stopColor="#082B23" />
        </linearGradient>
        <radialGradient id="gateway-node-glow">
          <stop stopColor="#A6D995" stopOpacity=".24" />
          <stop offset="1" stopColor="#A6D995" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="600" height="360" fill="url(#gateway-atmosphere)" />
      <g fill="none" stroke="#C5E8B4" strokeOpacity=".12">
        <ellipse cx="300" cy="165" rx="221" ry="113" />
        <ellipse cx="300" cy="165" rx="184" ry="91" />
        <ellipse cx="300" cy="165" rx="248" ry="137" strokeDasharray="2 9" />
      </g>
      <g fill="none" stroke="url(#gateway-ribbon)">
        {Array.from({ length: 11 }, (_, i) => (
          <path key={i} d={`M -45 ${210 + i * 8} C 82 ${54 + i * 9}, 172 ${330 - i * 3}, 320 ${202 + i * 4} S 519 ${28 + i * 8}, 645 ${142 + i * 7}`} strokeWidth={i === 5 ? 2 : .85} />
        ))}
        {Array.from({ length: 5 }, (_, i) => (
          <path key={i} d={`M -20 ${105 + i * 8} C 160 ${-18 + i * 14}, 248 ${230 + i * 4}, 386 ${126 + i * 8} S 565 ${61 + i * 6}, 630 ${78 + i * 10}`} strokeWidth=".8" opacity=".5" />
        ))}
      </g>
      <g stroke="#C5E8B4" strokeWidth="1.4" strokeOpacity=".5" fill="none">
        <path d="M 150 185 Q 220 185 300 130 T 450 185" />
        <path d="M 150 185 Q 300 290 450 185" strokeDasharray="3 7" />
      </g>
      {[
        { x: 150, y: 185 },
        { x: 300, y: 130 },
        { x: 450, y: 185 },
      ].map(({ x, y }) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <circle r="88" fill="url(#gateway-node-glow)" />
          <circle r="61" fill="none" stroke="#C5E8B4" strokeOpacity=".16" />
          <rect x="-43" y="-43" width="86" height="86" rx="24" fill="#001A15" opacity=".4" transform="translate(0 7)" />
          <rect x="-43" y="-43" width="86" height="86" rx="24" fill="url(#gateway-tile)" stroke="url(#gateway-metal)" strokeWidth="1.2" />
          <rect x="-38" y="-38" width="76" height="76" rx="19" fill="none" stroke="#C5E8B4" strokeOpacity=".1" />
        </g>
      ))}
      <g transform="translate(150 185)" fill="url(#gateway-metal)">
        {[15, 29, 44, 24, 36, 19, 10].map((h, i) => (
          <rect key={i} x={-23 + i * 7} y={-h / 2} width="4" height={h} rx="2" />
        ))}
      </g>
      <g transform="translate(300 130)" fill="none" stroke="url(#gateway-metal)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M0 -24 20 -15v17c0 12-10 21-20 25C-10 23-20 14-20 2v-17Z" />
        <path d="m-9 0 6 6 13-14" />
      </g>
      <g transform="translate(450 185)" fill="none" stroke="url(#gateway-metal)" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M-23 20h46M-17 14V3M-5 14V-4M7 14v-13M19 14v-25" />
        <path d="m-20-4 14-12 12 5 14-13m-11 0h11v11" />
      </g>
      <g fill="#D4C4A8">
        <circle cx="80" cy="98" r="2.2" opacity=".75" />
        <circle cx="226" cy="216" r="2.4" opacity=".8" />
        <circle cx="377" cy="155" r="2" opacity=".8" />
        <circle cx="528" cy="105" r="2.2" opacity=".7" />
        <circle cx="500" cy="280" r="1.5" opacity=".5" />
      </g>
    </svg>
  )
}

function ProductStrip({ compact = false }: { compact?: boolean }) {
  return (
    <ul className={compact ? "login-product-strip is-compact" : "login-product-strip"}>
      <li>
        <span className="login-product-icon" aria-hidden="true">
          <Image src="/brand/telloya-connected-t-icon.webp" alt="" width={48} height={48} />
        </span>
        <span className="login-product-copy">
          <strong>Telloya</strong>
          {!compact ? <span>Your AI receptionist</span> : null}
        </span>
      </li>
      <li>
        <span className="login-product-icon" aria-hidden="true"><GuardIcon /></span>
        <span className="login-product-copy">
          <strong>Relaunch Guard</strong>
          {!compact ? <span>Business profile monitoring</span> : null}
        </span>
      </li>
      <li>
        <span className="login-product-icon" aria-hidden="true"><RecoveryIcon /></span>
        <span className="login-product-copy">
          <strong>Recovery &amp; Review Support</strong>
          {!compact ? <span>Reputation support</span> : null}
        </span>
      </li>
    </ul>
  )
}

function SignInSteps({ current }: { current: "email" | "code" }) {
  const emailDone = current === "code"
  return (
    <ol className="login-steps" aria-label="Sign-in steps">
      <li
        className={emailDone ? "is-complete" : undefined}
        {...(current === "email" ? { "aria-current": "step" as const } : {})}
      >
        <span className="login-step-index" aria-hidden="true">{emailDone ? "✓" : "1"}</span>
        <span className="login-step-label">Email</span>
      </li>
      <li {...(current === "code" ? { "aria-current": "step" as const } : {})}>
        <span className="login-step-index" aria-hidden="true">2</span>
        <span className="login-step-label">Verification</span>
      </li>
    </ol>
  )
}

function EmailIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
      <path d="m5 8 7 5 7-5" />
    </svg>
  )
}

function EmailCheckIcon() {
  return (
    <svg width="36" height="36" viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <rect x="6" y="12" width="30" height="22" rx="4" stroke="currentColor" strokeWidth="2.5" />
      <path d="m10 17 11 8 11-8" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="34" cy="34" r="9" fill="var(--green)" />
      <path d="m30.5 34 2.4 2.4 4.8-5" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ShieldIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3 5 6.5v5.2c0 4.4 2.9 8.4 7 9.3 4.1-.9 7-4.9 7-9.3V6.5L12 3Z" />
      <path d="m9.2 12 1.9 1.9 3.8-3.8" />
    </svg>
  )
}

function GuardIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3 5 6.5v5.2c0 4.4 2.9 8.4 7 9.3 4.1-.9 7-4.9 7-9.3V6.5L12 3Z" />
      <path d="m9.2 12 1.9 1.9 3.8-3.8" />
    </svg>
  )
}

function RecoveryIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19V9" />
      <path d="M10 19V5" />
      <path d="M16 19v-7" />
      <path d="m4 13 6-5 6 3 4-4" />
    </svg>
  )
}

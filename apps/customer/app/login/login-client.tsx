"use client"
import Image from "next/image"
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { replaceAuthenticatedDocument } from "@/lib/portal/account/document"
import { brandLogoLight, brandName, marketingOrigin } from "@/lib/brand"
import { PORTAL_EMAIL_INVALID, PORTAL_UNAVAILABLE, PORTAL_VERIFY_ERROR, normalizePortalEmail, portalLoginNotice } from "@/lib/portal/email"
import { CUSTOMER_OTP_PATTERN } from "@/lib/otp"
import { OtpInput } from "./otp-input"

async function postJson(path: string, body: Record<string, unknown>) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    credentials: "same-origin",
  })
  const payload = await response.json().catch(() => null) as { message?: string; status?: string } | null
  return { ok: response.ok, status: response.status, payload }
}

/**
 * `preview` holds a painted sign-in phase for a local visual fixture.
 * The login page does not pass it, and it is not read from the request.
 */
export function LoginClient({ preview, sessionEnded = false }: {
  sessionEnded?: boolean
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
  const codeInput = useRef<HTMLInputElement>(null)
  const busy = pending !== ""

  useEffect(() => {
    if (phase === "code") codeInput.current?.focus()
  }, [phase])

  useEffect(() => {
    if (phase !== "done" || preview) return
    replaceAuthenticatedDocument("portal")
  }, [phase, preview])

  useEffect(() => {
    if (preview || resendIn <= 0) return
    const timer = window.setInterval(() => setResendIn(current => (current > 0 ? current - 1 : 0)), 1000)
    return () => window.clearInterval(timer)
  }, [preview, resendIn])

  async function sendCode(event: FormEvent) {
    event.preventDefault()
    setError("")
    const typed = email.trim()
    if (!normalizePortalEmail(typed)) {
      setError(PORTAL_EMAIL_INVALID)
      return
    }
    setPending("send")
    try {
      const result = await postJson("/api/portal/auth/start", { email: typed })
      if (result.status === 400) {
        setError(PORTAL_EMAIL_INVALID)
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
      setPending("")
    }
  }

  async function resend() {
    if (resendIn > 0 || busy) return
    setError("")
    setPending("resend")
    try {
      const result = await postJson("/api/portal/auth/resend", {})
      if (!result.ok) setError(PORTAL_UNAVAILABLE)
      else setResendIn(60)
    } catch {
      setError(PORTAL_UNAVAILABLE)
    } finally {
      setPending("")
    }
  }

  async function verify(event: FormEvent) {
    event.preventDefault()
    setError("")
    if (!CUSTOMER_OTP_PATTERN.test(code)) return
    setPending("verify")
    try {
      const result = await postJson("/api/portal/auth/verify", { code })
      if (!result.ok || result.payload?.status !== "ok") {
        setError(PORTAL_VERIFY_ERROR)
        return
      }
      setPhase("done")
    } catch {
      setError(PORTAL_VERIFY_ERROR)
    } finally {
      setPending("")
    }
  }

  if (phase === "done") {
    return (
      <LoginGateway phase="done">
        <section className="login-auth-card" data-phase="done">
          <SignInSteps current="code" />
          <h1>You&apos;re signed in</h1>
          <p className="auth-done" role="status">Opening your customer space.</p>
        </section>
      </LoginGateway>
    )
  }

  if (phase === "email") {
    return (
      <LoginGateway phase="email">
        <section className="login-auth-card" data-phase="email">
          <SignInSteps current="email" />
          <p className="login-mobile-step">Step 1 of 2 · Email</p>
          <h1>Welcome back.</h1>
          <p className="login-auth-sub">Sign in to your customer portal</p>
          {sessionEnded && !preview ? (
            <p className="notice-danger" role="status">
              Your session ended for security. Sign in again with a new email code.
            </p>
          ) : null}
          <p className="lead">
            Enter your email address and we&apos;ll send you an eight-digit sign-in code. No password needed.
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
    <LoginGateway phase="code">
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

function LoginGateway({ phase, children }: { phase: "email" | "code" | "done"; children: ReactNode }) {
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
          <h2 className="login-brand-title">Your business. All in one place.</h2>
          <p className="login-brand-lead">One secure account for the services that support your business.</p>
        </div>
        <div className="login-brand-art" aria-hidden="true">
          <Image
            src="/brand/telloya-cinematic-approved.webp"
            alt=""
            width={960}
            height={720}
            sizes="(max-width: 900px) 0px, 42vw"
            className="login-brand-art-image"
            priority
          />
        </div>
        <ProductStrip />
        <p className="login-brand-foot">Connected by {brandName}.</p>
      </aside>
      <div className="login-auth-panel">
        {children}
        <div className="login-mobile-portfolio">
          <p className="login-mobile-portfolio-label">Your connected services</p>
          <ProductStrip compact />
        </div>
      </div>
    </div>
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

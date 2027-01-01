"use client"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { replaceInvitedContinueDocument } from "@/lib/portal/account/document"
import { INVITED_CONTINUE_PORTAL, invitedContinuePath } from "@/lib/portal/invited-continue"
import { INVITED_LOGIN_MESSAGE, INVITED_LOGIN_UNAVAILABLE, PORTAL_UNAVAILABLE, PORTAL_VERIFY_ERROR } from "@/lib/portal/email"
import { CUSTOMER_OTP_PATTERN } from "@/lib/otp"
import { TURNSTILE_ACTIONS, TURNSTILE_TOKEN_FIELD, TURNSTILE_USER_MESSAGE } from "../../../../../../lib/security/turnstile-public"
import { TurnstileField, type TurnstileFieldHandle } from "../../../../../../lib/security/turnstile-widget"
import { OtpInput } from "../../otp-input"
import { ConnectivityNotice } from "../../../../../../lib/connectivity-notice"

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
 * First-time invitation sign-in. The token is posted to the server and is not
 * rendered. The screen never shows an email address or a business name.
 */
export function InvitedLoginClient({ token, initialPhase = "start", turnstile, preview }: {
  token: string
  initialPhase?: "start" | "code"
  turnstile?: { siteKey: string }
  preview?: {
    phase?: "start" | "code" | "done"
    code?: string
    error?: string
    resendIn?: number
    pending?: "" | "send" | "resend" | "verify"
  }
}) {
  const [secret, setSecret] = useState(token)
  const [phase, setPhase] = useState<"start" | "code" | "done">(preview?.phase ?? initialPhase)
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
    const tokenValue = await turnstileRef.current?.waitForToken() ?? ""
    if (!tokenValue) return null
    return { ...body, [TURNSTILE_TOKEN_FIELD]: tokenValue }
  }

  useEffect(() => {
    if (phase === "code") codeInput.current?.focus()
  }, [phase])

  useEffect(() => {
    if (phase !== "done" || preview) return
    replaceInvitedContinueDocument(continuePath)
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
    if (!/^[a-f0-9]{64}$/.test(secret)) {
      setError(INVITED_LOGIN_UNAVAILABLE)
      return
    }
    pendingRef.current = true
    setPending("send")
    try {
      const payload = await withTurnstile({ token: secret })
      if (!payload) {
        setError(TURNSTILE_USER_MESSAGE.retry)
        return
      }
      const result = await postJson("/api/portal/auth/invite/start", payload)
      if (result.status === 403 || result.status === 503) {
        setError(typeof result.payload?.message === "string" && result.payload.message
          ? result.payload.message
          : TURNSTILE_USER_MESSAGE.retry)
        return
      }
      if (!result.ok) {
        setError(INVITED_LOGIN_UNAVAILABLE)
        return
      }
      setSecret("")
      setCode("")
      setPhase("code")
      setResendIn(60)
      if (!preview) {
        try { window.history.replaceState(null, "", "/login/invite/continue") } catch { /* Cookies already hold the challenge. */ }
      }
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
      const result = await postJson("/api/portal/auth/invite/resend", payload)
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
      const result = await postJson("/api/portal/auth/invite/verify", { code })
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
    return <section className="auth-card" data-phase="done">
      <InvitationSteps current="code" />
      <p className="eyebrow">CUSTOMER PORTAL</p>
      <h1>You&apos;re signed in</h1>
      <p className="auth-done" role="status">Opening your customer portal.</p>
    </section>
  }

  if (phase === "start") {
    return <section className="auth-card" data-phase="start">
      <InvitationSteps current="start" />
      <p className="eyebrow">CUSTOMER PORTAL</p>
      <h1>Sign in with your invitation</h1>
      <p className="lead">This opens a secure sign-in. We&apos;ll email a one-time code. This does not take payment or start the service.</p>
      <ConnectivityNotice />
      <form onSubmit={sendCode} aria-busy={pending === "send"}>
        {error ? <p className="notice-danger" role="alert">{error}</p> : null}
        {turnstile?.siteKey ? (
          <TurnstileField
            ref={turnstileRef}
            siteKey={turnstile.siteKey}
            action={TURNSTILE_ACTIONS.customerInvite}
            className="turnstile-field"
          />
        ) : null}
        <button type="submit" disabled={busy}>{pending === "send" ? "Sending code…" : "Email me a sign-in code"}</button>
      </form>
      <p className="auth-note">Secure passwordless sign-in.</p>
    </section>
  }

  return <section className="auth-card" data-phase="code">
    <InvitationSteps current="code" />
    <p className="eyebrow">CUSTOMER PORTAL</p>
    <h1>Check your email</h1>
    <p className="lead" role="status">{INVITED_LOGIN_MESSAGE}</p>
    <ConnectivityNotice />
    <form onSubmit={verify} aria-busy={pending === "verify"}>
      <label htmlFor="invited-portal-code">Eight-digit code</label>
      <OtpInput id="invited-portal-code" value={code} onChange={setCode} inputRef={codeInput} invalid={Boolean(error)} describedBy={error ? "invited-code-error" : undefined} />
      {error ? <p id="invited-code-error" className="notice-danger" role="alert">{error}</p> : null}
      <button type="submit" disabled={busy || !CUSTOMER_OTP_PATTERN.test(code)}>{pending === "verify" ? "Verifying…" : "Verify and sign in"}</button>
    </form>
    {turnstile?.siteKey ? (
      <TurnstileField
        ref={turnstileRef}
        siteKey={turnstile.siteKey}
        action={TURNSTILE_ACTIONS.customerInviteResend}
        className="turnstile-field"
      />
    ) : null}
    <div className="button-row">
      <button type="button" className="secondary" disabled={busy || resendIn > 0} onClick={resend}>
        {resendIn > 0 ? <>Resend code (<span className="auth-count">{resendIn}</span>)</> : "Resend code"}
      </button>
    </div>
  </section>
}

function InvitationSteps({ current }: { current: "start" | "code" }) {
  return (
    <ol className="auth-steps" aria-label="Sign-in steps">
      <li {...(current === "start" ? { "aria-current": "step" as const } : {})}>Invitation</li>
      <li {...(current === "code" ? { "aria-current": "step" as const } : {})}>Code</li>
    </ol>
  )
}

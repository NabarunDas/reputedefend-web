"use client"

import Link from "next/link"
import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import {
  CONTACT_SUBJECTS,
  enquiryLimits,
  validateEnquiry,
  type EnquiryField,
  type EnquiryFieldErrors,
} from "@/lib/enquiry"
import { sendLeadConversion } from "@/lib/analytics"
import { HoneypotField } from "@/components/honeypot-field"
import { TURNSTILE_ACTIONS, TURNSTILE_TOKEN_FIELD, TURNSTILE_USER_MESSAGE } from "@/lib/security/turnstile-public"
import { TurnstileField, type TurnstileFieldHandle } from "@/lib/security/turnstile-widget"
import { ConnectivityNotice } from "@/lib/connectivity-notice"
import styles from "./contact-form.module.css"

export const SUCCESS_COPY = {
  title: "Message received.",
  body:
    "We’ll review your message and reply using the email address you provided. If your question relates to an active Business Profile or review case, we may point you to the dedicated assessment so the relevant information can be collected properly.",
} as const

export const SIMULATED_COPY = {
  kicker: "Development simulation",
  title: "This is not a live message.",
  body:
    "The form worked, but nothing was delivered to a production inbox or CRM. In production, this confirmation will only appear after your message has been saved for us to review.",
} as const

export const SEND_ERROR =
  "We couldn't send your message right now. Your information is still on this page. Please try again shortly."

export const MESSAGE_HINT =
  "Please don't include passwords, OTPs, verification codes, security answers or other account credentials."

const CONTACT_FIELDS: EnquiryField[] = ["fullName", "email", "businessName", "subject", "details"]

export function ContactForm({ turnstile }: { turnstile?: { siteKey: string } }) {
  const formId = useId()
  const submission = useRef<{ signature: string; key: string } | null>(null)
  const summaryRef = useRef<HTMLDivElement>(null)
  const successRef = useRef<HTMLHeadingElement>(null)
  const turnstileRef = useRef<TurnstileFieldHandle>(null)
  const [errors, setErrors] = useState<EnquiryFieldErrors>({})
  const [status, setStatus] = useState<"idle" | "loading" | "success">("idle")
  const [deliveryError, setDeliveryError] = useState(false)
  const [simulated, setSimulated] = useState(false)
  const [statusText, setStatusText] = useState("")

  useEffect(() => {
    if (status === "success") successRef.current?.focus()
  }, [status])

  function goToField(field: EnquiryField) {
    document.getElementById(`${formId}-${field}`)?.focus()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const entries = Object.fromEntries(new FormData(form))
    const body = { ...entries, source: "contact" }
    const checked = validateEnquiry(body)

    if (!checked.valid) {
      setErrors(checked.errors ?? {})
      setDeliveryError(false)
      setStatusText("Please correct the highlighted fields before sending.")
      window.setTimeout(() => summaryRef.current?.focus(), 0)
      return
    }

    const signature = JSON.stringify(checked.data)
    if (!submission.current || submission.current.signature !== signature) submission.current = { signature, key: crypto.randomUUID() }
    setStatus("loading")
    setDeliveryError(false)
    setErrors({})
    setStatusText("Sending your message.")

    try {
      const payload: Record<string, unknown> = { ...body, submissionKey: submission.current.key }
      if (turnstile?.siteKey) {
        const token = await turnstileRef.current?.waitForToken() ?? ""
        if (!token) {
          setStatus("idle")
          setDeliveryError(true)
          setStatusText(TURNSTILE_USER_MESSAGE.retry)
          window.setTimeout(() => summaryRef.current?.focus(), 0)
          return
        }
        payload[TURNSTILE_TOKEN_FIELD] = token
      }

      const res = await fetch("/api/enquiry", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      })
      const json = await res.json() as { ok?: boolean; simulated?: boolean; errors?: EnquiryFieldErrors; message?: string }

      if (json.ok) {
        setSimulated(json.simulated === true)
        setStatus("success")
        setStatusText(json.simulated ? "Development simulation complete." : "Your message has been received.")
        // Contact carries no service value, and the subject is never sent.
        if (json.simulated !== true) sendLeadConversion({ leadType: "contact" })
        return
      }

      if (json.errors && Object.keys(json.errors).length) {
        setErrors(json.errors)
        setStatus("idle")
        setDeliveryError(false)
        setStatusText(json.message ?? "Please correct the highlighted fields before sending.")
        try { turnstileRef.current?.reset() } catch { /* Widget reset is best-effort. */ }
        window.setTimeout(() => summaryRef.current?.focus(), 0)
        return
      }

      setStatus("idle")
      setDeliveryError(true)
      setStatusText(json.message ?? SEND_ERROR)
      try { turnstileRef.current?.reset() } catch { /* Widget reset is best-effort. */ }
      window.setTimeout(() => summaryRef.current?.focus(), 0)
    } catch {
      setStatus("idle")
      setDeliveryError(true)
      setStatusText(SEND_ERROR)
      try { turnstileRef.current?.reset() } catch { /* Widget reset is best-effort. */ }
      window.setTimeout(() => summaryRef.current?.focus(), 0)
    }
  }

  function clearField(field: EnquiryField) {
    setErrors((current) => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  if (status === "success") {
    return (
      <div className={`${styles.success} ${simulated ? styles.successSimulated : ""}`} role="status">
        {simulated ? (
          <>
            <p className={styles.simulated}>{SIMULATED_COPY.kicker}</p>
            <h2 ref={successRef} tabIndex={-1} className={styles.successTitle}>{SIMULATED_COPY.title}</h2>
            <p>{SIMULATED_COPY.body}</p>
          </>
        ) : (
          <>
            <h2 ref={successRef} tabIndex={-1} className={styles.successTitle}>{SUCCESS_COPY.title}</h2>
            <p>{SUCCESS_COPY.body}</p>
          </>
        )}
      </div>
    )
  }

  const errorEntries = Object.entries(errors).filter(([field]) =>
    CONTACT_FIELDS.includes(field as EnquiryField),
  ) as [EnquiryField, string][]
  const showSummary = errorEntries.length > 0 || deliveryError
  const detailsDescribedBy = [
    `${formId}-details-hint`,
    errors.details ? `${formId}-details-error` : null,
  ].filter(Boolean).join(" ")

  return (
    <form
      className={styles.form}
      onSubmit={submit}
      noValidate
      aria-busy={status === "loading"}
      aria-label="General enquiry"
    >
      <ConnectivityNotice />
      <div>
        <p className={styles.formEyebrow}>General enquiry</p>
        <h2 className={styles.formTitle}>Send us a message</h2>
        <p className={styles.formLead}>We only need enough information to understand your question. This is not the form for an active Business Profile or review case.</p>
      </div>

      {showSummary && (
        <div ref={summaryRef} tabIndex={-1} role="alert" className={styles.summary}>
          {deliveryError ? <p>{statusText || SEND_ERROR}</p> : null}
          {errorEntries.length > 0 && (
            <>
              <p>Please correct the following:</p>
              <ul>
                {errorEntries.map(([field, message]) => (
                  <li key={field}>
                    <a
                      href={`#${formId}-${field}`}
                      onClick={(event) => {
                        event.preventDefault()
                        goToField(field)
                      }}
                    >
                      {message}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      <div className={styles.fields}>
        <div className={styles.twoCol}>
          <div className={styles.field}>
            <label htmlFor={`${formId}-fullName`}>Name</label>
            <input
              id={`${formId}-fullName`}
              name="fullName"
              autoComplete="name"
              maxLength={enquiryLimits.fullName}
              required
              className={styles.control}
              aria-invalid={Boolean(errors.fullName) || undefined}
              aria-describedby={errors.fullName ? `${formId}-fullName-error` : undefined}
              onChange={() => clearField("fullName")}
            />
            {errors.fullName ? <p id={`${formId}-fullName-error`} className={styles.error}>{errors.fullName}</p> : null}
          </div>
          <div className={styles.field}>
            <label htmlFor={`${formId}-email`}>Email</label>
            <input
              id={`${formId}-email`}
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              maxLength={enquiryLimits.email}
              required
              className={styles.control}
              aria-invalid={Boolean(errors.email) || undefined}
              aria-describedby={errors.email ? `${formId}-email-error` : undefined}
              onChange={() => clearField("email")}
            />
            {errors.email ? <p id={`${formId}-email-error`} className={styles.error}>{errors.email}</p> : null}
          </div>
        </div>
        <div className={styles.field}>
          <label htmlFor={`${formId}-businessName`}>Business name <span>Optional</span></label>
          <input
            id={`${formId}-businessName`}
            name="businessName"
            autoComplete="organization"
            maxLength={enquiryLimits.businessName}
            className={styles.control}
            aria-invalid={Boolean(errors.businessName) || undefined}
            aria-describedby={errors.businessName ? `${formId}-businessName-error` : undefined}
            onChange={() => clearField("businessName")}
          />
          {errors.businessName ? <p id={`${formId}-businessName-error`} className={styles.error}>{errors.businessName}</p> : null}
        </div>
        <div className={styles.field}>
          <label htmlFor={`${formId}-subject`}>Subject</label>
          <select
            id={`${formId}-subject`}
            name="subject"
            required
            className={styles.control}
            aria-invalid={Boolean(errors.subject) || undefined}
            aria-describedby={errors.subject ? `${formId}-subject-error` : undefined}
            onChange={() => clearField("subject")}
            defaultValue=""
          >
            <option value="">Select a subject</option>
            {CONTACT_SUBJECTS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          {errors.subject ? <p id={`${formId}-subject-error`} className={styles.error}>{errors.subject}</p> : null}
        </div>
        <div className={styles.field}>
          <label htmlFor={`${formId}-details`}>Message</label>
          <textarea
            id={`${formId}-details`}
            name="details"
            required
            rows={7}
            maxLength={enquiryLimits.details}
            className={styles.control}
            placeholder="Tell us what you'd like to ask."
            aria-invalid={Boolean(errors.details) || undefined}
            aria-describedby={detailsDescribedBy}
            onChange={() => clearField("details")}
          />
          <p id={`${formId}-details-hint`} className={styles.hint}>{MESSAGE_HINT}</p>
          {errors.details ? <p id={`${formId}-details-error`} className={styles.error}>{errors.details}</p> : null}
        </div>
      </div>

      <HoneypotField />

      {turnstile?.siteKey ? (
        <TurnstileField
          ref={turnstileRef}
          siteKey={turnstile.siteKey}
          action={TURNSTILE_ACTIONS.marketingContact}
          className={styles.turnstile}
        />
      ) : null}

      <p className={styles.privacyNote}>
        We use your details only to review this enquiry. Sending a message does not create a paid order. See the{" "}
        <Link href="/privacy">Privacy Policy</Link>.
      </p>

      <button type="submit" className={styles.submit} disabled={status === "loading"}>
        {status === "loading" ? "Sending…" : "Send message"}
      </button>

      <p className={styles.visuallyHidden} aria-live="polite">{showSummary ? "" : statusText}</p>
    </form>
  )
}

"use client"

import { useId, useState } from "react"
import {
  ASSISTANCE_DAY_LABELS,
  ASSISTANCE_DAYS,
  SETUP_ASSISTANCE_CONFIRMATION,
  assistanceExpectedVersion,
  assistanceOpen,
  type AssistanceContactMethod,
  type AssistanceDay,
  type SetupAssistanceContact,
  type SetupAssistanceView,
} from "@/lib/portal/onboarding/setup-assistance-model"
import { SETUP_CONTACT_SUPPORT_HREF } from "@/lib/portal/onboarding/setup-centre"
import type { QuestionnaireStep } from "@/lib/portal/onboarding/questionnaire-types"

type PanelProps = {
  reference: string
  contact: SetupAssistanceContact
  initialAssistance: SetupAssistanceView | null
  questionnaireStep?: QuestionnaireStep | null
  /** Persist pending questionnaire answers before opening/submitting. */
  beforeOpen?: () => Promise<boolean>
  beforeSubmit?: () => Promise<boolean>
  openLabel?: string
  compact?: boolean
  /** Optional suffix so multiple panel instances on one page keep unique DOM ids. */
  instanceId?: string
  onAssistanceChange?: (assistance: SetupAssistanceView) => void
  showContactFallback?: boolean
  /** Draft setup keeps inviting copy. Submitted read-only uses honest submitted wording. */
  copy?: "draft" | "submitted"
}

const METHOD_OPTIONS: { value: AssistanceContactMethod; label: string }[] = [
  { value: "telephone", label: "Telephone" },
  { value: "video", label: "Video call" },
  { value: "either", label: "Either is fine" },
]

function newRequestKey() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID()
  return "00000000-0000-4000-8000-000000000000"
}

export function SetupAssistancePanel({
  reference,
  contact,
  initialAssistance,
  questionnaireStep = null,
  beforeOpen,
  beforeSubmit,
  openLabel,
  compact = false,
  instanceId,
  onAssistanceChange,
  showContactFallback = true,
  copy = "draft",
}: PanelProps) {
  const formId = useId()
  const panelId = instanceId
    ? `setup-assistance-${reference}-${instanceId}`
    : `setup-assistance-${reference}`
  const [open, setOpen] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [assistance, setAssistance] = useState<SetupAssistanceView | null>(initialAssistance)
  const alreadyOpen = assistanceOpen(assistance)

  const [contactMethod, setContactMethod] = useState<AssistanceContactMethod>(
    assistance?.contactMethod ?? "either",
  )
  const [preferredDays, setPreferredDays] = useState<AssistanceDay[]>(
    assistance?.preferredDays ?? [],
  )
  const [preferredTimeWindow, setPreferredTimeWindow] = useState(
    assistance?.preferredTimeWindow ?? "",
  )
  const [timezone, setTimezone] = useState(
    assistance?.timezone
      || contact.timezoneHint
      || (typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "Europe/London"),
  )
  const [notes, setNotes] = useState(assistance?.notes ?? "")

  const label = openLabel
    ?? (alreadyOpen ? "Update help request" : "Help me set up")

  const toggleDay = (day: AssistanceDay) => {
    setPreferredDays(current => (
      current.includes(day) ? current.filter(entry => entry !== day) : [...current, day]
    ))
  }

  const openPanel = async () => {
    setError(null)
    setConfirmed(false)
    if (beforeOpen) {
      const ok = await beforeOpen()
      if (!ok) {
        setError("We couldn't save your answers before opening help. Please try again so nothing is lost.")
        return
      }
    }
    setOpen(true)
    // Scroll into view after paint so Setup Centre anchors land on the panel.
    requestAnimationFrame(() => {
      const node = document.getElementById(panelId)
      if (node && typeof node.scrollIntoView === "function") {
        node.scrollIntoView({ behavior: "smooth", block: "nearest" })
      }
    })
  }

  const submit = async () => {
    setError(null)
    setConfirmed(false)
    if (!timezone.trim()) {
      setError("Please choose a timezone.")
      return
    }
    if (beforeSubmit) {
      const ok = await beforeSubmit()
      if (!ok) {
        setError("We couldn't save your answers before sending help. Please try again so nothing is lost.")
        return
      }
    }
    setBusy(true)
    try {
      const operation = alreadyOpen ? "update" : "request"
      const response = await fetch("/api/portal/onboarding/setup/assistance", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": newRequestKey(),
        },
        body: JSON.stringify({
          selector: reference,
          operation,
          expectedVersion: assistanceExpectedVersion(assistance),
          payload: {
            contactMethod,
            preferredDays,
            preferredTimeWindow: preferredTimeWindow.trim() || null,
            timezone: timezone.trim(),
            notes: notes.trim() || null,
            questionnaireStep,
            contactName: contact.contactName,
            contactEmail: contact.contactEmail,
            contactPhone: contact.contactPhone,
          },
        }),
      })
      const body = await response.json().catch(() => ({})) as Record<string, unknown>
      if (!response.ok) {
        setError(typeof body.message === "string" ? body.message : "We couldn't send your help request.")
        return
      }
      const next = body.assistance && typeof body.assistance === "object"
        ? body.assistance as SetupAssistanceView
        : null
      if (next) {
        setAssistance(next)
        onAssistanceChange?.(next)
      }
      if (body.alreadyOpen === true && operation === "request") {
        setError(typeof body.message === "string"
          ? body.message
          : "You already have an open help request. You can update your preferences below.")
        setOpen(true)
        return
      }
      setConfirmed(true)
      setOpen(true)
    } catch {
      setError("We couldn't send your help request. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`setup-assistance${compact ? " is-compact" : ""}`} id={panelId}>
      {!open ? (
        <div className="setup-centre-questionnaire-help">
          <p className="setup-centre-questionnaire-help-title">
            {copy === "submitted" ? "Need help with these answers?" : "Prefer a helping hand?"}
          </p>
          <p className="muted">
            {copy === "submitted"
              ? "Ask Telloya about the answers you submitted. This does not restart setup."
              : "Our team can guide you through the questions."}
          </p>
          {alreadyOpen ? (
            <p className="setup-assistance-status" role="status">
              {copy === "submitted"
                ? "Help requested — you can update your contact preferences or ask about the answers you submitted."
                : "Help requested — you can update your preferences or continue answering setup questions."}
            </p>
          ) : null}
          <button type="button" className="portal-button secondary" disabled={busy} onClick={() => void openPanel()}>
            {label}
          </button>
          <p className="setup-centre-actions-note muted">
            {copy === "submitted"
              ? "This does not change your submitted answers or book an appointment."
              : "We save your progress first, then take your preferred contact times. This does not book an appointment."}
          </p>
        </div>
      ) : (
        <section className="setup-assistance-panel" aria-labelledby={`${formId}-heading`}>
          <div className="setup-assistance-panel-head">
            <h3 id={`${formId}-heading`}>
              {alreadyOpen ? "Your setup help request" : "Request setup help"}
            </h3>
            <p className="muted">
              {alreadyOpen
                ? (copy === "submitted"
                  ? "Update your contact preferences if anything has changed. You can ask about the answers you submitted."
                  : "Update your preferences if anything has changed. You can keep answering setup questions whenever you like.")
                : "Tell us how and when to reach you. We will contact you to arrange a suitable time."}
            </p>
          </div>

          {confirmed ? (
            <p className="setup-assistance-confirmation" role="status">
              {SETUP_ASSISTANCE_CONFIRMATION}
            </p>
          ) : null}

          <div className="setup-assistance-contact" aria-label="Verified contact details">
            <p className="setup-assistance-contact-title">We&apos;ll use your verified contact details</p>
            <dl className="setup-assistance-contact-facts">
              <div>
                <dt>Name</dt>
                <dd>{contact.contactName || "On file with your account"}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{contact.contactEmail || "On file with your account"}</dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd>{contact.contactPhone || "On file with your account"}</dd>
              </div>
            </dl>
          </div>

          <fieldset className="setup-assistance-fieldset" disabled={busy}>
            <legend>Preferred contact method</legend>
            <div className="setup-assistance-options">
              {METHOD_OPTIONS.map(option => (
                <label key={option.value} className="setup-assistance-option">
                  <input
                    type="radio"
                    name={`${formId}-method`}
                    value={option.value}
                    checked={contactMethod === option.value}
                    onChange={() => setContactMethod(option.value)}
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="setup-assistance-fieldset" disabled={busy}>
            <legend>Preferred days</legend>
            <div className="setup-assistance-days">
              {ASSISTANCE_DAYS.map(day => (
                <label key={day} className="setup-assistance-option">
                  <input
                    type="checkbox"
                    checked={preferredDays.includes(day)}
                    onChange={() => toggleDay(day)}
                  />
                  {ASSISTANCE_DAY_LABELS[day]}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="setup-q-field">
            <label htmlFor={`${formId}-window`}>Preferred time window</label>
            <p className="setup-q-hint" id={`${formId}-window-hint`}>
              Optional. For example: weekday mornings, or after 4pm.
            </p>
            <input
              id={`${formId}-window`}
              type="text"
              maxLength={200}
              value={preferredTimeWindow}
              onChange={event => setPreferredTimeWindow(event.target.value)}
              aria-describedby={`${formId}-window-hint`}
              disabled={busy}
            />
          </div>

          <div className="setup-q-field">
            <label htmlFor={`${formId}-timezone`}>Timezone</label>
            <input
              id={`${formId}-timezone`}
              type="text"
              maxLength={64}
              required
              value={timezone}
              onChange={event => setTimezone(event.target.value)}
              disabled={busy}
            />
          </div>

          <div className="setup-q-field">
            <label htmlFor={`${formId}-notes`}>Anything else we should know?</label>
            <p className="setup-q-hint">Optional.</p>
            <textarea
              id={`${formId}-notes`}
              rows={3}
              maxLength={2000}
              value={notes}
              onChange={event => setNotes(event.target.value)}
              disabled={busy}
            />
          </div>

          {error ? <p className="setup-assistance-error" role="alert">{error}</p> : null}

          <div className="setup-centre-actions">
            <button type="button" className="portal-button" disabled={busy} onClick={() => void submit()}>
              {alreadyOpen ? "Update preferences" : "Send help request"}
            </button>
            {!alreadyOpen ? (
              <button
                type="button"
                className="portal-button quiet"
                disabled={busy}
                onClick={() => {
                  setOpen(false)
                  setError(null)
                  setConfirmed(false)
                }}
              >
                Cancel
              </button>
            ) : null}
          </div>

          <p className="setup-centre-actions-note muted">
            Sending a help request does not book an appointment or finalise your receptionist.
          </p>
          {showContactFallback ? (
            <p className="setup-centre-actions-note muted">
              Prefer email instead?{" "}
              <a href={SETUP_CONTACT_SUPPORT_HREF} rel="noopener noreferrer" target="_blank">
                Contact ProfileRelaunch
              </a>
              .
            </p>
          ) : null}
        </section>
      )}
    </div>
  )
}

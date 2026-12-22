"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { ukDate } from "@/lib/admin/activity"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"
import {
  consultationStatusLabel,
  questionnaireStatusLabel,
} from "@/lib/commercial/setup-queue-shared"
import {
  ASSISTANCE_DAY_LABELS,
  type AdminSetupAssistanceView,
} from "@/lib/commercial/setup-assistance-parsers"
import type { AdminSetupConsultationView, ConsultationOperation } from "@/lib/commercial/setup-consultation-parsers"
import type { AdminSetupQuestionnaireView } from "@/lib/commercial/setup-questionnaire-parsers"
import {
  expectedPreferenceReviewVersion,
  type AdminPreferenceReviewView,
} from "@/lib/commercial/setup-preference-review-parsers"
import { callHandlingLabel, isCallHandlingPreference } from "@/lib/commercial/questionnaire/call-options"
import { DAY_LABELS, OUT_OF_HOURS_OPTIONS, PERSONALITY_OPTIONS, VOICE_OPTIONS } from "@/lib/commercial/questionnaire-ux"
import { buildQuestionnaireReview, emptyQuestionnaireAnswers } from "@/lib/commercial/setup-questionnaire-types"
import {
  ADMIN_CONSULTATION_TIMEZONES,
  isIanaTimeZone,
  utcIsoToZonedLocal,
  zonedLocalToUtcIso,
} from "@/lib/commercial/setup-timezone"
import { Notice } from "../../ui"
import { SetupQuestionnaireForm } from "./setup-questionnaire-form"

function labelledPreference(value: string) {
  if (isCallHandlingPreference(value)) return callHandlingLabel(value) ?? value
  return VOICE_OPTIONS.find(option => option.value === value)?.label
    ?? PERSONALITY_OPTIONS.find(option => option.value === value)?.label
    ?? OUT_OF_HOURS_OPTIONS.find(option => option.value === value)?.label
    ?? value.replace(/\b(mon|tue|wed|thu|fri|sat|sun)\b/g, day => DAY_LABELS[day as keyof typeof DAY_LABELS] ?? day)
}

export function SetupEnrichmentSummary({ item }: { item: SetupQueueItem }) {
  return (
    <div className="muted">
      <div>{questionnaireStatusLabel(item.questionnaireStatus)}</div>
      {item.questionnaireStep ? <div>Step: {item.questionnaireStep}</div> : null}
      {item.questionnaireRecordVersion != null ? <div>Version {item.questionnaireRecordVersion}</div> : null}
      {item.questionnaireUpdatedAt ? <div>Updated {ukDate(item.questionnaireUpdatedAt)}</div> : null}
    </div>
  )
}

export function SetupQuestionnairePanel({
  item,
  persistMode = "remote",
  fixture,
  explainUnavailable = false,
}: {
  item: SetupQueueItem
  persistMode?: "remote" | "local"
  fixture?: AdminSetupQuestionnaireView
  explainUnavailable?: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = useState(Boolean(fixture))
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<"success" | "warning" | "danger">("warning")
  const [view, setView] = useState<AdminSetupQuestionnaireView | null>(fixture ?? null)

  async function load() {
    if (!item.subscriptionId) return
    if (persistMode === "local") {
      if (fixture) setView(fixture)
      setOpen(true)
      return
    }
    setLoading(true)
    setMessage(null)
    try {
      const response = await fetch(`/api/commercial/setup-questionnaire?subscriptionId=${encodeURIComponent(item.subscriptionId)}`)
      const body = await response.json().catch(() => null) as AdminSetupQuestionnaireView & { message?: string } | null
      if (!response.ok || !body || !("draft" in body)) {
        setMessage(body && "message" in body && body.message ? body.message : "The questionnaire could not be read.")
        setTone("warning")
        return
      }
      setView(body)
      setOpen(true)
    } catch {
      setMessage("The questionnaire could not be read.")
      setTone("danger")
    } finally {
      setLoading(false)
    }
  }

  if (!item.subscriptionId) {
    if (!explainUnavailable) return null
    return <Notice tone="warning">The questionnaire stays closed because the subscription record is missing. Reload the customer before trying again.</Notice>
  }

  return (
    <div>
      <button type="button" disabled={loading} onClick={() => void load()}>
        {loading ? "Opening questionnaire…" : "Review questionnaire"}
      </button>
      {open && view ? (
        <SetupQuestionnaireForm
          subscriptionId={item.subscriptionId}
          reference={item.reference}
          selectedLocations={view.selectedLocations}
          draft={view.draft}
          events={view.events}
          persistMode={persistMode}
          onClose={() => setOpen(false)}
          onSaved={() => {
            void load()
            router.refresh()
          }}
        />
      ) : null}
      {message ? <Notice tone={tone} live="status">{message}</Notice> : null}
    </div>
  )
}

function defaultConsultationMode(
  status: AdminSetupConsultationView["status"] | SetupQueueItem["consultationStatus"],
): ConsultationOperation {
  if (status === "arranged") return "complete"
  if (status === "reschedule_required") return "reschedule"
  return "arrange"
}

function statusAfterConsultation(operation: ConsultationOperation): AdminSetupConsultationView["status"] {
  if (operation === "arrange" || operation === "reschedule") return "arranged"
  if (operation === "complete") return "completed"
  if (operation === "cancel") return "cancelled"
  return "reschedule_required"
}

export function SetupConsultationPanel({
  item,
  persistMode = "remote",
  fixture,
  explainUnavailable = false,
}: {
  item: SetupQueueItem
  persistMode?: "remote" | "local"
  fixture?: AdminSetupConsultationView
  explainUnavailable?: boolean
}) {
  const router = useRouter()
  const key = useRef("")
  const [open, setOpen] = useState(Boolean(fixture))
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [remoteVersion, setRemoteVersion] = useState<number | null>(null)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<"success" | "warning" | "danger">("warning")
  const [view, setView] = useState<AdminSetupConsultationView | null>(fixture ?? null)
  const [expectedVersion, setExpectedVersion] = useState(fixture?.recordVersion ?? 0)
  const [arrangedTimezone, setArrangedTimezone] = useState(fixture?.arrangedTimezone ?? "Europe/London")
  const [arrangedAt, setArrangedAt] = useState(
    fixture?.arrangedAt && fixture.arrangedTimezone
      ? utcIsoToZonedLocal(fixture.arrangedAt, fixture.arrangedTimezone) ?? ""
      : "",
  )
  const [contactMethod, setContactMethod] = useState<"telephone" | "video" | "either">(fixture?.contactMethod ?? "telephone")
  const [meetingDetails, setMeetingDetails] = useState(fixture?.meetingDetails ?? "")
  const [customerNotes, setCustomerNotes] = useState(fixture?.customerNotes ?? "")
  const currentQuestionnaireVersion =
    item.questionnaireRecordVersion && item.questionnaireRecordVersion > 0
      ? item.questionnaireRecordVersion
      : null
  const [outstandingInformation, setOutstandingInformation] = useState(fixture?.outstandingInformation ?? "")
  const [agreedNextActions, setAgreedNextActions] = useState(fixture?.agreedNextActions ?? "")
  const [internalNotes, setInternalNotes] = useState(fixture?.internalNotes ?? "")
  const [cancelReason, setCancelReason] = useState(fixture?.cancelReason ?? "")
  const [mode, setMode] = useState<ConsultationOperation>(() => defaultConsultationMode(fixture?.status ?? item.consultationStatus))

  useEffect(() => {
    function warn(event: BeforeUnloadEvent) {
      if (!dirty && !pending) return
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty, pending])

  function applyView(loaded: AdminSetupConsultationView) {
    setView(loaded)
    setExpectedVersion(loaded.recordVersion)
    setArrangedTimezone(loaded.arrangedTimezone ?? "Europe/London")
    setArrangedAt(
      loaded.arrangedAt && loaded.arrangedTimezone
        ? utcIsoToZonedLocal(loaded.arrangedAt, loaded.arrangedTimezone) ?? ""
        : "",
    )
    setContactMethod(loaded.contactMethod ?? "telephone")
    setMeetingDetails(loaded.meetingDetails ?? "")
    setCustomerNotes(loaded.customerNotes ?? "")
    setInternalNotes(loaded.internalNotes ?? "")
    setOutstandingInformation(loaded.outstandingInformation ?? "")
    setAgreedNextActions(loaded.agreedNextActions ?? "")
    setCancelReason(loaded.cancelReason ?? "")
    setMode(defaultConsultationMode(loaded.status))
    setDirty(false)
    setConflict(false)
    setRemoteVersion(null)
    setRefreshFailed(false)
    key.current = crypto.randomUUID()
  }

  async function load(options?: { keepMessage?: boolean; afterSave?: boolean }) {
    if (!item.subscriptionId) return
    if (persistMode === "local") {
      if (fixture) applyView(fixture)
      setOpen(true)
      return
    }
    setLoading(true)
    if (!options?.keepMessage) setMessage(null)
    try {
      const response = await fetch(`/api/commercial/setup-consultation?subscriptionId=${encodeURIComponent(item.subscriptionId)}`)
      const body = await response.json().catch(() => null) as AdminSetupConsultationView & { message?: string } | null
      if (!response.ok || !body || !("recordVersion" in body)) {
        if (options?.afterSave) {
          setRefreshFailed(true)
          key.current = crypto.randomUUID()
          setTone("warning")
          setMessage("Consultation saved, but the latest record could not be read. Retry the read before making another change. Do not save again from this screen.")
          return
        }
        if (!options?.keepMessage) {
          setMessage(body && "message" in body && body.message ? body.message : "The consultation could not be read.")
          setTone("warning")
        }
        return
      }
      applyView(body)
      setOpen(true)
    } catch {
      if (options?.afterSave) {
        setRefreshFailed(true)
        key.current = crypto.randomUUID()
        setTone("danger")
        setMessage("Consultation saved, but the latest record could not be read. Retry the read before making another change. Do not save again from this screen.")
        return
      }
      if (!options?.keepMessage) {
        setMessage("The consultation could not be read.")
        setTone("danger")
      }
    } finally {
      setLoading(false)
    }
  }

  async function send(options?: { expectedVersionOverride?: number; ignoreConflict?: boolean }) {
    if (!item.subscriptionId || pending) return
    if (conflict && !options?.ignoreConflict) return
    const version = options?.expectedVersionOverride ?? expectedVersion
    let payload: Record<string, unknown> = {}
    if (mode === "arrange" || mode === "reschedule") {
      if (!isIanaTimeZone(arrangedTimezone)) {
        setMessage("Choose a valid timezone. The appointment is stored in that zone, not the browser zone.")
        setTone("warning")
        return
      }
      const arrangedIso = zonedLocalToUtcIso(arrangedAt, arrangedTimezone)
      if (!arrangedIso) {
        setMessage("Enter a valid appointment date and time for the selected timezone.")
        setTone("warning")
        return
      }
      payload = {
        arrangedAt: arrangedIso,
        arrangedTimezone,
        contactMethod,
        meetingDetails: meetingDetails.trim() || null,
        customerNotes: customerNotes.trim() || null,
      }
    } else if (mode === "complete") {
      if (currentQuestionnaireVersion == null) {
        setMessage("Save or reload the questionnaire before completing the consultation.")
        setTone("warning")
        return
      }
      payload = {
        reviewedQuestionnaireVersion: currentQuestionnaireVersion,
        outstandingInformation: outstandingInformation.trim() || null,
        agreedNextActions: agreedNextActions.trim() || null,
        internalNotes: internalNotes.trim() || null,
      }
    } else if (mode === "cancel") {
      payload = { cancelReason: cancelReason.trim() }
    }
    if (!key.current) key.current = crypto.randomUUID()
    setPending(true)
    setMessage(null)
    if (persistMode === "local") {
      const arrangedIso = (mode === "arrange" || mode === "reschedule") && isIanaTimeZone(arrangedTimezone)
        ? zonedLocalToUtcIso(arrangedAt, arrangedTimezone)
        : view?.arrangedAt ?? null
      applyView({
        subscriptionId: item.subscriptionId,
        customerId: view?.customerId ?? item.customerId ?? "00000000-0000-4000-8000-000000000000",
        businessId: view?.businessId ?? item.businessId,
        onboardingRequestId: view?.onboardingRequestId ?? item.onboardingRequestId ?? "00000000-0000-4000-8000-000000000000",
        status: statusAfterConsultation(mode),
        recordVersion: expectedVersion + 1,
        arrangedAt: arrangedIso,
        arrangedTimezone: arrangedTimezone,
        contactMethod,
        meetingDetails: meetingDetails.trim() || null,
        customerNotes: customerNotes.trim() || null,
        internalNotes: internalNotes.trim() || null,
        outstandingInformation: outstandingInformation.trim() || null,
        agreedNextActions: agreedNextActions.trim() || null,
        reviewedQuestionnaireVersion: mode === "complete" ? currentQuestionnaireVersion : view?.reviewedQuestionnaireVersion ?? null,
        completedAt: mode === "complete" ? new Date().toISOString() : view?.completedAt ?? null,
        cancelledAt: mode === "cancel" ? new Date().toISOString() : view?.cancelledAt ?? null,
        cancelReason: mode === "cancel" ? cancelReason.trim() : view?.cancelReason ?? null,
        updatedAt: new Date().toISOString(),
        events: view?.events ?? [],
      })
      key.current = crypto.randomUUID()
      setPending(false)
      setTone("success")
      setMessage("Consultation updated in this visual fixture only.")
      return
    }
    try {
      const response = await fetch("/api/commercial/setup-consultation", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key.current },
        body: JSON.stringify({
          subscriptionId: item.subscriptionId,
          expectedVersion: version,
          operation: mode,
          payload,
        }),
      })
      const body = await response.json().catch(() => null) as {
        message?: string
        recordVersion?: number
      } | null
      if (response.ok && typeof body?.recordVersion === "number") {
        setExpectedVersion(body.recordVersion)
        setDirty(false)
        setTone("success")
        setMessage(body.message ?? "Consultation updated.")
        await load({ keepMessage: true, afterSave: true })
        router.refresh()
      } else if (response.status === 409) {
        setConflict(true)
        setRemoteVersion(typeof body?.recordVersion === "number" ? body.recordVersion : null)
        setTone("warning")
        setMessage(body?.message ?? "This consultation has changed. Your unsaved details are kept.")
      } else if (response.status === 401 || (response.status === 403 && body?.message?.includes("sign in"))) {
        setTone("warning")
        setMessage(body?.message ?? "Please sign in again. The same request will be retried.")
      } else {
        if (response.status !== 400 && response.status < 500) key.current = crypto.randomUUID()
        setTone("warning")
        setMessage(body?.message ?? "We couldn’t update the consultation.")
      }
    } catch {
      setMessage("We couldn’t update the consultation. The same request will be retried.")
      setTone("danger")
    } finally {
      setPending(false)
    }
  }

  if (!item.subscriptionId) {
    if (!explainUnavailable) return null
    return <Notice tone="warning">The consultation stays closed because the subscription record is missing. Reload the customer before trying again.</Notice>
  }

  return (
    <div>
      <button type="button" disabled={loading} onClick={() => void load()}>
        {loading ? "Opening consultation…" : "Manage consultation"}
      </button>
      {open ? (
        <section className="record-form setup-assist" aria-label={`Consultation for ${item.reference}`}>
          <h3>Setup consultation</h3>
          <p>
            Arrange or complete the setup consultation from the loaded record. Appointment times use the
            selected timezone. Internal notes are never shown to the customer. This does not confirm
            preferences or activate the service. Requested assistance is not a confirmed appointment.
          </p>
          <dl>
            <dt>Status</dt><dd>{consultationStatusLabel(view?.status === "none" ? null : view?.status ?? item.consultationStatus)}</dd>
            <dt>Record version</dt><dd>{expectedVersion}</dd>
            <dt>Arranged</dt>
            <dd>
              {view?.arrangedAt && view.arrangedTimezone
                ? `${utcIsoToZonedLocal(view.arrangedAt, view.arrangedTimezone) ?? view.arrangedAt} ${view.arrangedTimezone}`
                : "—"}
            </dd>
            <dt>Customer notes</dt><dd>{view?.customerNotes || "—"}</dd>
            <dt>Internal notes</dt><dd>{view?.internalNotes || "—"}</dd>
            <dt>Reviewed questionnaire version</dt><dd>{view?.reviewedQuestionnaireVersion ?? "—"}</dd>
          </dl>
          {conflict ? (
            <Notice tone="warning">
              A newer consultation record exists. Your unsaved details are kept. Reload the latest record or
              explicitly save yours over version {remoteVersion ?? "unknown"}.
            </Notice>
          ) : null}
          <label>
            Action
            <select value={mode} disabled={pending} onChange={event => { setMode(event.target.value as ConsultationOperation); setDirty(true) }}>
              <option value="arrange">Arrange{view?.status === "cancelled" ? " (including after cancellation)" : ""}</option>
              <option value="reschedule">Reschedule</option>
              <option value="complete">Complete</option>
              <option value="cancel">Cancel</option>
              <option value="mark_reschedule_required">Mark reschedule required</option>
            </select>
          </label>
          {mode === "arrange" || mode === "reschedule" ? (
            <>
              <label>
                Date and time
                <input type="datetime-local" value={arrangedAt} onChange={event => { setArrangedAt(event.target.value); setDirty(true) }} />
              </label>
              <label>
                Timezone
                <select value={arrangedTimezone} onChange={event => { setArrangedTimezone(event.target.value); setDirty(true) }}>
                  {ADMIN_CONSULTATION_TIMEZONES.map(zone => (
                    <option key={zone} value={zone}>{zone}</option>
                  ))}
                </select>
              </label>
              <label>
                Method
                <select value={contactMethod} onChange={event => { setContactMethod(event.target.value as typeof contactMethod); setDirty(true) }}>
                  <option value="telephone">Telephone</option>
                  <option value="video">Video</option>
                  <option value="either">Either</option>
                </select>
              </label>
              <label>Meeting details<textarea rows={3} value={meetingDetails} onChange={event => { setMeetingDetails(event.target.value); setDirty(true) }} /></label>
              <label>Customer-facing notes<textarea rows={3} value={customerNotes} onChange={event => { setCustomerNotes(event.target.value); setDirty(true) }} /></label>
            </>
          ) : null}
          {mode === "complete" ? (
            <>
              <p className="muted">
                Completion records the current saved questionnaire version {currentQuestionnaireVersion ?? "—"}.
                An arbitrary version is not accepted, and later questionnaire edits do not change the reviewed version.
              </p>
              <dl>
                <dt>Reviewed questionnaire version</dt>
                <dd>{currentQuestionnaireVersion ?? "Save the questionnaire first"}</dd>
              </dl>
              <label>Outstanding information<textarea rows={3} value={outstandingInformation} onChange={event => { setOutstandingInformation(event.target.value); setDirty(true) }} /></label>
              <label>Agreed next actions<textarea rows={3} value={agreedNextActions} onChange={event => { setAgreedNextActions(event.target.value); setDirty(true) }} /></label>
              <label>
                Internal notes (never customer-facing)
                <textarea rows={3} value={internalNotes} onChange={event => { setInternalNotes(event.target.value); setDirty(true) }} />
              </label>
            </>
          ) : null}
          {mode === "cancel" ? (
            <label>Cancel reason<input value={cancelReason} onChange={event => { setCancelReason(event.target.value); setDirty(true) }} /></label>
          ) : null}
          <p>
            <button type="button" disabled={pending || loading || conflict || refreshFailed} onClick={() => void send()}>{pending ? "Saving consultation…" : "Save consultation action"}</button>
            {" "}
            {refreshFailed ? (
              <button type="button" disabled={pending || loading} onClick={() => void load()}>Retry reading consultation</button>
            ) : null}
            {" "}
            {conflict ? (
              <>
                <button type="button" disabled={pending} onClick={() => void load()}>Reload latest consultation</button>
                {" "}
                <button
                  type="button"
                  disabled={pending || remoteVersion == null}
                  onClick={() => {
                    if (remoteVersion == null) return
                    setConflict(false)
                    key.current = crypto.randomUUID()
                    void send({ expectedVersionOverride: remoteVersion, ignoreConflict: true })
                  }}
                >
                  Save my details over the latest version
                </button>
              </>
            ) : null}
            {" "}
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (dirty && typeof window !== "undefined" && !window.confirm("Discard unsaved consultation changes?")) return
                setOpen(false)
              }}
            >
              Close
            </button>
          </p>
          {view && view.events.length > 0 ? (
            <details>
              <summary>Appointment history</summary>
              <ul>
                {view.events.map((event, index) => (
                  <li key={`${event.createdAt}-${index}`}>
                    {event.operation} · {event.beforeStatus ?? "none"} → {event.afterStatus ?? "none"} · v{event.fromVersion ?? 0} to v{event.toVersion ?? 0} · {ukDate(event.createdAt)}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      ) : null}
      {message ? <Notice tone={tone} live="status">{message}</Notice> : null}
    </div>
  )
}

export function SetupAssistancePanel({
  item,
  persistMode = "remote",
  fixture,
  explainUnavailable = false,
}: {
  item: SetupQueueItem
  persistMode?: "remote" | "local"
  fixture?: AdminSetupAssistanceView
  explainUnavailable?: boolean
}) {
  const router = useRouter()
  const key = useRef("")
  const [open, setOpen] = useState(Boolean(fixture))
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [remoteVersion, setRemoteVersion] = useState<number | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<"success" | "warning" | "danger">("warning")
  const [view, setView] = useState<AdminSetupAssistanceView | null>(fixture ?? null)
  const [expectedVersion, setExpectedVersion] = useState(
    fixture?.recordVersion ?? item.assistanceRecordVersion ?? 0,
  )

  async function load() {
    if (!item.subscriptionId) return
    if (persistMode === "local") {
      if (fixture) setView(fixture)
      setOpen(true)
      return
    }
    setLoading(true)
    setMessage(null)
    try {
      const response = await fetch(`/api/commercial/setup-assistance?subscriptionId=${encodeURIComponent(item.subscriptionId)}`)
      const body = await response.json().catch(() => null) as AdminSetupAssistanceView & { message?: string } | null
      if (!response.ok || !body || !("recordVersion" in body)) {
        setMessage(body && "message" in body && body.message ? body.message : "The assistance request could not be read.")
        setTone("warning")
        return
      }
      setView(body)
      setExpectedVersion(body.recordVersion)
      setConflict(false)
      setRemoteVersion(null)
      key.current = crypto.randomUUID()
      setOpen(true)
    } catch {
      setMessage("The assistance request could not be read.")
      setTone("danger")
    } finally {
      setLoading(false)
    }
  }

  async function send(operation: "resolve" | "cancel") {
    if (!item.subscriptionId || pending || conflict) return
    if (!key.current) key.current = crypto.randomUUID()
    setPending(true)
    setMessage(null)
    if (persistMode === "local") {
      setPending(false)
      setTone("success")
      setMessage("Assistance updated in this visual fixture only.")
      return
    }
    try {
      const response = await fetch("/api/commercial/setup-assistance", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key.current },
        body: JSON.stringify({
          subscriptionId: item.subscriptionId,
          expectedVersion,
          operation,
          payload: {},
        }),
      })
      const body = await response.json().catch(() => null) as {
        message?: string
        recordVersion?: number
      } | null
      if (response.ok) {
        key.current = crypto.randomUUID()
        setTone("success")
        setMessage(body?.message ?? "Assistance request updated.")
        router.refresh()
      } else if (response.status === 409) {
        setConflict(true)
        setRemoteVersion(typeof body?.recordVersion === "number" ? body.recordVersion : null)
        setTone("warning")
        setMessage(body?.message ?? "This assistance request has changed. Reload before continuing.")
      } else if (response.status === 401 || (response.status === 403 && body?.message?.includes("sign in"))) {
        setTone("warning")
        setMessage(body?.message ?? "Please sign in again. The same request will be retried.")
      } else {
        if (response.status !== 400 && response.status < 500) key.current = crypto.randomUUID()
        setTone("warning")
        setMessage(body?.message ?? "We couldn’t update the assistance request.")
      }
    } catch {
      setMessage("We couldn’t update the assistance request. The same request will be retried.")
      setTone("danger")
    } finally {
      setPending(false)
    }
  }

  if (!item.subscriptionId) {
    if (!explainUnavailable) return null
    return <Notice tone="warning">The assistance request stays closed because the subscription record is missing. Reload the customer before trying again.</Notice>
  }

  return (
    <div>
      <button type="button" disabled={loading} onClick={() => void load()}>
        {loading ? "Opening assistance…" : "View assistance details"}
      </button>
      {open && view ? (
        <section className="record-form setup-assist" aria-label={`Assistance for ${item.reference}`}>
          <h3>Setup assistance request</h3>
          <p>Resolving or cancelling does not confirm preferences or activate the service.</p>
          <dl>
            <dt>Status</dt><dd>{view.status}</dd>
            <dt>Record version</dt><dd>{view.recordVersion}</dd>
            <dt>Preferred contact method</dt><dd>{view.contactMethod ?? "—"}</dd>
            <dt>Preferred days</dt>
            <dd>{view.preferredDays.map(day => ASSISTANCE_DAY_LABELS[day]).join(", ") || "—"}</dd>
            <dt>Preferred time window</dt><dd>{view.preferredTimeWindow ?? "—"}</dd>
            <dt>Timezone</dt><dd>{view.timezone ?? "—"}</dd>
            <dt>Verified contact name</dt><dd>{view.contactName ?? "—"}</dd>
            <dt>Verified contact email</dt><dd>{view.contactEmail ?? "—"}</dd>
            <dt>Verified contact phone</dt><dd>{view.contactPhone ?? "—"}</dd>
            <dt>Notes</dt><dd>{view.notes ?? "—"}</dd>
            <dt>Questionnaire step</dt><dd>{view.questionnaireStep ?? "—"}</dd>
            <dt>Requested</dt><dd>{view.createdAt ? ukDate(view.createdAt) : "—"}</dd>
            <dt>Updated</dt><dd>{view.updatedAt ? ukDate(view.updatedAt) : "—"}</dd>
          </dl>
          {conflict ? (
            <Notice tone="warning">
              A newer assistance record exists. Reload the latest details before resolving or cancelling.
              Remote version: {remoteVersion ?? "unknown"}.
            </Notice>
          ) : null}
          {view.status === "open" ? (
            <p>
              <button type="button" disabled={pending || conflict} onClick={() => void send("resolve")}>Resolve assistance</button>
              {" "}
              <button type="button" disabled={pending || conflict} onClick={() => void send("cancel")}>Cancel assistance</button>
              {" "}
              {conflict ? (
                <button type="button" disabled={pending} onClick={() => void load()}>Reload latest assistance</button>
              ) : null}
            </p>
          ) : (
            <p className="muted">No open assistance action is available.</p>
          )}
        </section>
      ) : null}
      {message ? <Notice tone={tone} live="status">{message}</Notice> : null}
    </div>
  )
}

export function SetupPreferenceReviewPanel({
  item,
  persistMode = "remote",
  fixture,
  explainUnavailable = false,
}: {
  item: SetupQueueItem
  persistMode?: "remote" | "local"
  fixture?: AdminPreferenceReviewView
  explainUnavailable?: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = useState(Boolean(fixture))
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<"success" | "warning" | "danger">("warning")
  const [view, setView] = useState<AdminPreferenceReviewView | null>(fixture ?? null)
  const [outstanding, setOutstanding] = useState(fixture?.review?.outstandingInformation ?? "")
  const [nextActions, setNextActions] = useState(fixture?.review?.agreedNextActions ?? "")

  async function load() {
    if (!item.subscriptionId) return
    if (persistMode === "local") {
      if (fixture) {
        setView(fixture)
        setOutstanding(fixture.review?.outstandingInformation ?? "")
        setNextActions(fixture.review?.agreedNextActions ?? "")
      }
      setOpen(true)
      return
    }
    setLoading(true)
    setMessage(null)
    try {
      const response = await fetch(`/api/commercial/setup-preference-review?subscriptionId=${encodeURIComponent(item.subscriptionId)}`)
      const body = await response.json().catch(() => null) as AdminPreferenceReviewView & { message?: string } | null
      if (!response.ok || !body || body.status !== "ready") {
        setMessage(body && "message" in body && body.message ? body.message : "The preference review could not be read.")
        setTone("warning")
        return
      }
      setView(body)
      setOutstanding(body.review?.outstandingInformation ?? body.outstandingInformation ?? "")
      setNextActions(body.review?.agreedNextActions ?? body.agreedNextActions ?? "")
      setOpen(true)
    } catch {
      setMessage("The preference review could not be read.")
      setTone("danger")
    } finally {
      setLoading(false)
    }
  }

  async function send(operation: "prepare" | "save_draft" | "publish" | "revise") {
    if (!item.subscriptionId || !view) return
    setPending(true)
    setMessage(null)
    if (persistMode === "local") {
      setPending(false)
      setTone("success")
      setMessage("Preference review updated in this visual fixture only. No customer snapshot was published.")
      return
    }
    try {
      const response = await fetch("/api/commercial/setup-preference-review", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          subscriptionId: item.subscriptionId,
          operation,
          expectedVersion: expectedPreferenceReviewVersion(operation, view.review),
          answers: view.review?.answers,
          uncertainty: view.review?.uncertainty ?? {},
          locationOverrides: view.review?.locationOverrides ?? [],
          outstandingInformation: outstanding,
          agreedNextActions: nextActions,
        }),
      })
      const body = await response.json().catch(() => null) as { message?: string } | null
      if (!response.ok) {
        setMessage(body?.message ?? "The preference review could not be saved.")
        setTone("warning")
        return
      }
      setMessage(body?.message ?? "Saved.")
      setTone("success")
      if (persistMode === "remote") router.refresh()
      await load()
    } catch {
      setMessage("The preference review could not be saved.")
      setTone("danger")
    } finally {
      setPending(false)
    }
  }

  if (!item.subscriptionId) {
    if (!explainUnavailable) return null
    return <Notice tone="warning">The preference review stays closed because the subscription record is missing. Reload the customer before trying again.</Notice>
  }
  const review = view?.review
  const sections = review?.answers
    ? buildQuestionnaireReview(review.answers, review.uncertainty, emptyQuestionnaireAnswers())
    : []
  return (
    <div>
      <p>
        <button type="button" onClick={() => { if (open) setOpen(false); else void load() }} disabled={loading}>
          {open ? "Hide final preferences" : "Final preferences"}
        </button>
      </p>
      {open && view ? (
        <section className="stack">
          <h3>Final preference review</h3>
          <p className="muted">
            Status: {review?.status ?? "none"}. Consultation: {view.consultationStatus}.
            {review ? ` Review v${review.reviewVersion} / record ${review.recordVersion}.` : " Prepare a snapshot after consultation completion."}
          </p>
          {view.questionnaireRecordVersion != null
            && (view.reviewedQuestionnaireVersion ?? review?.reviewedQuestionnaireVersion) != null
            && view.questionnaireRecordVersion !== (view.reviewedQuestionnaireVersion ?? review?.reviewedQuestionnaireVersion) ? (
            <Notice tone="warning">
              The saved questionnaire is version {view.questionnaireRecordVersion}. The consultation reviewed version {view.reviewedQuestionnaireVersion ?? review?.reviewedQuestionnaireVersion}.
              Prepare uses the latest saved questionnaire. Do not invent a new consultation to close this difference, and do not bypass the consultation record.
            </Notice>
          ) : null}
          {review?.completeness ? (
            <>
              {review.completeness.blocking.length > 0 ? (
                <Notice tone="danger">
                  Blocking: {review.completeness.blocking.map(entry => entry.label).join(", ")}. Do not invent missing facts.
                </Notice>
              ) : null}
              {review.completeness.incomplete.length > 0 ? (
                <Notice tone="warning">
                  Incomplete or uncertain: {review.completeness.incomplete.map(entry => entry.label).join(", ")}.
                </Notice>
              ) : null}
              {review.completeness.optional.length > 0 ? (
                <p className="muted">Optional empty: {review.completeness.optional.map(entry => entry.label).join(", ")}.</p>
              ) : null}
            </>
          ) : null}
          {sections.map(section => (
            <fieldset key={section.step}>
              <legend>{section.label}</legend>
              {section.fields.filter(field => field.value).map(field => (
                <p key={field.key}><strong>{field.label}:</strong> {labelledPreference(field.value ?? "")}</p>
              ))}
            </fieldset>
          ))}
          {view.changeRequests.filter(entry => entry.status === "open").map(entry => (
            <Notice key={entry.id} tone="warning">Customer change request: {entry.notes}</Notice>
          ))}
          <label htmlFor="setup-pref-outstanding">
            Outstanding information
            <textarea id="setup-pref-outstanding" value={outstanding} onChange={event => setOutstanding(event.target.value)} rows={3} />
          </label>
          <label htmlFor="setup-pref-next-actions">
            Agreed next actions
            <textarea id="setup-pref-next-actions" value={nextActions} onChange={event => setNextActions(event.target.value)} rows={3} />
          </label>
          {view.configurationReadiness ? (
            <Notice tone="warning">
              Configuration input {view.configurationReadiness.status} for review v{view.configurationReadiness.reviewVersion}.
              Missing technical prerequisites: {view.configurationReadiness.missingTechnicalPrerequisites.join(", ")}.
              This is not a live provider configuration.
            </Notice>
          ) : null}
          <p>
            <button type="button" disabled={pending} onClick={() => void send("prepare")}>Prepare from questionnaire</button>
            {" "}
            <button type="button" disabled={pending || review?.status !== "draft"} onClick={() => void send("save_draft")}>Save draft</button>
            {" "}
            <button type="button" disabled={pending || review?.status !== "draft"} onClick={() => void send("publish")}>Make available for customer review</button>
            {" "}
            <button type="button" disabled={pending || (review?.status !== "change_requested" && persistMode !== "local")} onClick={() => void send("revise")}>Revise after change request</button>
            {" "}
            {review?.status === "confirmed" ? (
              <span className="muted">
                Confirmed snapshot stays as history. To correct it, update the questionnaire, then Prepare from questionnaire and publish for the customer to reconfirm.
              </span>
            ) : null}
          </p>
        </section>
      ) : null}
      {message ? <Notice tone={tone} live="status">{message}</Notice> : null}
    </div>
  )
}

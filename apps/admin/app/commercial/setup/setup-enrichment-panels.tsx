"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { ukDate } from "@/lib/admin/activity"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"
import {
  consultationStatusLabel,
  questionnaireStatusLabel,
} from "@/lib/commercial/setup-queue-shared"
import {
  QUESTIONNAIRE_STEP_LABELS,
  QUESTIONNAIRE_STEPS,
  buildQuestionnaireReview,
  emptyQuestionnaireAnswers,
  type QuestionnaireAnswers,
  type QuestionnaireLocationOverride,
  type QuestionnaireStep,
  type QuestionnaireUncertainty,
} from "@/lib/commercial/setup-questionnaire-types"
import { Notice } from "../../ui"

type QuestionnaireResponse = {
  subscriptionId: string
  reference: string
  selectedLocations: { locationId: string; locationName: string }[]
  draft: {
    status: "draft" | "submitted"
    recordVersion: number
    currentStep: QuestionnaireStep
    answers: QuestionnaireAnswers
    uncertainty: QuestionnaireUncertainty
    locationOverrides: QuestionnaireLocationOverride[]
    submittedAt: string | null
    updatedAt: string
    actorKind?: string | null
  } | null
  events: { operation: string; createdAt: string; actorKind: string; currentStep: string | null }[]
}

function jsonField(value: unknown): string {
  if (value == null) return ""
  if (typeof value === "string") return value
  return JSON.stringify(value, null, 2)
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

export function SetupQuestionnairePanel({ item }: { item: SetupQueueItem }) {
  const router = useRouter()
  const key = useRef("")
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<"success" | "warning" | "danger">("warning")
  const [view, setView] = useState<QuestionnaireResponse | null>(null)
  const [answersText, setAnswersText] = useState("")
  const [uncertaintyText, setUncertaintyText] = useState("{}")
  const [overridesText, setOverridesText] = useState("[]")
  const [currentStep, setCurrentStep] = useState<QuestionnaireStep>("business")
  const [expectedVersion, setExpectedVersion] = useState(0)

  async function load() {
    if (!item.subscriptionId) return
    setLoading(true)
    setMessage(null)
    try {
      const response = await fetch(`/api/commercial/setup-questionnaire?subscriptionId=${encodeURIComponent(item.subscriptionId)}`)
      const body = await response.json().catch(() => null) as QuestionnaireResponse & { message?: string } | null
      if (!response.ok || !body || !("draft" in body)) {
        setMessage(body && "message" in body && body.message ? body.message : "The questionnaire could not be read.")
        setTone("warning")
        return
      }
      setView(body)
      const draft = body.draft
      setExpectedVersion(draft?.recordVersion ?? 0)
      setCurrentStep(draft?.currentStep ?? "business")
      setAnswersText(JSON.stringify(draft?.answers ?? emptyQuestionnaireAnswers(), null, 2))
      setUncertaintyText(JSON.stringify(draft?.uncertainty ?? {}, null, 2))
      setOverridesText(JSON.stringify(draft?.locationOverrides ?? [], null, 2))
      setOpen(true)
    } catch {
      setMessage("The questionnaire could not be read.")
      setTone("danger")
    } finally {
      setLoading(false)
    }
  }

  async function save() {
    if (!item.subscriptionId || pending) return
    let answers: QuestionnaireAnswers
    let uncertainty: QuestionnaireUncertainty
    let locationOverrides: QuestionnaireLocationOverride[]
    try {
      answers = JSON.parse(answersText) as QuestionnaireAnswers
      uncertainty = JSON.parse(uncertaintyText) as QuestionnaireUncertainty
      locationOverrides = JSON.parse(overridesText) as QuestionnaireLocationOverride[]
    } catch {
      setMessage("Answers, uncertainty, or location overrides are not valid JSON.")
      setTone("warning")
      return
    }
    if (!key.current) key.current = crypto.randomUUID()
    setPending(true)
    setMessage(null)
    try {
      const response = await fetch("/api/commercial/setup-questionnaire", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key.current },
        body: JSON.stringify({
          subscriptionId: item.subscriptionId,
          expectedVersion,
          currentStep,
          answers,
          uncertainty,
          locationOverrides,
        }),
      })
      const body = await response.json().catch(() => null) as {
        message?: string
        recordVersion?: number
      } | null
      const text = body?.message ?? "We couldn’t save the questionnaire."
      setMessage(text)
      setTone(response.ok ? "success" : "warning")
      if (response.ok && typeof body?.recordVersion === "number") {
        setExpectedVersion(body.recordVersion)
        key.current = crypto.randomUUID()
        router.refresh()
      } else if (response.status === 409 && typeof body?.recordVersion === "number") {
        setExpectedVersion(body.recordVersion)
        key.current = crypto.randomUUID()
      } else if (!response.ok) {
        key.current = crypto.randomUUID()
      }
    } catch {
      setMessage("We couldn’t save the questionnaire.")
      setTone("danger")
      key.current = crypto.randomUUID()
    } finally {
      setPending(false)
    }
  }

  if (!item.subscriptionId) return null

  let review = null as ReturnType<typeof buildQuestionnaireReview> | null
  try {
    const answers = JSON.parse(answersText) as QuestionnaireAnswers
    const uncertainty = JSON.parse(uncertaintyText) as QuestionnaireUncertainty
    review = buildQuestionnaireReview(answers, uncertainty, emptyQuestionnaireAnswers())
  } catch {
    review = null
  }

  return (
    <div>
      <button type="button" disabled={loading} onClick={() => void load()}>
        {loading ? "Opening questionnaire…" : "Review questionnaire"}
      </button>
      {open && view ? (
        <section aria-label={`Questionnaire for ${item.reference}`}>
          <h3>Setup questionnaire</h3>
          <p>
            Assisted draft editing only. Saving does not confirm preferences, mark answers as customer-confirmed,
            or activate the service. Location overrides may cover authorised selected locations only.
          </p>
          <dl>
            <dt>Status</dt><dd>{view.draft?.status ?? "none"}</dd>
            <dt>Record version</dt><dd>{expectedVersion}</dd>
            <dt>Updated</dt><dd>{view.draft?.updatedAt ? ukDate(view.draft.updatedAt) : "—"}</dd>
            <dt>Actor</dt><dd>{view.draft?.actorKind ?? "—"}</dd>
            <dt>Selected locations</dt>
            <dd>{view.selectedLocations.map(location => location.locationName).join(", ") || "None"}</dd>
          </dl>
          <label>
            Current step
            <select value={currentStep} onChange={event => setCurrentStep(event.target.value as QuestionnaireStep)}>
              {QUESTIONNAIRE_STEPS.map(step => (
                <option key={step} value={step}>{QUESTIONNAIRE_STEP_LABELS[step]}</option>
              ))}
            </select>
          </label>
          {review ? (
            <div>
              <h4>Answer review</h4>
              {review.map(section => (
                <section key={section.step} aria-label={`${section.label} answers`}>
                  <h5>{section.label}</h5>
                  <ul>
                    {section.fields.map(field => (
                      <li key={field.key}>
                        <strong>{field.label}</strong>
                        {field.kind === "needs_help" ? " · Unsure" : ""}
                        {field.kind === "unanswered" ? " · Unanswered" : ""}
                        : {field.value ?? "—"}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          ) : <Notice tone="warning">Fix the JSON below to review answers.</Notice>}
          <label>
            Answers (JSON)
            <textarea rows={12} value={answersText} onChange={event => setAnswersText(event.target.value)} />
          </label>
          <label>
            Uncertainty (JSON)
            <textarea rows={4} value={uncertaintyText} onChange={event => setUncertaintyText(event.target.value)} />
          </label>
          <label>
            Location overrides (JSON · item.locations only)
            <textarea rows={6} value={overridesText} onChange={event => setOverridesText(event.target.value)} />
          </label>
          <p>
            <button type="button" disabled={pending} onClick={() => void save()}>Save assisted draft</button>
            {" "}
            <button type="button" disabled={pending} onClick={() => setOpen(false)}>Close</button>
          </p>
          {view.events.length > 0 ? (
            <details>
              <summary>Recent questionnaire events</summary>
              <ul>
                {view.events.map((event, index) => (
                  <li key={`${event.createdAt}-${index}`}>
                    {event.operation} · {event.actorKind} · {event.currentStep ?? "—"} · {ukDate(event.createdAt)}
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

function defaultConsultationMode(
  status: SetupQueueItem["consultationStatus"],
): "arrange" | "reschedule" | "complete" | "cancel" | "mark_reschedule_required" {
  if (status === "arranged") return "complete"
  if (status === "reschedule_required") return "reschedule"
  return "arrange"
}

export function SetupConsultationPanel({ item }: { item: SetupQueueItem }) {
  const router = useRouter()
  const key = useRef("")
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<"success" | "warning" | "danger">("warning")
  // Remount via parent key when consultation status/version changes — avoid setState-in-effect.
  const [expectedVersion, setExpectedVersion] = useState(
    item.consultationStatus && item.consultationStatus !== "none" ? 1 : 0,
  )
  const [arrangedAt, setArrangedAt] = useState("")
  const [arrangedTimezone, setArrangedTimezone] = useState("Europe/London")
  const [contactMethod, setContactMethod] = useState<"telephone" | "video" | "either">("telephone")
  const [meetingDetails, setMeetingDetails] = useState("")
  const [customerNotes, setCustomerNotes] = useState("")
  const [reviewedQuestionnaireVersion, setReviewedQuestionnaireVersion] = useState(
    item.questionnaireRecordVersion && item.questionnaireRecordVersion > 0
      ? item.questionnaireRecordVersion
      : 1,
  )
  const [outstandingInformation, setOutstandingInformation] = useState("")
  const [agreedNextActions, setAgreedNextActions] = useState("")
  const [internalNotes, setInternalNotes] = useState("")
  const [cancelReason, setCancelReason] = useState("")
  const [mode, setMode] = useState<"arrange" | "reschedule" | "complete" | "cancel" | "mark_reschedule_required">(
    () => defaultConsultationMode(item.consultationStatus),
  )

  async function send() {
    if (!item.subscriptionId || pending) return
    let payload: Record<string, unknown> = {}
    if (mode === "arrange" || mode === "reschedule") {
      payload = {
        arrangedAt: arrangedAt ? new Date(arrangedAt).toISOString() : "",
        arrangedTimezone,
        contactMethod,
        meetingDetails: meetingDetails.trim() || null,
        customerNotes: customerNotes.trim() || null,
      }
    } else if (mode === "complete") {
      payload = {
        reviewedQuestionnaireVersion,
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
    try {
      const response = await fetch("/api/commercial/setup-consultation", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key.current },
        body: JSON.stringify({
          subscriptionId: item.subscriptionId,
          expectedVersion,
          operation: mode,
          payload,
        }),
      })
      const body = await response.json().catch(() => null) as {
        message?: string
        recordVersion?: number
      } | null
      setMessage(body?.message ?? "We couldn’t update the consultation.")
      setTone(response.ok ? "success" : "warning")
      if (response.ok && typeof body?.recordVersion === "number") {
        setExpectedVersion(body.recordVersion)
        key.current = crypto.randomUUID()
        router.refresh()
      } else if (response.status === 409 && typeof body?.recordVersion === "number") {
        setExpectedVersion(body.recordVersion)
        key.current = crypto.randomUUID()
      } else {
        key.current = crypto.randomUUID()
      }
    } catch {
      setMessage("We couldn’t update the consultation.")
      setTone("danger")
      key.current = crypto.randomUUID()
    } finally {
      setPending(false)
    }
  }

  if (!item.subscriptionId) return null

  return (
    <div>
      <button type="button" onClick={() => { key.current = crypto.randomUUID(); setOpen(true) }}>Manage consultation</button>
      {open ? (
        <section aria-label={`Consultation for ${item.reference}`}>
          <h3>Setup consultation</h3>
          <p>
            Arrange or complete the setup consultation from explicit evidence. Internal notes are never shown to the customer.
            This does not confirm preferences or activate the service.
          </p>
          <dl>
            <dt>Status</dt><dd>{consultationStatusLabel(item.consultationStatus)}</dd>
            <dt>Arranged</dt><dd>{item.consultationArrangedAt ? ukDate(item.consultationArrangedAt) : "—"}</dd>
            <dt>Expected version</dt><dd>{expectedVersion}</dd>
          </dl>
          <label>
            Action
            <select value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
              <option value="arrange">Arrange</option>
              <option value="reschedule">Reschedule</option>
              <option value="complete">Complete</option>
              <option value="cancel">Cancel</option>
              <option value="mark_reschedule_required">Mark reschedule required</option>
            </select>
          </label>
          {mode === "arrange" || mode === "reschedule" ? (
            <>
              <label>Date and time<input type="datetime-local" value={arrangedAt} onChange={event => setArrangedAt(event.target.value)} /></label>
              <label>Timezone<input value={arrangedTimezone} onChange={event => setArrangedTimezone(event.target.value)} /></label>
              <label>
                Method
                <select value={contactMethod} onChange={event => setContactMethod(event.target.value as typeof contactMethod)}>
                  <option value="telephone">Telephone</option>
                  <option value="video">Video</option>
                  <option value="either">Either</option>
                </select>
              </label>
              <label>Meeting details<textarea rows={3} value={meetingDetails} onChange={event => setMeetingDetails(event.target.value)} /></label>
              <label>Customer-facing notes<textarea rows={3} value={customerNotes} onChange={event => setCustomerNotes(event.target.value)} /></label>
            </>
          ) : null}
          {mode === "complete" ? (
            <>
              <label>
                Reviewed questionnaire version
                <input
                  type="number"
                  min={1}
                  value={reviewedQuestionnaireVersion}
                  onChange={event => setReviewedQuestionnaireVersion(Number(event.target.value))}
                />
              </label>
              <label>Outstanding information<textarea rows={3} value={outstandingInformation} onChange={event => setOutstandingInformation(event.target.value)} /></label>
              <label>Agreed next actions<textarea rows={3} value={agreedNextActions} onChange={event => setAgreedNextActions(event.target.value)} /></label>
              <label>
                Internal notes (never customer-facing)
                <textarea rows={3} value={internalNotes} onChange={event => setInternalNotes(event.target.value)} />
              </label>
            </>
          ) : null}
          {mode === "cancel" ? (
            <label>Cancel reason<input value={cancelReason} onChange={event => setCancelReason(event.target.value)} /></label>
          ) : null}
          <p>
            <button type="button" disabled={pending} onClick={() => void send()}>Save consultation action</button>
            {" "}
            <button type="button" disabled={pending} onClick={() => setOpen(false)}>Close</button>
          </p>
        </section>
      ) : null}
      {message ? <Notice tone={tone} live="status">{message}</Notice> : null}
    </div>
  )
}

export function SetupAssistancePanel({ item }: { item: SetupQueueItem }) {
  const router = useRouter()
  const key = useRef("")
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<"success" | "warning" | "danger">("warning")
  const [expectedVersion, setExpectedVersion] = useState(1)

  if (!item.subscriptionId || item.assistanceStatus !== "open") return null

  async function send(operation: "resolve" | "cancel") {
    if (!item.subscriptionId || pending) return
    if (!key.current) key.current = crypto.randomUUID()
    setPending(true)
    setMessage(null)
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
      setMessage(body?.message ?? "We couldn’t update the assistance request.")
      setTone(response.ok ? "success" : "warning")
      if (response.ok) {
        key.current = crypto.randomUUID()
        router.refresh()
      } else if (response.status === 409 && typeof body?.recordVersion === "number") {
        setExpectedVersion(body.recordVersion)
        key.current = crypto.randomUUID()
      } else {
        key.current = crypto.randomUUID()
      }
    } catch {
      setMessage("We couldn’t update the assistance request.")
      setTone("danger")
      key.current = crypto.randomUUID()
    } finally {
      setPending(false)
    }
  }

  return (
    <div>
      <p>Assistance request is open. Resolving it does not confirm preferences or activate the service.</p>
      <p>
        <button type="button" disabled={pending} onClick={() => void send("resolve")}>Resolve assistance</button>
        {" "}
        <button type="button" disabled={pending} onClick={() => void send("cancel")}>Cancel assistance</button>
      </p>
      {message ? <Notice tone={tone} live="status">{message}</Notice> : null}
    </div>
  )
}

export function jsonPreview(value: unknown): string {
  return jsonField(value)
}

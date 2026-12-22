"use client"

import { useEffect, useRef, useState } from "react"
import {
  CALL_HANDLING_OPTIONS,
  CALL_SCENARIOS,
  MAX_ENQUIRY_DETAILS,
  PREDEFINED_ENQUIRY_DETAILS,
  type CallScenarioKey,
} from "@/lib/commercial/questionnaire/call-options"
import {
  canSettlePersistSuccess,
  createQuestionnairePersistController,
  type PersistSendResult,
  type PersistSnapshot,
} from "@/lib/commercial/questionnaire-persist"
import {
  DAY_LABELS,
  MAX_FAQ_PAIRS,
  OUT_OF_HOURS_OPTIONS,
  PERSONALITY_OPTIONS,
  VOICE_OPTIONS,
} from "@/lib/commercial/questionnaire-ux"
import {
  QUESTIONNAIRE_STEP_LABELS,
  QUESTIONNAIRE_STEPS,
  acceptSuggestedOpeningHours,
  appendCallbackWindows,
  buildQuestionnaireReview,
  CALLBACK_DAYS,
  CALLBACK_DAY_LABELS,
  defaultWeeklyHours,
  openingHoursSaved,
  emptyQuestionnaireAnswers,
  removeCallbackWindow,
  suggestedQuestionnaireAnswers,
  type CallbackWindow,
  type FaqEntry,
  type OpeningHourDay,
  type QuestionnaireAnswers,
  type QuestionnaireLocationOverride,
  type QuestionnaireStep,
  type QuestionnaireUncertainty,
} from "@/lib/commercial/setup-questionnaire-types"
import type { AdminSetupQuestionnaireEvent } from "@/lib/commercial/setup-questionnaire-parsers"
import { ukDate } from "@/lib/admin/activity"
import { Notice } from "../../ui"

type Draft = {
  status: "draft" | "submitted"
  recordVersion: number
  currentStep: QuestionnaireStep
  answers: QuestionnaireAnswers
  uncertainty: QuestionnaireUncertainty
  locationOverrides: QuestionnaireLocationOverride[]
  submittedAt: string | null
  updatedAt: string
  actorKind?: string | null
}

export type SetupQuestionnaireFormProps = {
  subscriptionId: string
  reference: string
  selectedLocations: { locationId: string; locationName: string }[]
  draft: Draft | null
  events: AdminSetupQuestionnaireEvent[]
  persistMode?: "remote" | "local"
  onClose?: () => void
  onSaved?: () => void
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div className="setup-assist-field">
      <label htmlFor={id}>{label}</label>
      {hint ? <p className="muted" id={`${id}-hint`}>{hint}</p> : null}
      {children}
    </div>
  )
}

function Unsure({
  path,
  uncertainty,
  onToggle,
}: {
  path: string
  uncertainty: QuestionnaireUncertainty
  onToggle: (path: string) => void
}) {
  return (
    <label className="setup-assist-unsure">
      <input type="checkbox" checked={Boolean(uncertainty[path])} onChange={() => onToggle(path)} />
      Uncertain
    </label>
  )
}

function textValue(value: string | null | undefined) {
  return value ?? ""
}

function CallbackWindowsEditor({
  windows,
  onChange,
}: {
  windows: CallbackWindow[] | null
  onChange: (next: CallbackWindow[] | null) => void
}) {
  const [days, setDays] = useState<OpeningHourDay["day"][]>(["mon", "tue", "wed", "thu", "fri"])
  const [starts, setStarts] = useState("09:00")
  const [ends, setEnds] = useState("17:00")
  const [error, setError] = useState<string | null>(null)

  function add() {
    const result = appendCallbackWindows(windows, days, starts, ends)
    if (!result.ok) {
      setError(result.reason === "time"
        ? "Choose an end time after the start time."
        : result.reason === "days"
          ? "Select at least one day."
          : "You can add up to 14 callback windows.")
      return
    }
    setError(null)
    onChange(result.windows)
  }

  return (
    <div>
      <p className="muted">
        Optional. These are preferred callback times, not guaranteed appointments.
        Holiday notes stay separate.
      </p>
      <div className="setup-assist-callback-days">
        {CALLBACK_DAYS.map(day => (
          <label key={day}>
            <input
              type="checkbox"
              checked={days.includes(day)}
              onChange={() => setDays(current => current.includes(day) ? current.filter(item => item !== day) : [...current, day])}
            />
            {CALLBACK_DAY_LABELS[day]}
          </label>
        ))}
      </div>
      <label>From <input type="time" value={starts} onChange={event => setStarts(event.target.value)} /></label>
      <label>To <input type="time" value={ends} onChange={event => setEnds(event.target.value)} /></label>
      <p><button type="button" onClick={add}>Add callback window</button></p>
      {error ? <Notice tone="warning">{error}</Notice> : null}
      {windows && windows.length > 0 ? (
        <ul>
          {windows.map((window, index) => (
            <li key={`${window.day}-${window.starts}-${window.ends}-${index}`}>
              {CALLBACK_DAY_LABELS[window.day]} {window.starts}–{window.ends}
              {" "}
              <button type="button" onClick={() => onChange(removeCallbackWindow(windows, index))}>Remove</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted">No preferred callback windows.</p>}
    </div>
  )
}

export function SetupQuestionnaireForm({
  subscriptionId,
  reference,
  selectedLocations,
  draft,
  events,
  persistMode = "remote",
  onClose,
  onSaved,
}: SetupQuestionnaireFormProps) {
  const baseline = suggestedQuestionnaireAnswers({
    tradingName: draft?.answers.business.tradingName ?? null,
    contactName: draft?.answers.notifications.primaryRecipientName ?? null,
    contactEmail: draft?.answers.notifications.primaryRecipientEmail ?? null,
    contactPhone: null,
    locations: selectedLocations,
    timezoneHint: draft?.answers.hours.timezone ?? "Europe/London",
  })
  const [answers, setAnswers] = useState<QuestionnaireAnswers>(draft?.answers ?? emptyQuestionnaireAnswers())
  const [uncertainty, setUncertainty] = useState<QuestionnaireUncertainty>(draft?.uncertainty ?? {})
  const [overrides, setOverrides] = useState<QuestionnaireLocationOverride[]>(draft?.locationOverrides ?? [])
  const [currentStep, setCurrentStep] = useState<QuestionnaireStep>(draft?.currentStep ?? "business")
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<"success" | "warning" | "danger">("warning")
  const [dirty, setDirty] = useState(false)
  const [overrideLocationId, setOverrideLocationId] = useState(selectedLocations[0]?.locationId ?? "")
  const [conflict, setConflict] = useState(false)
  const [retryAvailable, setRetryAvailable] = useState(false)
  const [acknowledgedVersion, setAcknowledgedVersion] = useState(draft?.recordVersion ?? 0)
  const [updatedAt, setUpdatedAt] = useState(draft?.updatedAt ?? null)
  const [actorKind, setActorKind] = useState(draft?.actorKind ?? null)
  const editRevision = useRef(0)
  const persist = useRef<ReturnType<typeof createQuestionnairePersistController> | null>(null)

  async function sendSave(snapshot: PersistSnapshot): Promise<PersistSendResult> {
    if (persistMode === "local") {
      const stamp = new Date().toISOString()
      setUpdatedAt(stamp)
      setActorKind("staff")
      return { outcome: "ok", recordVersion: snapshot.version + 1, updatedAt: stamp, actorKind: "staff" }
    }
    try {
      const response = await fetch("/api/commercial/setup-questionnaire", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": snapshot.idempotencyKey },
        body: JSON.stringify({
          subscriptionId,
          expectedVersion: snapshot.version,
          currentStep: snapshot.step,
          answers: snapshot.answers,
          uncertainty: snapshot.uncertainty,
          locationOverrides: snapshot.locationOverrides,
        }),
      })
      const body = await response.json().catch(() => null) as {
        message?: string
        recordVersion?: number
        updatedAt?: string
        actorKind?: string | null
      } | null
      if (response.ok) {
        const savedAt = typeof body?.updatedAt === "string" ? body.updatedAt : new Date().toISOString()
        const editor = body?.actorKind === "staff" || body?.actorKind === "customer" ? body.actorKind : "staff"
        setUpdatedAt(savedAt)
        setActorKind(editor)
        return {
          outcome: "ok",
          recordVersion: body?.recordVersion,
          message: body?.message,
          updatedAt: savedAt,
          actorKind: editor,
        }
      }
      if (response.status === 409) {
        return { outcome: "stale", recordVersion: typeof body?.recordVersion === "number" ? body.recordVersion : undefined, message: body?.message }
      }
      if (response.status === 400) return { outcome: "invalid", message: body?.message }
      if (response.status === 401) return { outcome: "unauthenticated", message: body?.message }
      if (response.status === 403 && body?.message?.includes("sign in")) {
        return { outcome: "unauthenticated", message: body.message }
      }
      if (response.status === 403) return { outcome: "invalid", message: body?.message }
      return { outcome: "failed", message: body?.message }
    } catch {
      return { outcome: "failed", message: "We couldn’t save the questionnaire." }
    }
  }

  function controller() {
    if (persist.current == null) {
      persist.current = createQuestionnairePersistController({
        initialVersion: draft?.recordVersion ?? 0,
        send: snapshot => sendSave(snapshot),
      })
    }
    return persist.current
  }

  function syncPersistFlags() {
    const state = controller().getState()
    setConflict(state.conflict != null)
    setRetryAvailable(state.retry != null)
    setAcknowledgedVersion(state.acknowledgedVersion)
  }

  useEffect(() => {
    function warn(event: BeforeUnloadEvent) {
      const state = persist.current?.getState()
      if (!dirty && !state?.inFlight && !state?.retry && !state?.conflict) return
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  function markEdited<T>(next: T, setter: (value: T) => void) {
    setter(next)
    editRevision.current += 1
    setDirty(true)
    setMessage(null)
  }

  function patchAnswers(updater: (current: QuestionnaireAnswers) => QuestionnaireAnswers) {
    markEdited(updater(answers), setAnswers)
  }

  function toggleUnsure(path: string) {
    const next = { ...uncertainty }
    if (next[path]) delete next[path]
    else next[path] = true
    markEdited(next, setUncertainty)
  }

  function snapshot(): PersistSnapshot {
    return {
      editRevision: editRevision.current,
      version: controller().acknowledgedVersion(),
      step: currentStep,
      answers,
      uncertainty,
      locationOverrides: overrides,
      operation: "save",
      idempotencyKey: crypto.randomUUID(),
    }
  }

  async function save() {
    if (pending || controller().writesBlocked()) return
    setPending(true)
    setMessage(null)
    const waited = await controller().persist(snapshot())
    setPending(false)
    syncPersistFlags()
    if (waited.outcome === "stale") {
      setTone("warning")
      setMessage("Someone else saved a newer questionnaire. Your unsaved answers are kept. Reload the latest saved answers or explicitly save yours over them.")
      return
    }
    if (waited.outcome === "ok" && canSettlePersistSuccess(controller().getState(), waited.requestCompleted, editRevision.current)) {
      setDirty(false)
      setTone("success")
      setMessage("Questionnaire draft saved. This does not confirm preferences or activate the service.")
      onSaved?.()
      return
    }
    if (waited.outcome === "unauthenticated") {
      setTone("warning")
      setMessage("Please sign in again. Your answers are kept and the same save will be retried.")
      return
    }
    if (waited.outcome === "failed") {
      setTone("danger")
      setMessage("We couldn’t save the questionnaire. Your answers are kept. Retry uses the same request.")
      return
    }
    setTone("warning")
    setMessage("Check the questionnaire before saving.")
  }

  async function retrySave() {
    setPending(true)
    const waited = await controller().retry()
    setPending(false)
    syncPersistFlags()
    if (waited.outcome === "ok" && canSettlePersistSuccess(controller().getState(), waited.requestCompleted, editRevision.current)) {
      setDirty(false)
      setTone("success")
      setMessage("Questionnaire draft saved. This does not confirm preferences or activate the service.")
      onSaved?.()
      return
    }
    setTone("warning")
    setMessage("The save could not be completed. Your answers are still here.")
  }

  async function reloadLatest() {
    if (persistMode === "local") {
      persist.current = createQuestionnairePersistController({
        initialVersion: acknowledgedVersion,
        send: snapshot => sendSave(snapshot),
      })
      setDirty(false)
      setMessage("Latest saved answers loaded. Your previous unsaved edits were replaced.")
      setTone("success")
      syncPersistFlags()
      return
    }
    setPending(true)
    try {
      const response = await fetch(`/api/commercial/setup-questionnaire?subscriptionId=${encodeURIComponent(subscriptionId)}`)
      const body = await response.json().catch(() => null) as {
        draft?: Draft | null
        message?: string
      } | null
      if (!response.ok || !body || !("draft" in body)) {
        setTone("warning")
        setMessage(body?.message ?? "The latest questionnaire could not be loaded.")
        return
      }
      const loaded = body.draft
      setAnswers(loaded?.answers ?? emptyQuestionnaireAnswers())
      setUncertainty(loaded?.uncertainty ?? {})
      setOverrides(loaded?.locationOverrides ?? [])
      setCurrentStep(loaded?.currentStep ?? "business")
      setUpdatedAt(loaded?.updatedAt ?? null)
      setActorKind(loaded?.actorKind ?? null)
      persist.current = createQuestionnairePersistController({
        initialVersion: loaded?.recordVersion ?? 0,
        send: snapshot => sendSave(snapshot),
      })
      setDirty(false)
      setTone("success")
      setMessage("Latest saved answers loaded. Your previous unsaved edits were replaced.")
      syncPersistFlags()
    } finally {
      setPending(false)
    }
  }
  const review = buildQuestionnaireReview(answers, uncertainty, baseline)
  const openingHours = answers.hours.openingHours ?? defaultWeeklyHours()
  const faqs = answers.business.faqs.length > 0 ? answers.business.faqs : [{ question: "", answer: "" }]

  return (
    <form className="record-form setup-assist" aria-label={`Questionnaire for ${reference}`} onSubmit={event => event.preventDefault()}>
      <h3>Setup questionnaire</h3>
      <p>
        Assisted draft editing while speaking with the customer. Saving does not confirm preferences
        or activate the service. Location overrides may cover authorised selected locations only.
      </p>
      <dl>
        <dt>Status</dt><dd>{draft?.status ?? "none"}</dd>
        <dt>Record version</dt><dd>{acknowledgedVersion}</dd>
        <dt>Updated</dt><dd>{updatedAt ? ukDate(updatedAt) : "—"}</dd>
        <dt>Last editor</dt><dd>{actorKind === "staff" ? "Staff" : actorKind === "customer" ? "Customer" : "—"}</dd>
        <dt>Selected locations</dt>
        <dd>{selectedLocations.map(location => location.locationName).join(", ") || "None"}</dd>
      </dl>
      {conflict ? (
        <Notice tone="warning">
          A newer questionnaire was saved elsewhere. Your unsaved answers are still on this form.
          Reload the latest saved answers, or explicitly save yours over them.
        </Notice>
      ) : null}
      <label>
        Current section
        <select value={currentStep} onChange={event => markEdited(event.target.value as QuestionnaireStep, setCurrentStep)}>
          {QUESTIONNAIRE_STEPS.map(step => (
            <option key={step} value={step}>{QUESTIONNAIRE_STEP_LABELS[step]}</option>
          ))}
        </select>
      </label>
      <div className="setup-assist-review-strip" aria-label="Unanswered and uncertain questions">
        {review.map(section => {
          const unanswered = section.fields.filter(field => field.kind === "unanswered").length
          const unsure = section.fields.filter(field => field.kind === "needs_help").length
          return (
            <p key={section.step} className="muted">
              <strong>{section.label}:</strong> {unanswered} unanswered · {unsure} uncertain
            </p>
          )
        })}
      </div>

      <fieldset>
        <legend>Business information</legend>
        <Field id="q-trading" label="Trading name">
          <input id="q-trading" value={textValue(answers.business.tradingName)} onChange={event => patchAnswers(current => ({ ...current, business: { ...current.business, tradingName: event.target.value || null } }))} />
          <Unsure path="business.tradingName" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-facing" label="Name callers should hear">
          <input id="q-facing" value={textValue(answers.business.customerFacingName)} onChange={event => patchAnswers(current => ({ ...current, business: { ...current.business, customerFacingName: event.target.value || null } }))} />
          <Unsure path="business.customerFacingName" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-website" label="Website">
          <input id="q-website" value={textValue(answers.business.website)} onChange={event => patchAnswers(current => ({ ...current, business: { ...current.business, website: event.target.value || null } }))} />
          <Unsure path="business.website" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-desc" label="Brief description">
          <textarea id="q-desc" rows={3} value={textValue(answers.business.description)} onChange={event => patchAnswers(current => ({ ...current, business: { ...current.business, description: event.target.value || null } }))} />
          <Unsure path="business.description" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-services" label="Services provided">
          <textarea id="q-services" rows={3} value={textValue(answers.business.servicesProvided)} onChange={event => patchAnswers(current => ({ ...current, business: { ...current.business, servicesProvided: event.target.value || null } }))} />
          <Unsure path="business.servicesProvided" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-areas" label="Areas covered">
          <textarea id="q-areas" rows={2} value={textValue(answers.business.areasCovered)} onChange={event => patchAnswers(current => ({ ...current, business: { ...current.business, areasCovered: event.target.value || null } }))} />
          <Unsure path="business.areasCovered" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-not" label="Services not provided">
          <textarea id="q-not" rows={2} value={textValue(answers.business.servicesNotProvided)} onChange={event => patchAnswers(current => ({ ...current, business: { ...current.business, servicesNotProvided: event.target.value || null } }))} />
          <Unsure path="business.servicesNotProvided" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-other" label="Other useful knowledge">
          <textarea id="q-other" rows={2} value={textValue(answers.business.otherKnowledge)} onChange={event => patchAnswers(current => ({ ...current, business: { ...current.business, otherKnowledge: event.target.value || null } }))} />
          <Unsure path="business.otherKnowledge" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
      </fieldset>

      <fieldset>
        <legend>Opening hours</legend>
        <Field id="q-tz" label="Timezone">
          <input id="q-tz" value={textValue(answers.hours.timezone)} onChange={event => patchAnswers(current => ({ ...current, hours: { ...current.hours, timezone: event.target.value || null } }))} />
          <Unsure path="hours.timezone" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        {openingHoursSaved(answers) ? (
          <p>These opening hours are saved.</p>
        ) : (
          <p>
            These hours are suggested and are not saved yet.
            <button type="button" onClick={() => patchAnswers(current => acceptSuggestedOpeningHours(current))}>
              Use these hours
            </button>
          </p>
        )}
        <table>
          <caption>{openingHoursSaved(answers) ? "Saved weekly hours" : "Suggested weekly hours, not saved"}</caption>
          <thead><tr><th>Day</th><th>Closed</th><th>Opens</th><th>Closes</th></tr></thead>
          <tbody>
            {openingHours.map((day, index) => (
              <tr key={day.day}>
                <th scope="row">{DAY_LABELS[day.day]}</th>
                <td>
                  <input
                    type="checkbox"
                    checked={day.closed}
                    aria-label={`${DAY_LABELS[day.day]} closed`}
                    onChange={event => {
                      const next = openingHours.map((row, rowIndex) => rowIndex === index
                        ? event.target.checked
                          ? { ...row, closed: true, opens: null, closes: null, breaks: [] }
                          : { ...row, closed: false, opens: row.opens ?? "09:00", closes: row.closes ?? "17:30" }
                        : row)
                      patchAnswers(current => ({ ...current, hours: { ...current.hours, openingHours: next } }))
                    }}
                  />
                </td>
                <td>
                  <input
                    type="time"
                    value={day.opens ?? ""}
                    disabled={day.closed}
                    aria-label={`${DAY_LABELS[day.day]} opens`}
                    onChange={event => {
                      const next = openingHours.map((row, rowIndex) => rowIndex === index ? { ...row, opens: event.target.value || null } : row)
                      patchAnswers(current => ({ ...current, hours: { ...current.hours, openingHours: next } }))
                    }}
                  />
                </td>
                <td>
                  <input
                    type="time"
                    value={day.closes ?? ""}
                    disabled={day.closed}
                    aria-label={`${DAY_LABELS[day.day]} closes`}
                    onChange={event => {
                      const next = openingHours.map((row, rowIndex) => rowIndex === index ? { ...row, closes: event.target.value || null } : row)
                      patchAnswers(current => ({ ...current, hours: { ...current.hours, openingHours: next } }))
                    }}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Field id="q-exceptional" label="Holiday and exceptional hours">
          <textarea id="q-exceptional" rows={2} value={textValue(answers.hours.exceptionalHours)} onChange={event => patchAnswers(current => ({ ...current, hours: { ...current.hours, exceptionalHours: event.target.value || null } }))} />
          <Unsure path="hours.exceptionalHours" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-holiday-notes" label="Holiday notes" hint="Closed days and bank holidays. Keep this separate from callback times.">
          <textarea id="q-holiday-notes" rows={2} value={textValue(answers.hours.holidayNotes)} onChange={event => patchAnswers(current => ({ ...current, hours: { ...current.hours, holidayNotes: event.target.value || null } }))} />
          <Unsure path="hours.holidayNotes" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-callback-windows" label="Preferred callback windows" hint="Optional. Select days and times. Do not invent a window if the customer has none.">
          <CallbackWindowsEditor
            windows={answers.hours.callbackWindows}
            onChange={callbackWindows => patchAnswers(current => ({ ...current, hours: { ...current.hours, callbackWindows } }))}
          />
          <Unsure path="hours.callbackWindows" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-ooh" label="Out-of-hours handling">
          <select
            id="q-ooh"
            value={OUT_OF_HOURS_OPTIONS.find(option => option.text === answers.hours.outOfHours)?.value ?? ""}
            onChange={event => {
              const option = OUT_OF_HOURS_OPTIONS.find(entry => entry.value === event.target.value)
              patchAnswers(current => ({ ...current, hours: { ...current.hours, outOfHours: option?.text ?? (event.target.value || null) } }))
            }}
          >
            <option value="">Not set</option>
            {OUT_OF_HOURS_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          <Unsure path="hours.outOfHours" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-urgent-hours" label="Emergency availability">
          <textarea id="q-urgent-hours" rows={2} value={textValue(answers.hours.urgentRules)} onChange={event => patchAnswers(current => ({ ...current, hours: { ...current.hours, urgentRules: event.target.value || null } }))} />
          <Unsure path="hours.urgentRules" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
      </fieldset>

      <fieldset>
        <legend>Receptionist preferences</legend>
        <Field id="q-voice" label="Voice presentation">
          <select id="q-voice" value={answers.receptionist.voicePresentation ?? ""} onChange={event => patchAnswers(current => ({ ...current, receptionist: { ...current.receptionist, voicePresentation: (event.target.value || null) as typeof current.receptionist.voicePresentation } }))}>
            <option value="">Not set</option>
            {VOICE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <Unsure path="receptionist.voicePresentation" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-accent" label="Accent">
          <input id="q-accent" value={textValue(answers.receptionist.accent)} onChange={event => patchAnswers(current => ({ ...current, receptionist: { ...current.receptionist, accent: event.target.value || null } }))} />
          <Unsure path="receptionist.accent" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-lang" label="Spoken language">
          <input id="q-lang" value={textValue(answers.receptionist.spokenLanguage)} onChange={event => patchAnswers(current => ({ ...current, receptionist: { ...current.receptionist, spokenLanguage: event.target.value || null } }))} />
          <Unsure path="receptionist.spokenLanguage" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-personality" label="Personality">
          <select id="q-personality" value={answers.receptionist.personality ?? ""} onChange={event => patchAnswers(current => ({ ...current, receptionist: { ...current.receptionist, personality: (event.target.value || null) as typeof current.receptionist.personality } }))}>
            <option value="">Not set</option>
            {PERSONALITY_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <Unsure path="receptionist.personality" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-rname" label="Receptionist name">
          <input id="q-rname" value={textValue(answers.receptionist.receptionistName)} onChange={event => patchAnswers(current => ({ ...current, receptionist: { ...current.receptionist, receptionistName: event.target.value || null } }))} />
          <Unsure path="receptionist.receptionistName" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-greeting" label="Greeting">
          <textarea id="q-greeting" rows={2} value={textValue(answers.receptionist.greeting)} onChange={event => patchAnswers(current => ({ ...current, receptionist: { ...current.receptionist, greeting: event.target.value || null } }))} />
          <Unsure path="receptionist.greeting" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
      </fieldset>

      <fieldset>
        <legend>Call handling</legend>
        {CALL_SCENARIOS.map(scenario => (
          <Field key={scenario.key} id={`q-call-${scenario.key}`} label={scenario.label}>
            <select
              id={`q-call-${scenario.key}`}
              value={answers.calls[scenario.key as CallScenarioKey] ?? ""}
              onChange={event => patchAnswers(current => ({ ...current, calls: { ...current.calls, [scenario.key]: event.target.value || null } }))}
            >
              <option value="">Not set</option>
              {CALL_HANDLING_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            <Unsure path={`calls.${scenario.key}`} uncertainty={uncertainty} onToggle={toggleUnsure} />
          </Field>
        ))}
        <Field id="q-special" label="Special instructions">
          <textarea id="q-special" rows={2} value={textValue(answers.calls.specialInstructions)} onChange={event => patchAnswers(current => ({ ...current, calls: { ...current.calls, specialInstructions: event.target.value || null } }))} />
          <Unsure path="calls.specialInstructions" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <fieldset>
          <legend>Details to capture</legend>
          {PREDEFINED_ENQUIRY_DETAILS.map(detail => (
            <label key={detail}>
              <input
                type="checkbox"
                checked={answers.calls.enquiryDetails.includes(detail)}
                onChange={() => {
                  const present = answers.calls.enquiryDetails.includes(detail)
                  const next = present
                    ? answers.calls.enquiryDetails.filter(item => item !== detail)
                    : [...answers.calls.enquiryDetails, detail].slice(0, MAX_ENQUIRY_DETAILS)
                  patchAnswers(current => ({ ...current, calls: { ...current.calls, enquiryDetails: next } }))
                }}
              />
              {detail}
            </label>
          ))}
        </fieldset>
      </fieldset>

      <fieldset>
        <legend>FAQ question and answer builder</legend>
        {faqs.map((entry, index) => (
          <div key={`faq-${index}`}>
            <Field id={`q-faq-q-${index}`} label={`Question ${index + 1}`}>
              <input
                id={`q-faq-q-${index}`}
                value={entry.question}
                onChange={event => {
                  const next = faqs.map((row, rowIndex) => rowIndex === index ? { ...row, question: event.target.value } : row)
                  patchAnswers(current => ({ ...current, business: { ...current.business, faqs: next as FaqEntry[] } }))
                }}
              />
            </Field>
            <Field id={`q-faq-a-${index}`} label={`Answer ${index + 1}`}>
              <textarea
                id={`q-faq-a-${index}`}
                rows={2}
                value={entry.answer}
                onChange={event => {
                  const next = faqs.map((row, rowIndex) => rowIndex === index ? { ...row, answer: event.target.value } : row)
                  patchAnswers(current => ({ ...current, business: { ...current.business, faqs: next as FaqEntry[] } }))
                }}
              />
            </Field>
            <button
              type="button"
              onClick={() => {
                const next = faqs.filter((_, rowIndex) => rowIndex !== index)
                patchAnswers(current => ({ ...current, business: { ...current.business, faqs: next } }))
              }}
            >
              Remove FAQ
            </button>
          </div>
        ))}
        <p>
          <button
            type="button"
            disabled={faqs.length >= MAX_FAQ_PAIRS}
            onClick={() => patchAnswers(current => ({
              ...current,
              business: { ...current.business, faqs: [...faqs, { question: "", answer: "" }] },
            }))}
          >
            Add FAQ
          </button>
        </p>
      </fieldset>

      <fieldset>
        <legend>Notification preferences</legend>
        <Field id="q-nname" label="Primary recipient name">
          <input id="q-nname" value={textValue(answers.notifications.primaryRecipientName)} onChange={event => patchAnswers(current => ({ ...current, notifications: { ...current.notifications, primaryRecipientName: event.target.value || null } }))} />
          <Unsure path="notifications.primaryRecipientName" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-nemail" label="Primary recipient email">
          <input id="q-nemail" type="email" value={textValue(answers.notifications.primaryRecipientEmail)} onChange={event => patchAnswers(current => ({ ...current, notifications: { ...current.notifications, primaryRecipientEmail: event.target.value || null } }))} />
          <Unsure path="notifications.primaryRecipientEmail" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-nadd" label="Additional emails (one per line)">
          <textarea
            id="q-nadd"
            rows={2}
            value={answers.notifications.additionalEmails.join("\n")}
            onChange={event => patchAnswers(current => ({
              ...current,
              notifications: {
                ...current.notifications,
                additionalEmails: event.target.value.split(/\n+/).map(item => item.trim()).filter(Boolean),
              },
            }))}
          />
        </Field>
        <Field id="q-nurgent" label="Urgent notification">
          <textarea id="q-nurgent" rows={2} value={textValue(answers.notifications.urgentNotification)} onChange={event => patchAnswers(current => ({ ...current, notifications: { ...current.notifications, urgentNotification: event.target.value || null } }))} />
          <Unsure path="notifications.urgentNotification" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
        <Field id="q-nsum" label="Summary requirements">
          <textarea id="q-nsum" rows={2} value={textValue(answers.notifications.summaryRequirements)} onChange={event => patchAnswers(current => ({ ...current, notifications: { ...current.notifications, summaryRequirements: event.target.value || null } }))} />
          <Unsure path="notifications.summaryRequirements" uncertainty={uncertainty} onToggle={toggleUnsure} />
        </Field>
      </fieldset>

      <fieldset>
        <legend>Location selection and overrides</legend>
        <p className="muted">Overrides apply only to locations already selected for this subscription.</p>
        {selectedLocations.length > 0 ? (
          <p>
            <label>
              Location
              <select value={overrideLocationId} onChange={event => setOverrideLocationId(event.target.value)}>
                {selectedLocations.map(location => (
                  <option key={location.locationId} value={location.locationId}>{location.locationName}</option>
                ))}
              </select>
            </label>
            {" "}
            <button
              type="button"
              onClick={() => {
                const location = selectedLocations.find(item => item.locationId === overrideLocationId)
                if (!location || overrides.some(item => item.locationId === location.locationId)) return
                markEdited([
                  ...overrides,
                  {
                    locationId: location.locationId,
                    locationName: location.locationName,
                    hours: { timezone: answers.hours.timezone },
                  },
                ], setOverrides)
              }}
            >
              Add location override
            </button>
          </p>
        ) : <p className="muted">No authorised locations are selected.</p>}
        {overrides.map((override, index) => (
          <fieldset key={override.locationId}>
            <legend>{override.locationName}</legend>
            <Field id={`ov-tz-${index}`} label="Override timezone">
              <input
                id={`ov-tz-${index}`}
                value={textValue(override.hours?.timezone ?? null)}
                onChange={event => {
                  const next = overrides.map((row, rowIndex) => rowIndex === index
                    ? { ...row, hours: { ...row.hours, timezone: event.target.value || null } }
                    : row)
                  markEdited(next, setOverrides)
                }}
              />
            </Field>
            <Field id={`ov-new-${index}`} label="Override new enquiries">
              <select
                id={`ov-new-${index}`}
                value={override.calls?.newEnquiries ?? ""}
                onChange={event => {
                  const next = overrides.map((row, rowIndex) => rowIndex === index
                    ? { ...row, calls: { ...row.calls, newEnquiries: event.target.value || null } }
                    : row)
                  markEdited(next, setOverrides)
                }}
              >
                <option value="">Use main answers</option>
                {CALL_HANDLING_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </Field>
            <button
              type="button"
              onClick={() => markEdited(overrides.filter((_, rowIndex) => rowIndex !== index), setOverrides)}
            >
              Remove override
            </button>
          </fieldset>
        ))}
      </fieldset>

      <p>
        <button type="button" disabled={pending || conflict} onClick={() => void save()}>
          {pending ? "Saving…" : "Save assisted draft"}
        </button>
        {" "}
        {retryAvailable ? (
          <button type="button" disabled={pending} onClick={() => void retrySave()}>Retry save</button>
        ) : null}
        {" "}
        {conflict ? (
          <>
            <button type="button" disabled={pending} onClick={() => void reloadLatest()}>Reload latest saved answers</button>
            {" "}
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                controller().resolveConflictForOverwrite()
                syncPersistFlags()
                void save()
              }}
            >
              Save my answers over the latest version
            </button>
          </>
        ) : null}
        {" "}
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (dirty && typeof window !== "undefined" && !window.confirm("Discard unsaved questionnaire changes?")) return
            onClose?.()
          }}
        >
          Close
        </button>
      </p>
      {message ? <Notice tone={tone} live="status"><span role="status">{message}</span></Notice> : null}
      {events.length > 0 ? (
        <details>
          <summary>Recent questionnaire events</summary>
          <ul>
            {events.map((event, index) => (
              <li key={`${event.createdAt}-${index}`}>
                {event.operation} · {event.actorKind} · {event.currentStep ?? "—"} · {ukDate(event.createdAt)}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </form>
  )
}

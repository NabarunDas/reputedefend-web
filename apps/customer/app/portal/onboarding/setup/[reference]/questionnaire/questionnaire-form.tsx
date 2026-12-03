"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import {
  SETUP_CONTACT_SUPPORT_HREF,
} from "@/lib/portal/onboarding/setup-centre"
import {
  CALL_HANDLING_OPTIONS,
  CALL_SCENARIOS,
  MAX_ENQUIRY_DETAILS,
  PREDEFINED_ENQUIRY_DETAILS,
  callHandlingLabel,
  type CallScenarioKey,
} from "@/lib/portal/onboarding/questionnaire-call-options"
import {
  canSettlePersistSuccess,
  createQuestionnairePersistController,
  type PersistSendResult,
  type PersistSnapshot,
} from "@/lib/portal/onboarding/questionnaire-persist"
import {
  QUESTIONNAIRE_STEP_LABELS,
  QUESTIONNAIRE_STEPS,
  buildQuestionnaireReview,
  defaultWeeklyHours,
  questionnaireProgress,
  type OpeningHourDay,
  type QuestionnaireAnswers,
  type QuestionnairePrepopulate,
  type QuestionnaireStep,
  type QuestionnaireUncertainty,
} from "@/lib/portal/onboarding/questionnaire-types"

type SaveState = "idle" | "saving" | "saved" | "failed" | "stale" | "reauth"

const DAY_LABELS: Record<OpeningHourDay["day"], string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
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
    <div className="setup-q-field">
      <label htmlFor={id}>{label}</label>
      {hint ? <p className="setup-q-hint" id={`${id}-hint`}>{hint}</p> : null}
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
  const checked = Boolean(uncertainty[path])
  return (
    <label className="setup-q-unsure">
      <input type="checkbox" checked={checked} onChange={() => onToggle(path)} />
      I&apos;m not sure — help me choose
    </label>
  )
}

function kindLabel(kind: string) {
  if (kind === "provided") return "Your answer"
  if (kind === "suggested") return "Suggested default"
  if (kind === "needs_help") return "Needs help"
  return "Not answered yet"
}

export function QuestionnaireForm({
  reference,
  businessName,
  product,
  prepopulate,
  initialAnswers,
  baselineAnswers,
  initialUncertainty,
  initialStep,
  recordVersion,
  draftStatus,
  submittedAt,
  initialLocationOverrides = [],
}: {
  reference: string
  businessName: string
  product: "Telloya" | "Complete"
  prepopulate: QuestionnairePrepopulate
  initialAnswers: QuestionnaireAnswers
  baselineAnswers: QuestionnaireAnswers
  initialUncertainty: QuestionnaireUncertainty
  initialStep: QuestionnaireStep
  recordVersion: number
  draftStatus: "none" | "draft" | "submitted"
  submittedAt: string | null
  initialLocationOverrides?: { locationId: string; locationName: string }[]
}) {
  const router = useRouter()
  const [step, setStep] = useState<QuestionnaireStep>(initialStep)
  const [answers, setAnswers] = useState(initialAnswers)
  const [uncertainty, setUncertainty] = useState(initialUncertainty)
  const [status, setStatus] = useState<"none" | "draft" | "submitted">(draftStatus)
  const [submittedStamp, setSubmittedStamp] = useState(submittedAt)
  const [saveState, setSaveState] = useState<SaveState>("idle")
  const [message, setMessage] = useState<string | null>(
    draftStatus === "submitted"
      ? "Submitted for review. Navigation and Help keep this submission unless you change answers."
      : null,
  )
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [customEnquiry, setCustomEnquiry] = useState("")
  const [enquiryError, setEnquiryError] = useState<string | null>(null)
  const [languageError, setLanguageError] = useState<string | null>(null)
  const [emailError, setEmailError] = useState<string | null>(null)
  const [pendingLogin, setPendingLogin] = useState(false)

  const editRevision = useRef(0)
  const dirtyRef = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const controllerRef = useRef<ReturnType<typeof createQuestionnairePersistController> | null>(null)

  if (controllerRef.current == null) {
    controllerRef.current = createQuestionnairePersistController({
      initialVersion: recordVersion,
      send: async (snapshot: PersistSnapshot): Promise<PersistSendResult> => {
        setBusy(true)
        setSaveState("saving")
        try {
          const response = await fetch("/api/portal/onboarding/setup/questionnaire", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "idempotency-key": snapshot.idempotencyKey,
            },
            body: JSON.stringify({
              selector: reference,
              operation: snapshot.operation,
              expectedVersion: snapshot.version,
              currentStep: snapshot.step,
              answers: snapshot.answers,
              uncertainty: snapshot.uncertainty,
              locationOverrides: snapshot.locationOverrides,
            }),
          })
          const body = await response.json().catch(() => ({})) as Record<string, unknown>
          if (response.status === 401) {
            setSaveState("reauth")
            setPendingLogin(true)
            setMessage("Your sign-in expired. Keep this page open — your answers are still here. Sign in in the new window, then retry save.")
            return { outcome: "unauthenticated", message: typeof body.message === "string" ? body.message : undefined }
          }
          if (response.status === 409) {
            setSaveState("stale")
            const recordVersionValue = typeof body.recordVersion === "number" ? body.recordVersion : undefined
            setMessage(typeof body.message === "string"
              ? body.message
              : "This questionnaire was updated somewhere else. Your answers on this page are still here and have not been overwritten. Choose how to continue before saving again.")
            return {
              outcome: "stale",
              recordVersion: recordVersionValue,
              message: typeof body.message === "string" ? body.message : undefined,
            }
          }
          if (response.status === 400 || response.status === 422) {
            setSaveState("failed")
            setMessage(typeof body.message === "string"
              ? body.message
              : "Please check your answers. Nothing was discarded — correct the fields and save again.")
            return { outcome: "invalid", message: typeof body.message === "string" ? body.message : undefined }
          }
          if (!response.ok) {
            setSaveState("failed")
            setMessage(typeof body.message === "string" ? body.message : "We couldn't save your answers.")
            return { outcome: "failed", message: typeof body.message === "string" ? body.message : undefined }
          }
          if (body.draftStatus === "draft" || body.draftStatus === "submitted") setStatus(body.draftStatus)
          if (typeof body.submittedAt === "string" || body.submittedAt === null) {
            setSubmittedStamp(typeof body.submittedAt === "string" ? body.submittedAt : null)
          }
          setMessage(typeof body.message === "string" ? body.message : "Saved.")
          return {
            outcome: "ok",
            recordVersion: typeof body.recordVersion === "number" ? body.recordVersion : undefined,
            draftStatus: body.draftStatus === "draft" || body.draftStatus === "submitted" ? body.draftStatus : undefined,
            submittedAt: typeof body.submittedAt === "string" ? body.submittedAt : null,
            message: typeof body.message === "string" ? body.message : undefined,
          }
        } catch {
          setSaveState("failed")
          setMessage("We couldn't save your answers. Please try again.")
          return { outcome: "failed" }
        } finally {
          setBusy(false)
        }
      },
    })
  }

  const hours = answers.hours.openingHours ?? defaultWeeklyHours()
  const progress = questionnaireProgress(answers, uncertainty, baselineAnswers)
  const review = buildQuestionnaireReview(answers, uncertainty, baselineAnswers)
  const stepIndex = QUESTIONNAIRE_STEPS.indexOf(step)
  const customEnquiryItems = answers.calls.enquiryDetails.filter(
    item => !(PREDEFINED_ENQUIRY_DETAILS as readonly string[]).includes(item),
  )

  const bumpRevision = () => {
    editRevision.current += 1
    dirtyRef.current = true
    setDirty(true)
    if (controllerRef.current?.writesBlocked()) {
      setSaveState("stale")
    } else {
      setSaveState("idle")
    }
    if (status === "submitted") {
      setMessage("You have edited answers since submission. Submit again when you are ready for review.")
    }
  }

  const patchBusiness = (patch: Partial<QuestionnaireAnswers["business"]>) => {
    bumpRevision()
    setAnswers(current => ({ ...current, business: { ...current.business, ...patch } }))
  }
  const patchHours = (patch: Partial<QuestionnaireAnswers["hours"]>) => {
    bumpRevision()
    setAnswers(current => ({ ...current, hours: { ...current.hours, ...patch } }))
  }
  const patchReceptionist = (patch: Partial<QuestionnaireAnswers["receptionist"]>) => {
    bumpRevision()
    setAnswers(current => ({ ...current, receptionist: { ...current.receptionist, ...patch } }))
  }
  const patchCalls = (patch: Partial<QuestionnaireAnswers["calls"]>) => {
    bumpRevision()
    setAnswers(current => ({ ...current, calls: { ...current.calls, ...patch } }))
  }
  const patchNotifications = (patch: Partial<QuestionnaireAnswers["notifications"]>) => {
    bumpRevision()
    setAnswers(current => ({ ...current, notifications: { ...current.notifications, ...patch } }))
  }
  const toggleUnsure = (path: string) => {
    bumpRevision()
    setUncertainty(current => {
      const next = { ...current }
      if (next[path]) delete next[path]
      else next[path] = true
      return next
    })
  }

  const clearAutosaveTimer = () => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
  }

  const applyPersistResult = (requestCompleted: boolean) => {
    const state = controllerRef.current!.getState()
    // Always compare against the live edit revision so newer unsaved edits stay dirty.
    if (canSettlePersistSuccess(state, requestCompleted, editRevision.current)) {
      dirtyRef.current = false
      setDirty(false)
      setSaveState("saved")
      return true
    }
    if (state.conflict) {
      dirtyRef.current = true
      setDirty(true)
      setSaveState("stale")
      return false
    }
    if (state.retry) {
      setSaveState(pendingLogin ? "reauth" : "failed")
      return false
    }
    if (editRevision.current > state.savedRevision) {
      dirtyRef.current = true
      setDirty(true)
      setSaveState("idle")
    }
    return false
  }

  async function persist(
    operation: "save" | "submit",
    nextStep: QuestionnaireStep,
    nextAnswers: QuestionnaireAnswers = answers,
    nextUncertainty: QuestionnaireUncertainty = uncertainty,
  ) {
    clearAutosaveTimer()
    const controller = controllerRef.current!
    if (controller.writesBlocked()) {
      setSaveState("stale")
      setMessage("Saving is paused because this questionnaire changed elsewhere. Your answers on this page are still here.")
      return false
    }
    const snapshot: PersistSnapshot = {
      editRevision: editRevision.current,
      version: controller.acknowledgedVersion(),
      step: nextStep,
      answers: nextAnswers,
      uncertainty: nextUncertainty,
      locationOverrides: [],
      operation,
      idempotencyKey: crypto.randomUUID(),
    }
    const result = await controller.persist(snapshot)
    return applyPersistResult(result.requestCompleted)
  }

  async function retrySave() {
    clearAutosaveTimer()
    const controller = controllerRef.current!
    setPendingLogin(false)
    if (controller.writesBlocked()) {
      setSaveState("stale")
      setMessage("Saving is paused because this questionnaire changed elsewhere. Choose how to continue below.")
      return false
    }
    // Uncertain failures replay the exact original request. Validation failures use a fresh save.
    const parked = controller.getState().retry
    if (parked) {
      const result = await controller.retry()
      const ok = applyPersistResult(result.requestCompleted)
      if (!ok) return false
      if (parked.operation === "submit") {
        setStep("review")
        router.refresh()
      } else if (parked.step !== step) {
        setStep(parked.step)
      }
      return true
    }
    setMessage("Saving your current answers again. Previous rejected requests are not replayed.")
    return persist("save", step, answers, uncertainty)
  }

  const overwriteAfterConflict = async () => {
    clearAutosaveTimer()
    const controller = controllerRef.current!
    if (!controller.getState().conflict) return
    const confirmed = window.confirm(
      "Save the answers on this page over the newer answers saved elsewhere? This cannot be undone from here.",
    )
    if (!confirmed) return
    controller.resolveConflictForOverwrite()
    setSaveState("idle")
    setMessage("Saving your answers from this page over the other changes.")
    await persist("save", step, answers, uncertainty)
  }

  const reloadAfterConflict = () => {
    const confirmed = window.confirm(
      "Reload the questionnaire saved on the server? Answers only on this page that were not saved will be lost.",
    )
    if (!confirmed) return
    controllerRef.current?.clearConflict()
    router.refresh()
  }

  useEffect(() => {
    if (!dirty) return
    if (controllerRef.current?.writesBlocked()) return
    clearAutosaveTimer()
    timer.current = setTimeout(() => {
      if (controllerRef.current?.writesBlocked()) return
      void persist("save", step, answers, uncertainty)
    }, 1200)
    return () => clearAutosaveTimer()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce against answer edits only
  }, [answers, uncertainty, dirty, step])

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", onBeforeUnload)
    return () => window.removeEventListener("beforeunload", onBeforeUnload)
  }, [])

  const confirmLeave = () => {
    if (!dirtyRef.current) return true
    return window.confirm("You have unsaved changes. Leave this page anyway? Unsaved answers may be lost.")
  }

  const go = async (next: QuestionnaireStep) => {
    const ok = await persist("save", next, answers, uncertainty)
    if (!ok) return
    setStep(next)
  }

  const saveAndExit = async () => {
    const ok = await persist("save", step, answers, uncertainty)
    if (!ok) return
    router.push("/portal/onboarding/setup")
    router.refresh()
  }

  const help = async () => {
    const ok = await persist("save", step, answers, uncertainty)
    if (!ok) {
      setMessage("We couldn't save your answers before opening help. Please try again so nothing is lost.")
      return
    }
    window.location.href = SETUP_CONTACT_SUPPORT_HREF
  }

  const submit = async () => {
    const ok = await persist("submit", "review", answers, uncertainty)
    if (!ok) return
    setStep("review")
    router.refresh()
  }

  const openReauthentication = () => {
    // Keep this questionnaire page mounted so unsaved answers stay available.
    window.open("/login", "telloya-setup-reauth", "noopener,noreferrer,width=480,height=720")
    setMessage("Sign in in the new window. Keep this page open — your answers stay here. Then choose Retry save.")
  }

  const setDay = (day: OpeningHourDay["day"], patch: Partial<OpeningHourDay>) => {
    patchHours({
      openingHours: hours.map(entry => entry.day === day ? { ...entry, ...patch } : entry),
    })
  }

  const copyMonday = () => {
    const monday = hours.find(entry => entry.day === "mon")
    if (!monday) return
    patchHours({
      openingHours: hours.map(entry => (
        entry.day === "mon" || entry.day === "sat" || entry.day === "sun"
          ? entry
          : { ...monday, day: entry.day }
      )),
    })
  }

  const toggleEnquiry = (label: string) => {
    const current = answers.calls.enquiryDetails
    if (current.includes(label)) {
      setEnquiryError(null)
      patchCalls({ enquiryDetails: current.filter(item => item !== label) })
      return
    }
    if (current.length >= MAX_ENQUIRY_DETAILS) {
      setEnquiryError(`You can capture up to ${MAX_ENQUIRY_DETAILS} details. Remove one before adding another.`)
      return
    }
    setEnquiryError(null)
    patchCalls({ enquiryDetails: [...current, label] })
  }

  const addCustomEnquiry = () => {
    const trimmed = customEnquiry.trim()
    if (trimmed.length < 3 || trimmed.length > 80) {
      setEnquiryError("Custom questions must be between 3 and 80 characters.")
      return
    }
    if (answers.calls.enquiryDetails.some(item => item.toLowerCase() === trimmed.toLowerCase())) {
      setEnquiryError("That question is already included.")
      return
    }
    if (answers.calls.enquiryDetails.length >= MAX_ENQUIRY_DETAILS) {
      setEnquiryError(`You can capture up to ${MAX_ENQUIRY_DETAILS} details in total.`)
      return
    }
    setEnquiryError(null)
    setCustomEnquiry("")
    patchCalls({ enquiryDetails: [...answers.calls.enquiryDetails, trimmed] })
  }

  const statusCopy = () => {
    if (status === "submitted") {
      return submittedStamp
        ? `Submitted for review${dirty ? " — local edits not yet resubmitted" : ""}`
        : "Submitted for review"
    }
    if (status === "draft") return "Draft in progress"
    return "Not started"
  }

  return (
    <div className="setup-questionnaire">
      <header className="setup-questionnaire-hero">
        <p className="setup-centre-kicker">{product} setup</p>
        <h1>Personalise your receptionist</h1>
        <p className="lead">
          For {businessName}. Complete as much as you can — we&apos;ll finish the details with you
          during your setup consultation.
        </p>
        <p className="setup-q-status-pill" role="status">{statusCopy()}</p>
      </header>

      <nav className="setup-questionnaire-steps" aria-label="Questionnaire sections">
        <ol>
          {QUESTIONNAIRE_STEPS.map((key, index) => (
            <li key={key} className={key === step ? "is-current" : index < stepIndex ? "is-done" : undefined}>
              <button type="button" onClick={() => void go(key)} disabled={busy}>
                <span className="setup-questionnaire-step-index">{index + 1}</span>
                <span>{QUESTIONNAIRE_STEP_LABELS[key]}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <p className="setup-questionnaire-save" role="status" aria-live="polite">
        {saveState === "saving" ? "Saving…" : null}
        {saveState === "saved" ? "Saved" : null}
        {saveState === "failed" ? "Couldn’t save" : null}
        {saveState === "stale" ? "Refresh needed" : null}
        {saveState === "reauth" ? "Sign-in needed" : null}
        {saveState === "idle" && dirty ? "Unsaved changes" : null}
        {message ? ` — ${message}` : null}
      </p>
      {saveState === "stale" ? (
        <p className="setup-q-note">
          <button type="button" className="portal-button" disabled={busy} onClick={() => void overwriteAfterConflict()}>
            Save my answers over the other changes
          </button>
          {" "}
          <button type="button" className="portal-button secondary" disabled={busy} onClick={reloadAfterConflict}>
            Reload saved answers
          </button>
          {" "}Automatic saving is paused. Your answers on this page are still here.
        </p>
      ) : null}
      {saveState === "failed" || saveState === "reauth" || pendingLogin ? (
        <p className="setup-q-note">
          {pendingLogin || saveState === "reauth" ? (
            <>
              <button type="button" className="portal-button" onClick={openReauthentication}>
                Sign in without leaving this page
              </button>
              {" "}
            </>
          ) : null}
          <button type="button" className="portal-button" disabled={busy} onClick={() => void retrySave()}>
            Retry save
          </button>
          {" "}Your answers stay on this page until you leave or refresh. Nothing has been discarded.
        </p>
      ) : null}

      <section className="setup-questionnaire-panel" aria-labelledby="setup-q-step-heading">
        <h2 id="setup-q-step-heading">{QUESTIONNAIRE_STEP_LABELS[step]}</h2>

        {step === "business" ? (
          <div className="setup-q-grid">
            <Field id="tradingName" label="Trading name" hint="As used for your business records.">
              <input id="tradingName" aria-label="Trading name" value={answers.business.tradingName ?? ""} onChange={event => patchBusiness({ tradingName: event.target.value })} />
            </Field>
            <Field id="customerFacingName" label="Name callers should hear" hint="How your receptionist should refer to the business.">
              <input id="customerFacingName" aria-label="Name callers should hear" value={answers.business.customerFacingName ?? ""} onChange={event => patchBusiness({ customerFacingName: event.target.value })} />
            </Field>
            <Field id="website" label="Website" hint="Optional.">
              <input id="website" aria-label="Website" value={answers.business.website ?? ""} onChange={event => patchBusiness({ website: event.target.value })} placeholder="https://" />
            </Field>
            <Field id="description" label="Brief description" hint="A few sentences about what you do.">
              <textarea id="description" aria-label="Brief description" rows={4} value={answers.business.description ?? ""} onChange={event => patchBusiness({ description: event.target.value })} />
              <Unsure path="business.description" uncertainty={uncertainty} onToggle={toggleUnsure} />
            </Field>
            <Field id="servicesProvided" label="Services you provide">
              <textarea id="servicesProvided" aria-label="Services you provide" rows={3} value={answers.business.servicesProvided ?? ""} onChange={event => patchBusiness({ servicesProvided: event.target.value })} />
            </Field>
            <Field id="areasCovered" label="Areas you cover">
              <textarea id="areasCovered" aria-label="Areas you cover" rows={2} value={answers.business.areasCovered ?? ""} onChange={event => patchBusiness({ areasCovered: event.target.value })} />
            </Field>
            <Field id="servicesNotProvided" label="Services you do not provide" hint="Helps the receptionist avoid incorrect promises.">
              <textarea id="servicesNotProvided" aria-label="Services you do not provide" rows={2} value={answers.business.servicesNotProvided ?? ""} onChange={event => patchBusiness({ servicesNotProvided: event.target.value })} />
            </Field>
            <Field id="faqs" label="Common questions and approved answers" hint="One question per line as Question — Answer. Up to 12 pairs. Extra lines are not saved until they fit the limit.">
              <textarea
                id="faqs" aria-label="Common questions and approved answers"
                rows={5}
                value={answers.business.faqs.map(entry => `${entry.question} — ${entry.answer}`).join("\n")}
                onChange={event => {
                  const lines = event.target.value.split("\n")
                  if (lines.length > 12) {
                    setMessage("You can save up to 12 FAQ pairs. Extra lines were kept on screen but will not save until you reduce them.")
                  }
                  const faqs = lines.map(line => {
                    const [question, ...rest] = line.split("—")
                    return { question: (question ?? "").trim(), answer: rest.join("—").trim() }
                  }).filter(entry => entry.question && entry.answer)
                  if (faqs.length > 12) return
                  patchBusiness({ faqs })
                }}
              />
            </Field>
            <Field id="otherKnowledge" label="Other useful business knowledge">
              <textarea id="otherKnowledge" aria-label="Other useful business knowledge" rows={3} value={answers.business.otherKnowledge ?? ""} onChange={event => patchBusiness({ otherKnowledge: event.target.value })} />
            </Field>
            <p className="setup-q-note">
              Contact details on file: {prepopulate.contactName ?? "—"} · {prepopulate.contactEmail ?? "—"}
              {prepopulate.contactPhone ? ` · ${prepopulate.contactPhone}` : ""}. Legal and billing details stay under existing account controls.
            </p>
            {prepopulate.locations.length > 1 ? (
              <p className="setup-q-note">
                This subscription covers {prepopulate.locations.length} locations. Location-specific overrides are preserved if already stored, but editing them is deferred until assisted setup.
              </p>
            ) : null}
          </div>
        ) : null}

        {step === "hours" ? (
          <div className="setup-q-grid">
            <Field id="timezone" label="Timezone" hint="Must match a real timezone name, for example Europe/London.">
              <input id="timezone" aria-label="Timezone" value={answers.hours.timezone ?? ""} onChange={event => patchHours({ timezone: event.target.value })} />
            </Field>
            <div className="setup-q-hours">
              <div className="setup-q-hours-head">
                <h3>Normal opening hours</h3>
                <button type="button" className="portal-button secondary" onClick={copyMonday}>Copy Monday to weekdays</button>
              </div>
              <p className="setup-q-hint">
                Missed-call handling by your receptionist is separate from these business opening hours.
              </p>
              <ul className="setup-q-hours-list">
                {hours.map(entry => (
                  <li key={entry.day}>
                    <span>{DAY_LABELS[entry.day]}</span>
                    <label>
                      <input
                        type="checkbox"
                        checked={entry.closed}
                        onChange={event => setDay(entry.day, event.target.checked
                          ? { closed: true, opens: null, closes: null, breaks: [] }
                          : { closed: false, opens: "09:00", closes: "17:30", breaks: [] })}
                      />
                      Closed
                    </label>
                    {!entry.closed ? (
                      <>
                        <input aria-label={`${DAY_LABELS[entry.day]} opens`} type="time" value={entry.opens ?? ""} onChange={event => setDay(entry.day, { opens: event.target.value || null })} />
                        <input aria-label={`${DAY_LABELS[entry.day]} closes`} type="time" value={entry.closes ?? ""} onChange={event => setDay(entry.day, { closes: event.target.value || null })} />
                      </>
                    ) : <span className="muted">Closed</span>}
                  </li>
                ))}
              </ul>
            </div>
            <Field id="exceptionalHours" label="Holiday and exceptional hours">
              <textarea id="exceptionalHours" aria-label="Holiday and exceptional hours" rows={3} value={answers.hours.exceptionalHours ?? ""} onChange={event => patchHours({ exceptionalHours: event.target.value })} />
              <Unsure path="hours.exceptionalHours" uncertainty={uncertainty} onToggle={toggleUnsure} />
            </Field>
            <Field id="outOfHours" label="Out-of-hours handling">
              <textarea id="outOfHours" aria-label="Out-of-hours handling" rows={3} value={answers.hours.outOfHours ?? ""} onChange={event => patchHours({ outOfHours: event.target.value })} placeholder="Example: Take a message and offer a callback the next working morning." />
            </Field>
            <Field id="urgentRules" label="Emergency availability">
              <textarea id="urgentRules" aria-label="Emergency availability" rows={3} value={answers.hours.urgentRules ?? ""} onChange={event => patchHours({ urgentRules: event.target.value })} />
            </Field>
            <Field id="holidayNotes" label="Preferred callback windows" hint="Describe when you prefer callbacks, for example weekday mornings.">
              <textarea id="holidayNotes" aria-label="Preferred callback windows" rows={2} value={answers.hours.holidayNotes ?? ""} onChange={event => patchHours({ holidayNotes: event.target.value })} />
            </Field>
          </div>
        ) : null}

        {step === "receptionist" ? (
          <div className="setup-q-grid">
            <fieldset className="setup-q-fieldset">
              <legend>Preferred voice</legend>
              {(["female", "male", "no_preference"] as const).map(option => (
                <label key={option} className="setup-q-choice">
                  <input
                    type="radio"
                    name="voice"
                    checked={answers.receptionist.voicePresentation === option}
                    onChange={() => patchReceptionist({ voicePresentation: option })}
                  />
                  {option === "no_preference" ? "Let Telloya recommend" : option === "female" ? "Female" : "Male"}
                </label>
              ))}
              <Unsure path="receptionist.voicePresentation" uncertainty={uncertainty} onToggle={toggleUnsure} />
            </fieldset>
            <Field id="accent" label="Preferred accent" hint="We will only use accents that are available for your language.">
              <input id="accent" aria-label="Preferred accent" value={answers.receptionist.accent ?? ""} onChange={event => patchReceptionist({ accent: event.target.value })} placeholder="Example: British" />
              <Unsure path="receptionist.accent" uncertainty={uncertainty} onToggle={toggleUnsure} />
            </Field>
            <Field id="spokenLanguage" label="Primary language" hint="Use a language code such as en-GB.">
              <input id="spokenLanguage" aria-label="Primary language" value={answers.receptionist.spokenLanguage ?? ""} onChange={event => patchReceptionist({ spokenLanguage: event.target.value })} />
            </Field>
            <Field id="additionalLanguages" label="Additional languages" hint="Optional. Up to four, comma separated (for example fr, es). Duplicates are rejected.">
              <input
                id="additionalLanguages" aria-label="Additional languages"
                value={answers.receptionist.additionalLanguages.join(", ")}
                onChange={event => {
                  const parts = event.target.value.split(",").map(item => item.trim()).filter(Boolean)
                  if (parts.length > 4) {
                    setLanguageError("You can add up to four additional languages. Remove one before adding another.")
                    return
                  }
                  const lowered = parts.map(item => item.toLowerCase())
                  if (new Set(lowered).size !== lowered.length) {
                    setLanguageError("Each additional language can only appear once.")
                    return
                  }
                  setLanguageError(null)
                  patchReceptionist({ additionalLanguages: parts })
                }}
              />
              {languageError ? <p className="setup-q-error" role="alert">{languageError}</p> : null}
            </Field>
            <fieldset className="setup-q-fieldset">
              <legend>Personality and tone</legend>
              {(["friendly", "professional", "calm", "reassuring"] as const).map(option => (
                <label key={option} className="setup-q-choice">
                  <input
                    type="radio"
                    name="personality"
                    checked={answers.receptionist.personality === option}
                    onChange={() => patchReceptionist({ personality: option })}
                  />
                  {option[0]!.toUpperCase() + option.slice(1)}
                </label>
              ))}
            </fieldset>
            <Field id="receptionistName" label="Receptionist name" hint="Optional.">
              <input id="receptionistName" aria-label="Receptionist name" value={answers.receptionist.receptionistName ?? ""} onChange={event => patchReceptionist({ receptionistName: event.target.value })} />
            </Field>
            <Field id="greeting" label="Welcome greeting" hint="Suggested greetings can be edited.">
              <textarea id="greeting" aria-label="Welcome greeting" rows={3} value={answers.receptionist.greeting ?? ""} onChange={event => patchReceptionist({ greeting: event.target.value })} />
            </Field>
            <Field id="pronunciationNotes" label="Pronunciation notes" hint="Business names and important terms.">
              <textarea id="pronunciationNotes" aria-label="Pronunciation notes" rows={3} value={answers.receptionist.pronunciationNotes ?? ""} onChange={event => patchReceptionist({ pronunciationNotes: event.target.value })} />
            </Field>
            <Field id="communicationPreferences" label="Special communication preferences">
              <textarea id="communicationPreferences" aria-label="Special communication preferences" rows={3} value={answers.receptionist.communicationPreferences ?? ""} onChange={event => patchReceptionist({ communicationPreferences: event.target.value })} />
            </Field>
            <p className="setup-q-note">No live voice preview in this step. We will confirm the available voice options with you.</p>
          </div>
        ) : null}

        {step === "calls" ? (
          <div className="setup-q-grid">
            <p className="setup-q-note">
              Your receptionist must not make unauthorised promises, confirm appointments, or guarantee callbacks.
              Do not include passwords, payment card details, or other sensitive credentials.
            </p>
            {CALL_SCENARIOS.map(scenario => (
              <fieldset key={scenario.key} className="setup-q-fieldset">
                <legend>{scenario.label}</legend>
                <p className="setup-q-hint">
                  Recommended: {CALL_HANDLING_OPTIONS.find(option => option.value === scenario.recommended)?.label}
                </p>
                {CALL_HANDLING_OPTIONS.map(option => (
                  <label key={option.value} className="setup-q-choice">
                    <input
                      type="radio"
                      name={scenario.key}
                      checked={answers.calls[scenario.key as CallScenarioKey] === option.value}
                      onChange={() => patchCalls({ [scenario.key]: option.value })}
                    />
                    <span>
                      {option.label}
                      <span className="setup-q-choice-hint">{option.hint}</span>
                    </span>
                  </label>
                ))}
                <Unsure path={`calls.${scenario.key}`} uncertainty={uncertainty} onToggle={toggleUnsure} />
              </fieldset>
            ))}
            <Field id="specialInstructions" label="Extra instructions" hint="Optional. Use when a recommended choice needs more detail.">
              <textarea
                id="specialInstructions"
                aria-label="Extra instructions"
                rows={3}
                value={answers.calls.specialInstructions ?? ""}
                onChange={event => patchCalls({ specialInstructions: event.target.value })}
              />
            </Field>
            <Field id="directContactRules" label="Approved direct contact details" hint="Optional. Only contacts you are happy for the receptionist to share.">
              <textarea
                id="directContactRules"
                aria-label="Approved direct contact details"
                rows={2}
                value={answers.calls.directContactRules ?? ""}
                onChange={event => patchCalls({ directContactRules: event.target.value })}
              />
            </Field>
            <fieldset className="setup-q-fieldset">
              <legend>Details to capture (up to {MAX_ENQUIRY_DETAILS})</legend>
              <p className="setup-q-hint">
                Choose from the list or add your own short questions. Limits match Telloya enquiry details (3–80 characters each).
              </p>
              <div className="setup-q-chips">
                {PREDEFINED_ENQUIRY_DETAILS.map(option => (
                  <label key={option} className="setup-q-choice">
                    <input
                      type="checkbox"
                      checked={answers.calls.enquiryDetails.includes(option)}
                      onChange={() => toggleEnquiry(option)}
                    />
                    {option}
                  </label>
                ))}
              </div>
              {customEnquiryItems.length > 0 ? (
                <ul className="setup-q-custom-list">
                  {customEnquiryItems.map(item => (
                    <li key={item}>
                      <span>{item}</span>
                      <button type="button" className="portal-button secondary" onClick={() => toggleEnquiry(item)}>
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="setup-q-custom-add">
                <input
                  id="customEnquiry"
                  aria-label="Add a custom question"
                  value={customEnquiry}
                  onChange={event => setCustomEnquiry(event.target.value)}
                  placeholder="Example: Preferred appointment day"
                />
                <button type="button" className="portal-button secondary" onClick={addCustomEnquiry}>
                  Add custom question
                </button>
              </div>
              {enquiryError ? <p className="setup-q-error" role="alert">{enquiryError}</p> : null}
            </fieldset>
          </div>
        ) : null}

        {step === "notifications" ? (
          <div className="setup-q-grid">
            <Field id="primaryRecipientName" label="Primary recipient name" hint="Prefilled from your verified account details where available.">
              <input id="primaryRecipientName" aria-label="Primary recipient name" value={answers.notifications.primaryRecipientName ?? ""} onChange={event => patchNotifications({ primaryRecipientName: event.target.value })} />
            </Field>
            <Field id="primaryRecipientEmail" label="Primary recipient email">
              <input id="primaryRecipientEmail" aria-label="Primary recipient email" value={answers.notifications.primaryRecipientEmail ?? ""} onChange={event => patchNotifications({ primaryRecipientEmail: event.target.value })} />
            </Field>
            <Field
              id="additionalEmails"
              label="Additional recipients"
              hint="Optional. Up to five. New addresses are stored as preferences only — unverified recipients will not receive real customer data in this phase."
            >
              <textarea
                id="additionalEmails" aria-label="Additional recipients"
                rows={2}
                value={answers.notifications.additionalEmails.join("\n")}
                onChange={event => {
                  const parts = event.target.value.split("\n").map(item => item.trim()).filter(Boolean)
                  if (parts.length > 5) {
                    setEmailError("You can add up to five additional recipients.")
                    return
                  }
                  const lowered = parts.map(item => item.toLowerCase())
                  if (new Set(lowered).size !== lowered.length) {
                    setEmailError("Each recipient can only appear once.")
                    return
                  }
                  setEmailError(null)
                  patchNotifications({ additionalEmails: parts })
                }}
              />
              {emailError ? <p className="setup-q-error" role="alert">{emailError}</p> : null}
            </Field>
            <p className="setup-q-note">Supported delivery method right now: email. Choosing a method here does not send any messages yet.</p>
            <Field id="urgentNotification" label="Urgent enquiry notification requirements">
              <textarea id="urgentNotification" aria-label="Urgent enquiry notification requirements" rows={3} value={answers.notifications.urgentNotification ?? ""} onChange={event => patchNotifications({ urgentNotification: event.target.value })} />
            </Field>
            <Field id="summaryRequirements" label="What each enquiry summary should include">
              <textarea id="summaryRequirements" aria-label="What each enquiry summary should include" rows={3} value={answers.notifications.summaryRequirements ?? ""} onChange={event => patchNotifications({ summaryRequirements: event.target.value })} />
            </Field>
          </div>
        ) : null}

        {step === "review" ? (
          <div className="setup-q-review">
            <p className="lead">
              Check your answers below. You can return to any section to edit. Submission is for your setup
              consultation — it does not finalise configuration or turn the receptionist on.
            </p>
            <dl className="setup-q-review-list">
              <div>
                <dt>Completed with your answers</dt>
                <dd>{progress.answeredSections} of 5</dd>
              </div>
              <div>
                <dt>Marked for help</dt>
                <dd>{progress.unsureCount}</dd>
              </div>
              <div>
                <dt>Still light on detail</dt>
                <dd>{progress.unansweredHints.length ? progress.unansweredHints.join(", ") : "Looking good"}</dd>
              </div>
              <div>
                <dt>Submission status</dt>
                <dd>{statusCopy()}</dd>
              </div>
            </dl>
            {initialLocationOverrides.length > 0 ? (
              <p className="setup-q-note">
                Stored location-specific answers exist for {initialLocationOverrides.map(item => item.locationName).join(", ")}.
                They are preserved and will be reviewed during assisted setup.
              </p>
            ) : null}
            <div className="setup-q-review-sections">
              {review.map(section => (
                <article key={section.step} className="setup-q-review-section">
                  <div className="setup-q-review-section-head">
                    <h3>{section.label}</h3>
                    <button type="button" className="portal-button secondary" onClick={() => void go(section.step)}>
                      Edit {section.label}
                    </button>
                  </div>
                  <ul className="setup-q-review-fields">
                    {section.fields.map(field => (
                      <li key={field.key} data-kind={field.kind}>
                        <div>
                          <strong>{field.label}</strong>
                          <span className="setup-q-review-kind">{kindLabel(field.kind)}</span>
                        </div>
                        <p>
                          {field.value
                            ? (field.key.startsWith("calls.") && field.key !== "calls.enquiryDetails" && field.key !== "calls.specialInstructions" && field.key !== "calls.directContactRules"
                              ? callHandlingLabel(field.value) ?? field.value
                              : field.value)
                            : "—"}
                        </p>
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
            <p className="setup-q-note">
              Thank you. We&apos;ll review your answers with you during your setup consultation and finalise
              how your receptionist should work before preparing it for your business.
            </p>
          </div>
        ) : null}
      </section>

      <div className="setup-questionnaire-footer">
        <div className="setup-centre-actions">
          {stepIndex > 0 ? (
            <button type="button" className="portal-button secondary" onClick={() => void go(QUESTIONNAIRE_STEPS[stepIndex - 1]!)}>
              Back
            </button>
          ) : null}
          {step !== "review" ? (
            <button type="button" className="portal-button" onClick={() => void go(QUESTIONNAIRE_STEPS[stepIndex + 1]!)}>
              Save and continue
            </button>
          ) : (
            <button type="button" className="portal-button" onClick={() => void submit()}>
              {status === "submitted" && dirty ? "Resubmit for review" : "Submit for review"}
            </button>
          )}
          <button type="button" className="portal-button secondary" onClick={() => void saveAndExit()}>
            Save and exit
          </button>
          <button type="button" className="portal-button secondary" onClick={() => void help()}>
            Help me set up
          </button>
        </div>
        <p className="setup-centre-actions-note muted">
          Need a little help? Complete as much as you can, and our setup team will help you with the remaining questions.
          Help opens our contact page after your answers are saved. It does not book an appointment.
        </p>
        <p>
          <a
            href="/portal/onboarding/setup"
            onClick={event => {
              if (!confirmLeave()) event.preventDefault()
            }}
          >
            Back to Setup Centre
          </a>
        </p>
      </div>
    </div>
  )
}

"use client"

import { cloneElement, isValidElement, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useRouter } from "next/navigation"
import { replaceExpiredPortalDocument } from "@/lib/portal/account/document"
import {
  clearHeldQuestionnaireIf,
  confirmHeldQuestionnaireRecovery,
  heldQuestionnaireDraft,
  heldQuestionnaireGeneration,
  markQuestionnaireSessionExpired,
  questionnaireHoldsExpiredDraft,
  questionnaireHoldsWrites,
  recoveryMatches,
  registerDirtyQuestionnaire,
  releaseHeldQuestionnaireWrites,
  subscribeHeldQuestionnaire,
  type HeldQuestionnairePhase,
} from "@/lib/portal/onboarding/questionnaire-held-draft"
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
import { questionnaireSaveStatusCopy } from "@/lib/portal/onboarding/questionnaire-save-status"
import {
  CALLBACK_DAYS,
  CALLBACK_DAY_LABELS,
  appendCallbackWindows,
  removeCallbackWindow,
  type CallbackWindow,
} from "@/lib/portal/onboarding/callback-windows"
import {
  QUESTIONNAIRE_STEP_LABELS,
  QUESTIONNAIRE_STEPS,
  acceptSuggestedOpeningHours,
  buildQuestionnaireReview,
  defaultWeeklyHours,
  openingHoursSaved,
  questionnaireProgress,
  type FaqEntry,
  type OpeningHourDay,
  type QuestionnaireAnswers,
  type QuestionnairePrepopulate,
  type QuestionnaireStep,
  type QuestionnaireUncertainty,
} from "@/lib/portal/onboarding/questionnaire-types"
import type { SetupAssistanceView, SetupConsultationView } from "@/lib/portal/onboarding/setup-assistance-model"
import { marketingOrigin } from "@/lib/brand"
import { telloyaContactHref } from "@/lib/portal/products/enquiry"
import {
  MAX_FAQ_PAIRS,
  OUT_OF_HOURS_OPTIONS,
  PERSONALITY_OPTIONS,
  VOICE_OPTIONS,
  examplesForBusiness,
  faqQuestionKey,
  joinListField,
  parseListField,
  suggestedFaqQuestions,
} from "@/lib/portal/onboarding/questionnaire-ux"
import { SetupAssistancePanel } from "../../setup-assistance-panel"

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

const WEEKDAY_DAYS: OpeningHourDay["day"][] = ["tue", "wed", "thu", "fri"]

function QuestionnaireExpiredRecovery({
  onReauthenticate,
  onRetry,
  onAbandon,
  busy,
  verifying,
  status,
}: {
  onReauthenticate: () => void
  onRetry: () => void
  onAbandon: () => void
  busy: boolean
  verifying: boolean
  status: string | null
}) {
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const dialog = root
    const focusables = () => [...dialog.querySelectorAll<HTMLElement>("button:not([disabled])")]
    const start = focusables()[0] ?? dialog
    start.focus()
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Tab") return
      const items = focusables()
      if (items.length === 0) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [])

  return (
    <div
      ref={rootRef}
      className="portal-questionnaire-recovery"
      role="dialog"
      aria-modal="true"
      aria-labelledby="portal-questionnaire-recovery-title"
      aria-describedby="portal-questionnaire-recovery-copy"
      data-portal-questionnaire-recovery=""
      tabIndex={-1}
    >
      <div className="portal-questionnaire-recovery-card">
        <h2 id="portal-questionnaire-recovery-title">Your sign-in expired</h2>
        <p id="portal-questionnaire-recovery-copy">
          Unsaved answers are still on this page. They have not been saved. Sign in as the same customer to continue,
          or discard them and use the last saved draft.
        </p>
        <p className="setup-questionnaire-save" role="status" aria-live="polite">
          {status || (verifying ? "Checking your sign-in." : "Saving is paused until you retry.")}
        </p>
        <div className="portal-questionnaire-recovery-actions">
          <button type="button" className="portal-button" onClick={onReauthenticate}>
            Sign in without leaving this page
          </button>
          <button type="button" className="portal-button" disabled={busy || verifying} onClick={onRetry}>
            Retry save
          </button>
          <button type="button" className="portal-button secondary" disabled={busy} onClick={onAbandon}>
            Discard unsaved answers
          </button>
        </div>
      </div>
    </div>
  )
}

function Field({
  id,
  label,
  hint,
  badge,
  example,
  children,
}: {
  id: string
  label: string
  hint?: string
  badge?: string
  example?: string
  children: ReactNode
}) {
  const describedBy = [hint ? `${id}-hint` : null, example ? `${id}-example` : null].filter(Boolean).join(" ")
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<{ "aria-describedby"?: string }>, {
        "aria-describedby": [
          (children as ReactElement<{ "aria-describedby"?: string }>).props["aria-describedby"],
          describedBy || undefined,
        ].filter(Boolean).join(" ") || undefined,
      })
    : children
  return (
    <div className="setup-q-field">
      <div className="setup-q-field-heading">
        <label htmlFor={id}>{label}</label>
        {badge ? <span className="setup-q-badge">{badge}</span> : null}
      </div>
      {hint ? <p className="setup-q-hint" id={`${id}-hint`}>{hint}</p> : null}
      {control}
      {example ? <p className="setup-q-example" id={`${id}-example`}>Example: {example}</p> : null}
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
      Help me choose
    </label>
  )
}

function useWideQuestionnaireHelp() {
  const [wide, setWide] = useState(false)
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return
    const media = window.matchMedia("(min-width: 960px)")
    const sync = () => setWide(media.matches)
    sync()
    media.addEventListener("change", sync)
    return () => media.removeEventListener("change", sync)
  }, [])
  return wide
}

function HelpRail({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <aside className="setup-q-help-rail" aria-label="Setup help">
      {children}
    </aside>
  )
}

function PrivacyReassurance() {
  return (
    <aside className="setup-q-privacy" aria-labelledby="setup-q-privacy-heading">
      <h2 id="setup-q-privacy-heading">Your business. Your information.</h2>
      <p>
        Your answers are used to personalise and operate your AI receptionist.
        How we handle personal information — including processing by service providers — is
        described in our{" "}
        <a href={`${marketingOrigin}/privacy`} rel="noopener noreferrer" target="_blank">
          privacy notice
        </a>
        .
      </p>
    </aside>
  )
}

function MobileHelpDetails({ children }: { children: React.ReactNode }) {
  return (
    <details className="setup-q-mobile-help">
      <summary>Need help with setup?</summary>
      {children}
    </details>
  )
}

function kindLabel(kind: string) {
  if (kind === "provided") return "Your answer"
  if (kind === "suggested") return "Suggested default"
  if (kind === "needs_help") return "Needs help"
  return "Not answered yet"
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

  function toggleDay(day: OpeningHourDay["day"]) {
    setDays(current => current.includes(day) ? current.filter(item => item !== day) : [...current, day])
  }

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
    <div className="setup-q-callback">
      <p className="setup-q-hint">
        Optional. If you offer callbacks, Telloya will only offer them inside these times.
        This is not a guaranteed appointment or a guaranteed callback.
      </p>
      <div className="setup-q-callback-days" role="group" aria-label="Callback days">
        {CALLBACK_DAYS.map(day => (
          <label key={day} className={`setup-q-callback-day${days.includes(day) ? " is-selected" : ""}`}>
            <input
              type="checkbox"
              checked={days.includes(day)}
              onChange={() => toggleDay(day)}
            />
            {CALLBACK_DAY_LABELS[day]}
          </label>
        ))}
      </div>
      <div className="setup-q-callback-times">
        <label>
          From
          <input type="time" value={starts} onChange={event => setStarts(event.target.value)} />
        </label>
        <label>
          To
          <input type="time" value={ends} onChange={event => setEnds(event.target.value)} />
        </label>
        <button type="button" className="portal-button secondary" onClick={add}>
          Add callback window
        </button>
      </div>
      {error ? <p className="setup-q-error" role="status">{error}</p> : null}
      {windows && windows.length > 0 ? (
        <ul className="setup-q-callback-list">
          {windows.map((window, index) => (
            <li key={`${window.day}-${window.starts}-${window.ends}-${index}`}>
              <span>{CALLBACK_DAY_LABELS[window.day]} {window.starts}–{window.ends}</span>
              <button
                type="button"
                className="portal-button secondary"
                onClick={() => onChange(removeCallbackWindow(windows, index))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="setup-q-note">No preferred callback windows. You can leave this empty.</p>
      )}
    </div>
  )
}

export function QuestionnaireForm({
  reference,
  identityBinding = null,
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
  initialAssistance = null,
  consultation = null,
}: {
  reference: string
  identityBinding?: string | null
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
  initialAssistance?: SetupAssistanceView | null
  consultation?: SetupConsultationView | null
}) {
  const router = useRouter()
  const [step, setStep] = useState<QuestionnaireStep>(draftStatus === "submitted" ? "review" : initialStep)
  const [answers, setAnswers] = useState(initialAnswers)
  const [uncertainty, setUncertainty] = useState(initialUncertainty)
  const [status, setStatus] = useState<"none" | "draft" | "submitted">(draftStatus)
  const [submittedStamp, setSubmittedStamp] = useState(submittedAt)
  const [saveState, setSaveState] = useState<SaveState>("idle")
  const [message, setMessage] = useState<string | null>(
    draftStatus === "submitted"
      ? "These answers are submitted. You can review them here without changing the saved copy."
      : null,
  )
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [customEnquiry, setCustomEnquiry] = useState("")
  const [enquiryError, setEnquiryError] = useState<string | null>(null)
  const [languageError, setLanguageError] = useState<string | null>(null)
  const [emailError, setEmailError] = useState<string | null>(null)
  const [faqError, setFaqError] = useState<string | null>(null)
  const [serviceDraft, setServiceDraft] = useState("")
  const serviceDraftRef = useRef("")
  const [outOfHoursCustom, setOutOfHoursCustom] = useState(() => {
    const current = initialAnswers.hours.outOfHours
    if (!current) return false
    return !OUT_OF_HOURS_OPTIONS.some(option => option.text === current)
  })
  const [pendingLogin, setPendingLogin] = useState(false)
  const [heldPhase, setHeldPhase] = useState<HeldQuestionnairePhase | null>(null)
  const [lockUntilTeardown, setLockUntilTeardown] = useState(false)
  const recoveryLockRef = useRef(false)
  const wideHelp = useWideQuestionnaireHelp()

  const editRevision = useRef(0)
  const dirtyRef = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [controller] = useState(() => createQuestionnairePersistController({
      initialVersion: recordVersion,
      writesHeld: () => questionnaireHoldsWrites(),
      send: async (snapshot: PersistSnapshot): Promise<PersistSendResult> => {
        setBusy(true)
        setSaveState("saving")
        setMessage(null)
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
            if (!markQuestionnaireSessionExpired()) {
              setLockUntilTeardown(true)
              replaceExpiredPortalDocument()
              return { outcome: "unauthenticated", message: typeof body.message === "string" ? body.message : undefined }
            }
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
    }))

  const hoursSaved = openingHoursSaved(answers)
  const hours = answers.hours.openingHours ?? defaultWeeklyHours()
  const [amending, setAmending] = useState(false)
  const locked = status === "submitted" && !amending
  const supportAssistance = locked && consultation?.status === "completed"

  useEffect(() => {
    document.title = locked ? "Your setup details" : "Personalise your receptionist"
  }, [locked])
  const progress = questionnaireProgress(answers, uncertainty, baselineAnswers)
  const review = buildQuestionnaireReview(answers, uncertainty, baselineAnswers)
  const stepIndex = QUESTIONNAIRE_STEPS.indexOf(step)
  const customEnquiryItems = answers.calls.enquiryDetails.filter(
    item => !(PREDEFINED_ENQUIRY_DETAILS as readonly string[]).includes(item),
  )
  const displayBusinessName = answers.business.tradingName || businessName
  const examples = examplesForBusiness(displayBusinessName)
  const faqSuggestions = suggestedFaqQuestions(displayBusinessName)
  const existingFaqKeys = new Set(answers.business.faqs.map(entry => faqQuestionKey(entry.question)).filter(Boolean))
  const availableFaqSuggestions = faqSuggestions.filter(question => !existingFaqKeys.has(faqQuestionKey(question)))
  const serviceTags = parseListField(answers.business.servicesProvided)
  const matchedOutOfHours = OUT_OF_HOURS_OPTIONS.find(option => option.text === answers.hours.outOfHours)
  const showSpecialInstructions =
    Boolean(answers.calls.specialInstructions?.trim())
    || CALL_SCENARIOS.some(scenario => answers.calls[scenario.key as CallScenarioKey] === "follow_extra_instructions")

  const bumpRevision = () => {
    editRevision.current += 1
    dirtyRef.current = true
    setDirty(true)
    if (identityBinding) registerDirtyQuestionnaire(reference, identityBinding)
    if (controller.writesBlocked()) {
      setSaveState("stale")
    } else if (heldPhase === "expired" || heldPhase === "checking" || questionnaireHoldsWrites()) {
      setSaveState("reauth")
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

  const applyPersistResult = (
    requestCompleted: boolean,
    outcome?: PersistSendResult["outcome"] | "idle",
    source?: { explicitRetry?: boolean; recoveryGeneration?: number },
  ) => {
    const state = controller.getState()
    const authorizedRelease = Boolean(
      source?.explicitRetry
      && source.recoveryGeneration
      && recoveryMatches(source.recoveryGeneration)
      && (outcome === "ok" || outcome === "stale")
      && heldQuestionnaireDraft()?.phase === "unlocked",
    )
    if (authorizedRelease) {
      setPendingLogin(false)
      releaseHeldQuestionnaireWrites()
      if (outcome === "ok" && canSettlePersistSuccess(state, requestCompleted, editRevision.current)) {
        clearHeldQuestionnaireIf(reference)
      } else if (outcome === "ok" && identityBinding) {
        registerDirtyQuestionnaire(reference, identityBinding)
      }
    }
    if (questionnaireHoldsExpiredDraft() || questionnaireHoldsWrites()) {
      if (editRevision.current > state.savedRevision) {
        dirtyRef.current = true
        setDirty(true)
      }
      if (state.conflict) setSaveState("stale")
      else setSaveState("reauth")
      return false
    }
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
      setSaveState(outcome === "unauthenticated" ? "reauth" : "failed")
      return false
    }
    if (editRevision.current > state.savedRevision) {
      dirtyRef.current = true
      setDirty(true)
      setSaveState("idle")
    }
    return false
  }

  const mergePendingService = (current: QuestionnaireAnswers): QuestionnaireAnswers => {
    const trimmed = serviceDraftRef.current.trim()
    if (!trimmed) return current
    const tags = parseListField(current.business.servicesProvided)
    if (tags.some(tag => tag.toLowerCase() === trimmed.toLowerCase())) return current
    return {
      ...current,
      business: {
        ...current.business,
        servicesProvided: joinListField([...tags, trimmed]),
      },
    }
  }

  const clearPendingServiceDraft = () => {
    if (!serviceDraftRef.current) return
    serviceDraftRef.current = ""
    setServiceDraft("")
  }

  async function persist(
    operation: "save" | "submit",
    nextStep: QuestionnaireStep,
    nextAnswers: QuestionnaireAnswers = answers,
    nextUncertainty: QuestionnaireUncertainty = uncertainty,
    options?: { explicitRetry?: boolean; recoveryGeneration?: number },
  ) {
    clearAutosaveTimer()
    if (!options?.explicitRetry && (heldPhase === "expired" || heldPhase === "checking" || questionnaireHoldsWrites())) {
      setSaveState("reauth")
      setPendingLogin(true)
      return false
    }
    if (status === "submitted" && !amending && operation === "save") return true
    if (controller.writesBlocked()) {
      setSaveState("stale")
      setMessage("Saving is paused because this questionnaire changed elsewhere. Your answers on this page are still here.")
      return false
    }
    const mergedAnswers = mergePendingService(nextAnswers)
    if (mergedAnswers !== nextAnswers) {
      editRevision.current += 1
      dirtyRef.current = true
      setDirty(true)
      setAnswers(mergedAnswers)
    }
    if (serviceDraftRef.current.trim()) clearPendingServiceDraft()
    const snapshot: PersistSnapshot = {
      editRevision: editRevision.current,
      version: controller.acknowledgedVersion(),
      step: nextStep,
      answers: mergedAnswers,
      uncertainty: nextUncertainty,
      locationOverrides: [],
      operation,
      idempotencyKey: crypto.randomUUID(),
    }
    const result = await controller.persist(snapshot, options?.explicitRetry ? { explicit: true } : undefined)
    return applyPersistResult(result.requestCompleted, result.outcome, options)
  }

  async function retrySave() {
    clearAutosaveTimer()
    let recoveryGeneration = heldQuestionnaireGeneration()
    if (heldPhase === "expired" || heldPhase === "checking" || questionnaireHoldsWrites() || questionnaireHoldsExpiredDraft()) {
      const recovered = await confirmHeldQuestionnaireRecovery()
      if (recovered.status === "unauthenticated" || recovered.status === "unknown" || recovered.status === "stale") {
        setSaveState("reauth")
        setPendingLogin(true)
        setMessage(
          recovered.status === "unknown"
            ? "We couldn't confirm your sign-in just now. Keep this page open and try again."
            : "Your sign-in expired. Keep this page open — your answers are still here. Sign in in the new window, then retry save.",
        )
        return false
      }
      if (recovered.status !== "ready") {
        setLockUntilTeardown(true)
        clearHeldQuestionnaireIf(reference)
        replaceExpiredPortalDocument()
        return false
      }
      recoveryGeneration = heldQuestionnaireGeneration()
    }
    setPendingLogin(false)
    if (controller.writesBlocked()) {
      setSaveState("stale")
      setMessage("Saving is paused because this questionnaire changed elsewhere. Choose how to continue below.")
      return false
    }
    const release = { explicitRetry: true as const, recoveryGeneration }
    // Uncertain failures replay the exact original request. Validation failures use a fresh save.
    const parked = controller.getState().retry
    if (parked) {
      const result = await controller.retry()
      const ok = applyPersistResult(result.requestCompleted, result.outcome, release)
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
    return persist("save", step, answers, uncertainty, release)
  }

  const overwriteAfterConflict = async () => {
    clearAutosaveTimer()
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
    controller.clearConflict()
    window.location.assign(`/portal/onboarding/setup/${encodeURIComponent(reference)}/questionnaire`)
  }

  useEffect(() => {
    if (!dirty) return
    if (locked) return
    if (heldPhase === "expired" || heldPhase === "checking" || questionnaireHoldsWrites()) return
    if (controller.writesBlocked()) return
    clearAutosaveTimer()
    timer.current = setTimeout(() => {
      if (questionnaireHoldsWrites() || questionnaireHoldsExpiredDraft()) return
      if (controller.writesBlocked()) return
      void persist("save", step, answers, uncertainty)
    }, 1200)
    return () => clearAutosaveTimer()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce against answer edits only
  }, [answers, uncertainty, dirty, step, heldPhase])

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", onBeforeUnload)
    return () => window.removeEventListener("beforeunload", onBeforeUnload)
  }, [])

  useEffect(() => {
    return subscribeHeldQuestionnaire(held => {
      if (held?.reference === reference) {
        recoveryLockRef.current = held.phase === "expired" || held.phase === "checking" || held.phase === "unlocked"
        setHeldPhase(held.phase)
        return
      }
      if (recoveryLockRef.current) setLockUntilTeardown(true)
      recoveryLockRef.current = false
      setHeldPhase(null)
    })
  }, [reference])

  useEffect(() => {
    return () => {
      const held = heldQuestionnaireDraft()
      if (held?.reference === reference && held.phase !== "expired" && !held.writesHeld) {
        clearHeldQuestionnaireIf(reference)
      }
    }
  }, [reference])

  const confirmLeave = () => {
    if (!dirtyRef.current) return true
    return window.confirm("You have unsaved changes. Leave this page anyway? Unsaved answers may be lost.")
  }

  const go = async (next: QuestionnaireStep) => {
    if (status === "submitted" && !amending) return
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

  const saveBeforeAssistance = async () => {
    if (locked) return true
    const ok = await persist("save", step, answers, uncertainty)
    if (!ok) {
      setMessage("We couldn't save your answers before opening help. Please try again so nothing is lost.")
      return false
    }
    return true
  }

  const renderAssistance = (key: string) => {
    if (supportAssistance) {
      return (
        <div className="setup-centre-questionnaire-help">
          <p className="setup-centre-questionnaire-help-title">Need a hand?</p>
          <p className="muted">
            {telloyaContactHref
              ? "Email Telloya support. This does not restart setup or change your submitted answers."
              : "This does not restart setup or change your submitted answers."}
          </p>
          {telloyaContactHref ? (
            <a className="portal-button secondary" href={telloyaContactHref}>Contact Telloya support</a>
          ) : null}
        </div>
      )
    }
    return (
      <SetupAssistancePanel
        key={key}
        instanceId={key}
        reference={reference}
        contact={{
          contactName: prepopulate.contactName,
          contactEmail: prepopulate.contactEmail,
          contactPhone: prepopulate.contactPhone,
          timezoneHint: prepopulate.timezoneHint ?? answers.hours.timezone,
        }}
        initialAssistance={initialAssistance}
        questionnaireStep={step}
        beforeOpen={saveBeforeAssistance}
        beforeSubmit={saveBeforeAssistance}
        compact
        copy={locked ? "submitted" : "draft"}
      />
    )
  }

  const submit = async () => {
    if (!openingHoursSaved(answers)) {
      setStep("hours")
      setMessage("Accept or edit the suggested opening hours before submitting. The suggested week is not saved until you do.")
      return
    }
    const ok = await persist("submit", "review", answers, uncertainty)
    if (!ok) return
    setAmending(false)
    setStep("review")
    router.refresh()
  }

  const openReauthentication = () => {
    // Keep this questionnaire page mounted so unsaved answers stay available.
    window.open("/login", "telloya-setup-reauth", "noopener,noreferrer,width=480,height=720")
    setMessage("Sign in in the new window. Keep this page open — your answers stay here. Then choose Retry save.")
  }

  const abandonExpiredDraft = () => {
    setLockUntilTeardown(true)
    replaceExpiredPortalDocument()
    clearHeldQuestionnaireIf(reference)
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
        WEEKDAY_DAYS.includes(entry.day)
          ? { ...monday, day: entry.day }
          : entry
      )),
    })
  }

  const copyMondayToAll = () => {
    const monday = hours.find(entry => entry.day === "mon")
    if (!monday) return
    patchHours({
      openingHours: hours.map(entry => (
        entry.day === "mon" ? entry : { ...monday, day: entry.day }
      )),
    })
  }

  const addServiceTag = () => {
    const trimmed = serviceDraftRef.current.trim() || serviceDraft.trim()
    if (!trimmed) return
    if (serviceTags.some(tag => tag.toLowerCase() === trimmed.toLowerCase())) {
      clearPendingServiceDraft()
      return
    }
    patchBusiness({ servicesProvided: joinListField([...serviceTags, trimmed]) })
    clearPendingServiceDraft()
  }

  const removeServiceTag = (index: number) => {
    patchBusiness({ servicesProvided: joinListField(serviceTags.filter((_, i) => i !== index)) })
  }

  const updateFaq = (index: number, patch: Partial<FaqEntry>) => {
    setFaqError(null)
    patchBusiness({
      faqs: answers.business.faqs.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)),
    })
  }

  const addFaq = () => {
    if (answers.business.faqs.length >= MAX_FAQ_PAIRS) {
      setFaqError(`You can add up to ${MAX_FAQ_PAIRS} questions. Remove one before adding another.`)
      return
    }
    setFaqError(null)
    patchBusiness({ faqs: [...answers.business.faqs, { question: "", answer: "" }] })
  }

  const addSuggestedFaq = (question: string) => {
    const trimmed = question.trim()
    if (!trimmed) return
    const key = faqQuestionKey(trimmed)
    if (answers.business.faqs.some(entry => faqQuestionKey(entry.question) === key)) {
      setFaqError("That question is already included.")
      return
    }
    if (answers.business.faqs.length >= MAX_FAQ_PAIRS) {
      setFaqError(`You can add up to ${MAX_FAQ_PAIRS} questions. Remove one before adding another.`)
      return
    }
    setFaqError(null)
    patchBusiness({ faqs: [...answers.business.faqs, { question: trimmed, answer: "" }] })
  }

  const removeFaq = (index: number) => {
    setFaqError(null)
    patchBusiness({ faqs: answers.business.faqs.filter((_, i) => i !== index) })
  }

  const selectOutOfHours = (value: typeof OUT_OF_HOURS_OPTIONS[number]["value"] | "custom") => {
    if (value === "custom") {
      setOutOfHoursCustom(true)
      if (matchedOutOfHours) patchHours({ outOfHours: "" })
      return
    }
    setOutOfHoursCustom(false)
    const option = OUT_OF_HOURS_OPTIONS.find(entry => entry.value === value)
    if (option) patchHours({ outOfHours: option.text })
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

  const parked = heldPhase === "expired" || heldPhase === "checking" || lockUntilTeardown
  const heldStatus = heldQuestionnaireDraft()?.statusMessage ?? message

  return (
    <>
    <div
      className="setup-questionnaire"
      inert={parked || undefined}
      aria-hidden={parked || undefined}
    >
      <header className="setup-questionnaire-hero">
        <div className="setup-questionnaire-hero-brand">
          <p className="setup-questionnaire-kicker">{product}</p>
          <h1>{locked ? "Your submitted setup details" : "Personalise your receptionist"}</h1>
        </div>
        <p className="lead">
          {locked
            ? "Review the answers you submitted. Request an amendment if something needs to change."
            : `For ${businessName}. Complete what you can — we'll finish the details with you during your setup consultation.`}
        </p>
        <p className="setup-q-status-pill">{statusCopy()}</p>
      </header>

      <div className="setup-questionnaire-layout">
        <div className="setup-questionnaire-main">
          <PrivacyReassurance />

          <nav className="setup-questionnaire-steps" aria-label="Questionnaire sections">
            <ol>
              {QUESTIONNAIRE_STEPS.map((key, index) => (
                <li key={key} className={key === step ? "is-current" : index < stepIndex ? "is-done" : undefined}>
                  <button type="button" onClick={() => void go(key)} disabled={busy || locked}>
                    <span className="setup-questionnaire-step-index">{index + 1}</span>
                    <span>{QUESTIONNAIRE_STEP_LABELS[key]}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          <p className="setup-questionnaire-save setup-questionnaire-save--panel" role="status" aria-live="polite">
            {questionnaireSaveStatusCopy({ saveState, dirty, message })}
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
          {(saveState === "failed" || saveState === "reauth" || pendingLogin)
            && saveState !== "saving"
            && saveState !== "saved"
            && saveState !== "stale"
            && !busy ? (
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
                  <input
                    id="tradingName"
                    aria-label="Trading name"
                    value={answers.business.tradingName ?? ""}
                    onChange={event => patchBusiness({ tradingName: event.target.value })}
                  />
                </Field>
                <Field id="customerFacingName" label="Name callers should hear" hint="How your receptionist should refer to the business.">
                  <input
                    id="customerFacingName"
                    aria-label="Name callers should hear"
                    value={answers.business.customerFacingName ?? ""}
                    onChange={event => patchBusiness({ customerFacingName: event.target.value })}
                  />
                </Field>
                <Field id="website" label="Website" badge="Optional">
                  <input
                    id="website"
                    aria-label="Website"
                    value={answers.business.website ?? ""}
                    onChange={event => patchBusiness({ website: event.target.value })}
                    placeholder="https://"
                  />
                </Field>
                <Field
                  id="description"
                  label="What does your business do?"
                  hint="A short explanation your receptionist can use when callers ask."
                  example={examples.description}
                >
                  <textarea
                    id="description"
                    aria-label="What does your business do?"
                    rows={4}
                    value={answers.business.description ?? ""}
                    onChange={event => patchBusiness({ description: event.target.value })}
                  />
                  <Unsure path="business.description" uncertainty={uncertainty} onToggle={toggleUnsure} />
                </Field>
                <Field
                  id="servicesProvided"
                  label="What services do you offer?"
                  hint="Add each service as a short tag so your receptionist can mention them clearly."
                  example={examples.services.join(", ")}
                >
                  <div className="setup-q-service-tags" aria-live="polite">
                    {serviceTags.map((tag, index) => (
                      <span key={`${tag}-${index}`} className="setup-q-service-tag">
                        {tag}
                        <button type="button" onClick={() => removeServiceTag(index)} aria-label={`Remove ${tag}`}>
                          Remove
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="setup-q-service-add">
                    <input
                      id="servicesProvided"
                      aria-label="Add a service"
                      value={serviceDraft}
                      onChange={event => {
                        serviceDraftRef.current = event.target.value
                        setServiceDraft(event.target.value)
                      }}
                      onKeyDown={event => {
                        if (event.key === "Enter") {
                          event.preventDefault()
                          addServiceTag()
                        }
                      }}
                      placeholder="e.g. Boiler servicing"
                    />
                    <button type="button" className="portal-button secondary" onClick={addServiceTag}>
                      Add service
                    </button>
                  </div>
                </Field>
                <Field
                  id="areasCovered"
                  label="Where do you provide your services?"
                  example={examples.areas}
                >
                  <textarea
                    id="areasCovered"
                    aria-label="Where do you provide your services?"
                    rows={2}
                    value={answers.business.areasCovered ?? ""}
                    onChange={event => patchBusiness({ areasCovered: event.target.value })}
                  />
                </Field>
                <Field
                  id="servicesNotProvided"
                  label="Are there any jobs you don't take on?"
                  badge="Optional"
                  hint="Helps the receptionist avoid incorrect promises."
                  example={examples.notProvided}
                >
                  <textarea
                    id="servicesNotProvided"
                    aria-label="Are there any jobs you don't take on?"
                    rows={2}
                    value={answers.business.servicesNotProvided ?? ""}
                    onChange={event => patchBusiness({ servicesNotProvided: event.target.value })}
                  />
                </Field>
                <div className="setup-q-field">
                  <div className="setup-q-field-heading">
                    <h3 className="setup-q-subheading">Common questions callers ask</h3>
                    <span className="setup-q-badge">Up to {MAX_FAQ_PAIRS}</span>
                  </div>
                  <p className="setup-q-hint">
                    Add question-and-answer pairs your receptionist should know. You can save unfinished
                    answers and complete them later — only finished pairs are used when we finalise setup.
                  </p>
                  <details className="setup-q-faq-suggestions">
                    <summary>Suggested questions</summary>
                    <p className="setup-q-hint">
                      These are example questions based on your business name — not confirmed facts about
                      your business. Choose one to add it with a blank answer you can fill in.
                    </p>
                    {availableFaqSuggestions.length > 0 ? (
                      <ul className="setup-q-faq-suggestion-list">
                        {availableFaqSuggestions.map(question => (
                          <li key={question}>
                            <button
                              type="button"
                              className="setup-q-faq-suggestion"
                              onClick={() => addSuggestedFaq(question)}
                            >
                              {question}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="setup-q-note">All suggested questions are already in your list.</p>
                    )}
                  </details>
                  <div className="setup-q-faq-list">
                    {answers.business.faqs.map((entry, index) => {
                      const incomplete = !(entry.question.trim() && entry.answer.trim())
                      return (
                        <article key={`faq-${index}`} className="setup-q-faq-card" data-incomplete={incomplete || undefined}>
                          <Field
                            id={`faq-question-${index}`}
                            label={`Question ${index + 1}`}
                            badge={incomplete ? "Incomplete" : undefined}
                            example={index === 0 ? examples.faqQuestion : undefined}
                          >
                            <input
                              id={`faq-question-${index}`}
                              aria-label={`FAQ question ${index + 1}`}
                              value={entry.question}
                              onChange={event => updateFaq(index, { question: event.target.value })}
                            />
                          </Field>
                          <Field
                            id={`faq-answer-${index}`}
                            label="Answer"
                            badge={incomplete ? "Incomplete" : undefined}
                            example={index === 0 ? examples.faqAnswer : undefined}
                          >
                            <textarea
                              id={`faq-answer-${index}`}
                              aria-label={`FAQ answer ${index + 1}`}
                              rows={3}
                              value={entry.answer}
                              onChange={event => updateFaq(index, { answer: event.target.value })}
                            />
                          </Field>
                          <button type="button" className="portal-button secondary" onClick={() => removeFaq(index)}>
                            Remove
                          </button>
                        </article>
                      )
                    })}
                  </div>
                  <button type="button" className="portal-button secondary" onClick={addFaq}>
                    Add question
                  </button>
                  {faqError ? <p className="setup-q-error" role="alert">{faqError}</p> : null}
                </div>
                <Field
                  id="otherKnowledge"
                  label="What else would you like your receptionist to know?"
                  badge="Optional"
                  example={examples.otherKnowledge}
                >
                  <textarea
                    id="otherKnowledge"
                    aria-label="What else would you like your receptionist to know?"
                    rows={3}
                    value={answers.business.otherKnowledge ?? ""}
                    onChange={event => patchBusiness({ otherKnowledge: event.target.value })}
                  />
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
                <Field id="timezone" label="Timezone" hint="Use a real timezone name, for example Europe/London.">
                  <input
                    id="timezone"
                    aria-label="Timezone"
                    value={answers.hours.timezone ?? ""}
                    onChange={event => patchHours({ timezone: event.target.value })}
                  />
                </Field>
                <div className="setup-q-hours">
                  <div className="setup-q-hours-head">
                    <h3>Normal opening hours</h3>
                    <div className="setup-q-hours-actions">
                      <button type="button" className="portal-button secondary" onClick={copyMonday}>
                        Copy Monday to weekdays
                      </button>
                      <button type="button" className="portal-button secondary" onClick={copyMondayToAll}>
                        Copy Monday to all days
                      </button>
                    </div>
                  </div>
                  <p className="setup-q-hint">
                    Missed-call handling by your receptionist is separate from these business opening hours.
                  </p>
                  {hoursSaved ? (
                    <p className="setup-q-note">These opening hours are saved with your answers.</p>
                  ) : (
                    <div className="setup-q-suggested">
                      <p className="setup-q-note">These hours are suggested and are not saved yet. Accept them or edit a day before you submit.</p>
                      <button
                        type="button"
                        className="portal-button"
                        onClick={() => {
                          const next = acceptSuggestedOpeningHours(answers)
                          patchHours({ openingHours: next.hours.openingHours })
                        }}
                      >
                        Use these hours
                      </button>
                    </div>
                  )}
                  <ul className="setup-q-hours-list">
                    {hours.map(entry => (
                      <li key={entry.day} className={entry.closed ? "is-closed" : undefined}>
                        <span className="setup-q-hours-day">{DAY_LABELS[entry.day]}</span>
                        <div className="setup-q-hours-toggle" role="group" aria-label={`${DAY_LABELS[entry.day]} open or closed`}>
                          <button
                            type="button"
                            className={!entry.closed ? "is-active" : undefined}
                            aria-pressed={!entry.closed}
                            onClick={() => setDay(entry.day, {
                              closed: false,
                              opens: entry.opens ?? "09:00",
                              closes: entry.closes ?? "17:30",
                              breaks: entry.breaks ?? [],
                            })}
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            className={entry.closed ? "is-active" : undefined}
                            aria-pressed={entry.closed}
                            onClick={() => setDay(entry.day, {
                              closed: true,
                              opens: null,
                              closes: null,
                              breaks: [],
                            })}
                          >
                            Closed
                          </button>
                        </div>
                        {!entry.closed ? (
                          <>
                            <input
                              aria-label={`${DAY_LABELS[entry.day]} opens`}
                              type="time"
                              value={entry.opens ?? ""}
                              onChange={event => setDay(entry.day, { opens: event.target.value || null })}
                            />
                            <input
                              aria-label={`${DAY_LABELS[entry.day]} closes`}
                              type="time"
                              value={entry.closes ?? ""}
                              onChange={event => setDay(entry.day, { closes: event.target.value || null })}
                            />
                          </>
                        ) : <span className="muted setup-q-hours-closed-label">Closed all day</span>}
                      </li>
                    ))}
                  </ul>
                </div>
                <Field id="exceptionalHours" label="Holiday and exceptional hours">
                  <textarea
                    id="exceptionalHours"
                    aria-label="Holiday and exceptional hours"
                    rows={3}
                    value={answers.hours.exceptionalHours ?? ""}
                    onChange={event => patchHours({ exceptionalHours: event.target.value })}
                  />
                  <Unsure path="hours.exceptionalHours" uncertainty={uncertainty} onToggle={toggleUnsure} />
                </Field>
                <fieldset className="setup-q-fieldset">
                  <legend>What should happen outside opening hours?</legend>
                  <p className="setup-q-hint">
                    Choose a recommended option, or write your own. Missed-call forwarding is set up separately.
                  </p>
                  <div className="setup-q-option-cards">
                    {OUT_OF_HOURS_OPTIONS.map(option => (
                      <label key={option.value} className={`setup-q-option-card${matchedOutOfHours?.value === option.value && !outOfHoursCustom ? " is-selected" : ""}`}>
                        <input
                          type="radio"
                          name="outOfHours"
                          checked={!outOfHoursCustom && matchedOutOfHours?.value === option.value}
                          onChange={() => selectOutOfHours(option.value)}
                        />
                        <span>
                          <strong>{option.label}</strong>
                          <span className="setup-q-choice-hint">{option.text}</span>
                        </span>
                      </label>
                    ))}
                    <label className={`setup-q-option-card${outOfHoursCustom ? " is-selected" : ""}`}>
                      <input
                        type="radio"
                        name="outOfHours"
                        checked={outOfHoursCustom}
                        onChange={() => selectOutOfHours("custom")}
                      />
                      <span>
                        <strong>Write my own instructions</strong>
                        <span className="setup-q-choice-hint">Use this when none of the recommended options fit.</span>
                      </span>
                    </label>
                  </div>
                  {outOfHoursCustom || (!matchedOutOfHours && Boolean(answers.hours.outOfHours)) ? (
                    <Field id="outOfHours" label="Custom out-of-hours instructions">
                      <textarea
                        id="outOfHours"
                        aria-label="Out-of-hours handling"
                        rows={3}
                        value={answers.hours.outOfHours ?? ""}
                        onChange={event => {
                          setOutOfHoursCustom(true)
                          patchHours({ outOfHours: event.target.value })
                        }}
                      />
                    </Field>
                  ) : null}
                </fieldset>
                <Field id="urgentRules" label="Emergency availability">
                  <textarea
                    id="urgentRules"
                    aria-label="Emergency availability"
                    rows={3}
                    value={answers.hours.urgentRules ?? ""}
                    onChange={event => patchHours({ urgentRules: event.target.value })}
                  />
                </Field>
                <Field
                  id="holidayNotes"
                  label="Holiday notes"
                  hint="Optional notes about bank holidays or other closed days. Keep this separate from callback times."
                  badge="Optional"
                >
                  <textarea
                    id="holidayNotes"
                    aria-label="Holiday notes"
                    rows={2}
                    value={answers.hours.holidayNotes ?? ""}
                    onChange={event => patchHours({ holidayNotes: event.target.value })}
                    placeholder="Closed on bank holidays"
                  />
                </Field>
                <Field
                  id="callbackWindows"
                  label="Preferred callback windows"
                  hint="Select days and times. Leave empty if you do not want preferred callback times."
                  badge="Optional"
                >
                  <CallbackWindowsEditor
                    windows={answers.hours.callbackWindows}
                    onChange={callbackWindows => patchHours({ callbackWindows })}
                  />
                  <Unsure path="hours.callbackWindows" uncertainty={uncertainty} onToggle={toggleUnsure} />
                </Field>
              </div>
            ) : null}

            {step === "receptionist" ? (
              <div className="setup-q-grid">
                <fieldset className="setup-q-fieldset">
                  <legend>Preferred voice</legend>
                  <p className="setup-q-hint">No live voice previews here — we will confirm available voices with you.</p>
                  <div className="setup-q-option-cards setup-q-option-cards--voice">
                    {VOICE_OPTIONS.map(option => (
                      <label
                        key={option.value}
                        className={`setup-q-option-card${answers.receptionist.voicePresentation === option.value ? " is-selected" : ""}`}
                      >
                        <input
                          type="radio"
                          name="voice"
                          checked={answers.receptionist.voicePresentation === option.value}
                          onChange={() => patchReceptionist({ voicePresentation: option.value })}
                        />
                        <span>
                          <strong>{option.label}</strong>
                          <span className="setup-q-choice-hint">{option.detail}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  <Unsure path="receptionist.voicePresentation" uncertainty={uncertainty} onToggle={toggleUnsure} />
                </fieldset>
                <Field id="accent" label="Preferred accent" hint="We will only use accents that are available for your language.">
                  <input
                    id="accent"
                    aria-label="Preferred accent"
                    value={answers.receptionist.accent ?? ""}
                    onChange={event => patchReceptionist({ accent: event.target.value })}
                    placeholder="British"
                  />
                  <Unsure path="receptionist.accent" uncertainty={uncertainty} onToggle={toggleUnsure} />
                </Field>
                <Field id="spokenLanguage" label="Primary language" hint="Use a language code such as en-GB.">
                  <input
                    id="spokenLanguage"
                    aria-label="Primary language"
                    value={answers.receptionist.spokenLanguage ?? ""}
                    onChange={event => patchReceptionist({ spokenLanguage: event.target.value })}
                  />
                </Field>
                <Field
                  id="additionalLanguages"
                  label="Additional languages"
                  badge="Optional"
                  hint="Up to four, comma separated (for example fr, es). Duplicates are rejected."
                >
                  <input
                    id="additionalLanguages"
                    aria-label="Additional languages"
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
                  <div className="setup-q-option-cards setup-q-option-cards--personality">
                    {PERSONALITY_OPTIONS.map(option => (
                      <label
                        key={option.value}
                        className={`setup-q-option-card${answers.receptionist.personality === option.value ? " is-selected" : ""}`}
                      >
                        <input
                          type="radio"
                          name="personality"
                          checked={answers.receptionist.personality === option.value}
                          onChange={() => patchReceptionist({ personality: option.value })}
                        />
                        <span>
                          <strong>{option.label}</strong>
                          <span className="setup-q-choice-hint">{option.detail}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Field id="receptionistName" label="Receptionist name" badge="Optional">
                  <input
                    id="receptionistName"
                    aria-label="Receptionist name"
                    value={answers.receptionist.receptionistName ?? ""}
                    onChange={event => patchReceptionist({ receptionistName: event.target.value })}
                  />
                </Field>
                <Field
                  id="greeting"
                  label="Welcome greeting"
                  hint="Suggested greetings can be edited. Examples are guidance only until you choose one."
                  example={examples.greeting}
                >
                  <textarea
                    id="greeting"
                    aria-label="Welcome greeting"
                    rows={3}
                    value={answers.receptionist.greeting ?? ""}
                    onChange={event => patchReceptionist({ greeting: event.target.value })}
                  />
                  <button
                    type="button"
                    className="portal-button secondary"
                    onClick={() => patchReceptionist({ greeting: examples.greeting })}
                  >
                    Use suggested greeting
                  </button>
                </Field>
                <Field id="pronunciationNotes" label="Pronunciation notes" hint="Business names and important terms.">
                  <textarea
                    id="pronunciationNotes"
                    aria-label="Pronunciation notes"
                    rows={3}
                    value={answers.receptionist.pronunciationNotes ?? ""}
                    onChange={event => patchReceptionist({ pronunciationNotes: event.target.value })}
                  />
                </Field>
                <Field id="communicationPreferences" label="Special communication preferences">
                  <textarea
                    id="communicationPreferences"
                    aria-label="Special communication preferences"
                    rows={3}
                    value={answers.receptionist.communicationPreferences ?? ""}
                    onChange={event => patchReceptionist({ communicationPreferences: event.target.value })}
                  />
                </Field>
              </div>
            ) : null}

            {step === "calls" ? (
              <div className="setup-q-grid">
                <p className="setup-q-note">
                  Your receptionist must not make unauthorised promises, confirm appointments, or guarantee callbacks.
                  Do not include passwords, payment card details, or other sensitive credentials.
                </p>
                {CALL_SCENARIOS.map(scenario => {
                  const recommended = CALL_HANDLING_OPTIONS.find(option => option.value === scenario.recommended)
                  return (
                    <fieldset key={scenario.key} className="setup-q-fieldset">
                      <legend>{scenario.label}</legend>
                      <p className="setup-q-hint">
                        Recommended: {recommended?.label}
                        {recommended?.hint ? ` — ${recommended.hint}` : ""}
                      </p>
                      <div className="setup-q-option-cards setup-q-option-cards--calls">
                        {CALL_HANDLING_OPTIONS.map(option => (
                          <label
                            key={option.value}
                            className={`setup-q-option-card${answers.calls[scenario.key as CallScenarioKey] === option.value ? " is-selected" : ""}${option.value === scenario.recommended ? " is-recommended" : ""}`}
                          >
                            <input
                              type="radio"
                              name={scenario.key}
                              checked={answers.calls[scenario.key as CallScenarioKey] === option.value}
                              onChange={() => patchCalls({ [scenario.key]: option.value })}
                            />
                            <span>
                              <strong>{option.label}</strong>
                              <span className="setup-q-choice-hint">{option.hint}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                      <Unsure path={`calls.${scenario.key}`} uncertainty={uncertainty} onToggle={toggleUnsure} />
                    </fieldset>
                  )
                })}
                {showSpecialInstructions ? (
                  <Field
                    id="specialInstructions"
                    label="Extra instructions"
                    hint="Use when a recommended choice needs more detail, or when you chose “Follow the extra instructions below”."
                  >
                    <textarea
                      id="specialInstructions"
                      aria-label="Extra instructions"
                      rows={3}
                      value={answers.calls.specialInstructions ?? ""}
                      onChange={event => patchCalls({ specialInstructions: event.target.value })}
                    />
                  </Field>
                ) : (
                  <p className="setup-q-note">
                    Extra instructions appear when you choose “Follow the extra instructions below” or already have notes saved.
                  </p>
                )}
                <Field
                  id="directContactRules"
                  label="Approved direct contact details"
                  badge="Optional"
                  hint="Only contacts you are happy for the receptionist to share."
                >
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
                      placeholder="Preferred appointment day"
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
                <p className="setup-q-note">
                  Enquiry summaries arrive by email. WhatsApp and SMS are not used. Choosing who should receive them here does not send any messages yet.
                </p>
                <Field
                  id="primaryRecipientName"
                  label="Who should receive enquiry summaries?"
                  hint="We prefill this from your account details where available."
                >
                  <input
                    id="primaryRecipientName"
                    aria-label="Who should receive enquiry summaries?"
                    value={answers.notifications.primaryRecipientName ?? ""}
                    onChange={event => patchNotifications({ primaryRecipientName: event.target.value })}
                  />
                </Field>
                <Field id="primaryRecipientEmail" label="Their email address">
                  <input
                    id="primaryRecipientEmail"
                    aria-label="Their email address"
                    value={answers.notifications.primaryRecipientEmail ?? ""}
                    onChange={event => patchNotifications({ primaryRecipientEmail: event.target.value })}
                  />
                </Field>
                <Field
                  id="additionalEmails"
                  label="Anyone else who should get a copy?"
                  badge="Optional"
                  hint="Up to five extra email addresses. One address per line."
                >
                  <textarea
                    id="additionalEmails"
                    aria-label="Anyone else who should get a copy?"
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
                <Field id="urgentNotification" label="How should we flag urgent enquiries?">
                  <textarea
                    id="urgentNotification"
                    aria-label="How should we flag urgent enquiries?"
                    rows={3}
                    value={answers.notifications.urgentNotification ?? ""}
                    onChange={event => patchNotifications({ urgentNotification: event.target.value })}
                  />
                </Field>
                <Field id="summaryRequirements" label="What should each enquiry summary include?">
                  <textarea
                    id="summaryRequirements"
                    aria-label="What should each enquiry summary include?"
                    rows={3}
                    value={answers.notifications.summaryRequirements ?? ""}
                    onChange={event => patchNotifications({ summaryRequirements: event.target.value })}
                  />
                </Field>
              </div>
            ) : null}

            {step === "review" ? (
              <div className="setup-q-review">
                {locked ? (
                  <p className="lead" role="status">
                    These answers are read-only. Request an amendment if something needs to change.
                  </p>
                ) : (
                  <p className="lead">
                    Check your answers below. You can return to any section to edit. Submission is for your setup
                    consultation — it does not finalise configuration or turn the receptionist on.
                  </p>
                )}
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
                        {locked ? null : (
                          <button type="button" className="portal-button secondary" onClick={() => void go(section.step)}>
                            Edit {section.label}
                          </button>
                        )}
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
                  {locked
                    ? "These submitted answers stay on record. Request an amendment if something needs to change."
                    : "Thank you. We'll review your answers with you during your setup consultation and finalise how your receptionist should work before preparing it for your business."}
                </p>
              </div>
            ) : null}
          </section>

          <div className="setup-questionnaire-footer">
            <div className="setup-centre-actions">
              {locked ? (
                <button type="button" className="portal-button secondary" onClick={() => setAmending(true)}>
                  Request an amendment
                </button>
              ) : (
                <>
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
                    <button type="button" className="portal-button" disabled={status === "submitted" && !dirty} onClick={() => void submit()}>
                      {status === "submitted" ? "Submit amendment" : "Submit for review"}
                    </button>
                  )}
                  <button type="button" className="portal-button secondary" onClick={() => void saveAndExit()}>
                    Save and exit
                  </button>
                </>
              )}
            </div>
            {wideHelp ? null : (
              <MobileHelpDetails>
                {renderAssistance("mobile")}
              </MobileHelpDetails>
            )}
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

        {wideHelp ? (
          <HelpRail>
            {renderAssistance("rail")}
          </HelpRail>
        ) : null}
      </div>
    </div>
    {parked && typeof document !== "undefined"
      ? createPortal(
        <QuestionnaireExpiredRecovery
          busy={busy}
          verifying={heldStatus === "Checking your sign-in."}
          status={heldStatus}
          onReauthenticate={openReauthentication}
          onRetry={() => void retrySave()}
          onAbandon={abandonExpiredDraft}
        />,
        document.body,
      )
      : null}
    </>
  )
}

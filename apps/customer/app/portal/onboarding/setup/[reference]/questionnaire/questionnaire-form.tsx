"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import {
  SETUP_CONTACT_SUPPORT_HREF,
} from "@/lib/portal/onboarding/setup-centre"
import {
  QUESTIONNAIRE_STEP_LABELS,
  QUESTIONNAIRE_STEPS,
  defaultWeeklyHours,
  questionnaireProgress,
  type OpeningHourDay,
  type QuestionnaireAnswers,
  type QuestionnairePrepopulate,
  type QuestionnaireStep,
  type QuestionnaireUncertainty,
} from "@/lib/portal/onboarding/questionnaire-types"

type SaveState = "idle" | "saving" | "saved" | "failed" | "stale"

const DAY_LABELS: Record<OpeningHourDay["day"], string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
}

const ENQUIRY_OPTIONS = [
  "Caller name",
  "Telephone number",
  "Email address",
  "Reason for calling",
  "Service required",
  "Address or postcode",
  "Urgency",
  "Preferred callback time",
]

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

export function QuestionnaireForm({
  reference,
  businessName,
  product,
  prepopulate,
  initialAnswers,
  initialUncertainty,
  initialStep,
  recordVersion,
  draftStatus,
  submittedAt,
}: {
  reference: string
  businessName: string
  product: "Telloya" | "Complete"
  prepopulate: QuestionnairePrepopulate
  initialAnswers: QuestionnaireAnswers
  initialUncertainty: QuestionnaireUncertainty
  initialStep: QuestionnaireStep
  recordVersion: number
  draftStatus: "none" | "draft" | "submitted"
  submittedAt: string | null
}) {
  const router = useRouter()
  const [step, setStep] = useState<QuestionnaireStep>(initialStep)
  const [answers, setAnswers] = useState(initialAnswers)
  const [uncertainty, setUncertainty] = useState(initialUncertainty)
  const [version, setVersion] = useState(recordVersion)
  const [saveState, setSaveState] = useState<SaveState>("idle")
  const [message, setMessage] = useState<string | null>(
    submittedAt || draftStatus === "submitted"
      ? "Submitted for review. You can still edit and save again before your consultation."
      : null,
  )
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const hours = answers.hours.openingHours ?? defaultWeeklyHours()
  const progress = questionnaireProgress(answers, uncertainty)
  const stepIndex = QUESTIONNAIRE_STEPS.indexOf(step)

  const markDirty = () => {
    setDirty(true)
    setSaveState("idle")
  }
  const patchBusiness = (patch: Partial<QuestionnaireAnswers["business"]>) => {
    markDirty()
    setAnswers(current => ({ ...current, business: { ...current.business, ...patch } }))
  }
  const patchHours = (patch: Partial<QuestionnaireAnswers["hours"]>) => {
    markDirty()
    setAnswers(current => ({ ...current, hours: { ...current.hours, ...patch } }))
  }
  const patchReceptionist = (patch: Partial<QuestionnaireAnswers["receptionist"]>) => {
    markDirty()
    setAnswers(current => ({ ...current, receptionist: { ...current.receptionist, ...patch } }))
  }
  const patchCalls = (patch: Partial<QuestionnaireAnswers["calls"]>) => {
    markDirty()
    setAnswers(current => ({ ...current, calls: { ...current.calls, ...patch } }))
  }
  const patchNotifications = (patch: Partial<QuestionnaireAnswers["notifications"]>) => {
    markDirty()
    setAnswers(current => ({ ...current, notifications: { ...current.notifications, ...patch } }))
  }
  const toggleUnsure = (path: string) => {
    markDirty()
    setUncertainty(current => {
      const next = { ...current }
      if (next[path]) delete next[path]
      else next[path] = true
      return next
    })
  }

  async function persist(operation: "save" | "submit", nextStep: QuestionnaireStep) {
    setBusy(true)
    setSaveState("saving")
    setMessage(null)
    try {
      const response = await fetch("/api/portal/onboarding/setup/questionnaire", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          selector: reference,
          operation,
          expectedVersion: version,
          currentStep: nextStep,
          answers,
          uncertainty,
          locationOverrides: [],
        }),
      })
      const body = await response.json().catch(() => ({})) as Record<string, unknown>
      if (response.status === 401) {
        router.push(`/login?next=${encodeURIComponent(`/portal/onboarding/setup/${reference}/questionnaire`)}`)
        return false
      }
      if (response.status === 409) {
        setSaveState("stale")
        setMessage(typeof body.message === "string" ? body.message : "This page is out of date.")
        return false
      }
      if (!response.ok) {
        setSaveState("failed")
        setMessage(typeof body.message === "string" ? body.message : "We couldn't save your answers.")
        return false
      }
      setDirty(false)
      if (typeof body.recordVersion === "number") setVersion(body.recordVersion)
      setSaveState("saved")
      setMessage(typeof body.message === "string" ? body.message : "Saved.")
      return true
    } catch {
      setSaveState("failed")
      setMessage("We couldn't save your answers. Please try again.")
      return false
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!dirty) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      void persist("save", step)
    }, 1200)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
    // Persist is intentionally recreated with answers/version; debounce uses the latest effect closure.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- autosave should follow answer edits, not function identity
  }, [answers, uncertainty, step, dirty, version, reference])

  const go = async (next: QuestionnaireStep) => {
    const ok = dirty || version === 0 ? await persist("save", next) : true
    if (!ok) return
    setStep(next)
  }

  const saveAndExit = async () => {
    const ok = await persist("save", step)
    if (!ok) return
    router.push("/portal/onboarding/setup")
    router.refresh()
  }

  const help = async () => {
    const ok = await persist("save", step)
    if (!ok) {
      setMessage("We couldn't save your answers before opening help. Please try again so nothing is lost.")
      return
    }
    window.location.href = SETUP_CONTACT_SUPPORT_HREF
  }

  const submit = async () => {
    const ok = await persist("submit", "review")
    if (!ok) return
    setStep("review")
    router.refresh()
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
    patchCalls({
      enquiryDetails: current.includes(label)
        ? current.filter(item => item !== label)
        : current.length >= 8
          ? current
          : [...current, label],
    })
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
        {saveState === "idle" && dirty ? "Unsaved changes" : null}
        {message ? ` — ${message}` : null}
      </p>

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
            <Field id="faqs" label="Common questions and approved answers" hint="One question per line as Question — Answer. Up to 12 pairs after saving.">
              <textarea
                id="faqs" aria-label="Common questions and approved answers"
                rows={5}
                value={answers.business.faqs.map(entry => `${entry.question} — ${entry.answer}`).join("\n")}
                onChange={event => {
                  const faqs = event.target.value.split("\n").map(line => {
                    const [question, ...rest] = line.split("—")
                    return { question: (question ?? "").trim(), answer: rest.join("—").trim() }
                  }).filter(entry => entry.question && entry.answer).slice(0, 12)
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
            <Field id="additionalLanguages" label="Additional languages" hint="Optional. Up to four, comma separated (for example fr, es).">
              <input
                id="additionalLanguages" aria-label="Additional languages"
                value={answers.receptionist.additionalLanguages.join(", ")}
                onChange={event => patchReceptionist({
                  additionalLanguages: event.target.value.split(",").map(item => item.trim()).filter(Boolean).slice(0, 4),
                })}
              />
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
            {([
              ["newEnquiries", "New enquiries"],
              ["existingCustomers", "Existing customer calls"],
              ["urgentEnquiries", "Urgent enquiries"],
              ["callbackRequests", "Callback requests"],
              ["complaints", "Complaints"],
              ["salesUnwanted", "Sales or unwanted calls"],
              ["unanswerable", "Questions the receptionist cannot answer"],
              ["escalation", "Escalation and direct contact"],
              ["specialInstructions", "Special instructions"],
              ["directContactRules", "When to share a direct contact number"],
            ] as const).map(([key, label]) => (
              <Field key={key} id={key} label={label}>
                <textarea
                  id={key}
                  aria-label={label}
                  rows={2}
                  value={answers.calls[key] ?? ""}
                  onChange={event => patchCalls({ [key]: event.target.value })}
                />
              </Field>
            ))}
            <fieldset className="setup-q-fieldset">
              <legend>Details to capture (choose up to 8)</legend>
              <p className="setup-q-hint">Limits match the enquiry details already supported for Telloya.</p>
              <div className="setup-q-chips">
                {ENQUIRY_OPTIONS.map(option => (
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
              hint="Optional. New addresses are stored as preferences only — unverified recipients will not receive real customer data in this phase."
            >
              <textarea
                id="additionalEmails" aria-label="Additional recipients"
                rows={2}
                value={answers.notifications.additionalEmails.join("\n")}
                onChange={event => patchNotifications({
                  additionalEmails: event.target.value.split("\n").map(item => item.trim()).filter(Boolean).slice(0, 5),
                })}
              />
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
                <dt>Completed sections</dt>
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
            </dl>
            <ul className="setup-q-review-sections">
              {QUESTIONNAIRE_STEPS.filter(key => key !== "review").map(key => (
                <li key={key}>
                  <button type="button" className="portal-button secondary" onClick={() => void go(key)}>
                    Edit {QUESTIONNAIRE_STEP_LABELS[key]}
                  </button>
                </li>
              ))}
            </ul>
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
            <button type="button" className="portal-button secondary" disabled={busy} onClick={() => void go(QUESTIONNAIRE_STEPS[stepIndex - 1]!)}>
              Back
            </button>
          ) : null}
          {step !== "review" ? (
            <button type="button" className="portal-button" disabled={busy} onClick={() => void go(QUESTIONNAIRE_STEPS[stepIndex + 1]!)}>
              Save and continue
            </button>
          ) : (
            <button type="button" className="portal-button" disabled={busy} onClick={() => void submit()}>
              Submit for review
            </button>
          )}
          <button type="button" className="portal-button secondary" disabled={busy} onClick={() => void saveAndExit()}>
            Save and exit
          </button>
          <button type="button" className="portal-button secondary" disabled={busy} onClick={() => void help()}>
            Help me set up
          </button>
        </div>
        <p className="setup-centre-actions-note muted">
          Need a little help? Complete as much as you can, and our setup team will help you with the remaining questions.
          Help opens our contact page after your answers are saved. It does not book an appointment.
        </p>
        <p><a href="/portal/onboarding/setup">Back to Setup Centre</a></p>
      </div>
    </div>
  )
}

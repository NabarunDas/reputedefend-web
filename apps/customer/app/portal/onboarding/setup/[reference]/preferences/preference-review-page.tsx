"use client"

import { useState } from "react"
import Image from "next/image"
import { callHandlingLabel } from "@/lib/portal/onboarding/questionnaire-call-options"
import { formatCallbackWindows } from "@/lib/portal/onboarding/callback-windows"
import {
  approvedFaqEntries,
  type FaqEntry,
  type OpeningHourDay,
  type QuestionnaireAnswers,
  type QuestionnaireLocationOverride,
} from "@/lib/portal/onboarding/questionnaire-types"
import { PERSONALITY_OPTIONS, VOICE_OPTIONS } from "@/lib/portal/onboarding/questionnaire-ux"
import type {
  PreferenceChangeRequestView,
  PreferenceCustomerState,
  PreferenceReviewSnapshot,
} from "@/lib/portal/onboarding/preference-review-types"
import { marketingOrigin } from "@/lib/brand"

const WEEKDAYS: Record<OpeningHourDay["day"], string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
}

function displayCall(value: string | null): string | null {
  if (!value) return null
  return callHandlingLabel(value) ?? value
}

function displayVoice(value: string | null): string | null {
  if (!value) return null
  return VOICE_OPTIONS.find(option => option.value === value)?.label ?? value
}

function displayPersonality(value: string | null): string | null {
  if (!value) return null
  return PERSONALITY_OPTIONS.find(option => option.value === value)?.label ?? value
}

function formatOpeningHours(days: OpeningHourDay[] | null): string | null {
  if (!days || days.length === 0) return null
  return days.map(day => {
    const label = WEEKDAYS[day.day] ?? day.day
    if (day.closed) return `${label}: closed`
    if (day.opens && day.closes) return `${label}: ${day.opens}–${day.closes}`
    return `${label}: hours still to confirm`
  }).join("\n")
}

function heroCopy(state: PreferenceCustomerState): { title: string; lead: string } {
  if (state === "preparing") {
    return {
      title: "Your AI receptionist is being prepared",
      lead: "Your setup team is bringing together your business information and agreed preferences. This page will open for your review when they are ready.",
    }
  }
  if (state === "change_requested") {
    return {
      title: "We've received your change request",
      lead: "The current review is preserved until a revised version is ready. This does not change your questionnaire answers or turn the receptionist on.",
    }
  }
  if (state === "confirmed" || state === "preparing_receptionist") {
    return {
      title: "Your receptionist preferences are confirmed",
      lead: "Thank you. Technical setup comes next. Your receptionist is not answering calls yet, and no telephone number has been allocated.",
    }
  }
  if (state === "none") {
    return {
      title: "Your AI receptionist, ready for your review",
      lead: "Final receptionist preferences are prepared after your setup consultation. Nothing here confirms a live receptionist or takes a further payment.",
    }
  }
  return {
    title: "Your AI receptionist, ready for your review",
    lead: "Your receptionist is taking shape. We've brought together your business information and agreed preferences. Please review the details below so we can prepare your receptionist for the next stage.",
  }
}

function FaqList({ entries }: { entries: FaqEntry[] }) {
  const approved = approvedFaqEntries(entries)
  if (approved.length === 0) {
    return <p className="muted">No approved FAQ pairs are included yet. Incomplete draft questions stay out of configuration.</p>
  }
  return (
    <div className="setup-pref-faqs">
      {approved.map(entry => (
        <details key={`${entry.question}:${entry.answer}`}>
          <summary>{entry.question}</summary>
          <p>{entry.answer}</p>
        </details>
      ))}
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="setup-pref-card">
      <h2>{title}</h2>
      {children}
    </section>
  )
}

function Facts({ items }: { items: { label: string; value: string | null }[] }) {
  const visible = items.filter(item => item.value && item.value.trim().length > 0)
  if (visible.length === 0) return <p className="muted">Nothing recorded in this section yet.</p>
  return (
    <dl className="setup-pref-facts">
      {visible.map(item => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Summaries({
  answers,
  locationOverrides,
}: {
  answers: QuestionnaireAnswers
  locationOverrides: QuestionnaireLocationOverride[]
}) {
  return (
    <>
      <Section title="Business identity and locations">
        <Facts items={[
          { label: "Trading name", value: answers.business.tradingName },
          { label: "Name callers should hear", value: answers.business.customerFacingName },
          { label: "Website", value: answers.business.website },
          { label: "Description", value: answers.business.description },
          { label: "Services offered", value: answers.business.servicesProvided },
          { label: "Areas covered", value: answers.business.areasCovered },
          { label: "Services not offered", value: answers.business.servicesNotProvided },
          { label: "Other knowledge", value: answers.business.otherKnowledge },
        ]} />
      </Section>
      <Section title="Opening hours and holidays">
        <Facts items={[
          { label: "Timezone", value: answers.hours.timezone },
          { label: "Opening hours", value: formatOpeningHours(answers.hours.openingHours) },
          { label: "Holiday and exceptional hours", value: answers.hours.exceptionalHours },
          { label: "Holiday notes", value: answers.hours.holidayNotes },
          { label: "Preferred callback windows", value: formatCallbackWindows(answers.hours.callbackWindows) },
          { label: "Out-of-hours handling", value: answers.hours.outOfHours },
          { label: "Emergency availability", value: answers.hours.urgentRules },
        ]} />
      </Section>
      <Section title="Receptionist name, voice and greeting">
        <Facts items={[
          { label: "Receptionist name", value: answers.receptionist.receptionistName },
          { label: "Preferred voice", value: displayVoice(answers.receptionist.voicePresentation) },
          { label: "Accent", value: answers.receptionist.accent },
          { label: "Primary language", value: answers.receptionist.spokenLanguage },
          { label: "Additional languages", value: answers.receptionist.additionalLanguages.join(", ") || null },
          { label: "Personality", value: displayPersonality(answers.receptionist.personality) },
          { label: "Greeting", value: answers.receptionist.greeting },
          { label: "Pronunciation notes", value: answers.receptionist.pronunciationNotes },
        ]} />
      </Section>
      <Section title="Call handling and escalation">
        <Facts items={[
          { label: "New enquiries", value: displayCall(answers.calls.newEnquiries) },
          { label: "Existing customers", value: displayCall(answers.calls.existingCustomers) },
          { label: "Urgent enquiries", value: displayCall(answers.calls.urgentEnquiries) },
          { label: "Callback requests", value: displayCall(answers.calls.callbackRequests) },
          { label: "Complaints", value: displayCall(answers.calls.complaints) },
          { label: "Sales or unwanted calls", value: displayCall(answers.calls.salesUnwanted) },
          { label: "Unanswerable questions", value: displayCall(answers.calls.unanswerable) },
          { label: "Escalation", value: displayCall(answers.calls.escalation) },
          { label: "Details to collect", value: answers.calls.enquiryDetails.join(", ") || null },
          { label: "Special instructions", value: answers.calls.specialInstructions },
        ]} />
      </Section>
      <Section title="Frequently asked questions">
        <FaqList entries={answers.business.faqs} />
      </Section>
      <Section title="Notifications">
        <Facts items={[
          { label: "Primary recipient", value: answers.notifications.primaryRecipientName },
          { label: "Email", value: answers.notifications.primaryRecipientEmail },
          { label: "Additional emails", value: answers.notifications.additionalEmails.join(", ") || null },
          { label: "Urgent notifications", value: answers.notifications.urgentNotification },
          { label: "Summaries", value: answers.notifications.summaryRequirements },
        ]} />
      </Section>
      {locationOverrides.length > 0 ? (
        <Section title="Location-specific differences">
          {locationOverrides.map(override => (
            <article key={override.locationId} className="setup-pref-location">
              <h3>{override.locationName}</h3>
              {override.hours?.timezone ? <p>Timezone: {override.hours.timezone}</p> : null}
              {override.hours?.holidayNotes ? <p>Holiday notes: {override.hours.holidayNotes}</p> : null}
              {override.hours?.callbackWindows?.length ? <p>Preferred callback windows: {formatCallbackWindows(override.hours.callbackWindows)}</p> : null}
              {override.hours?.exceptionalHours ? <p>Holiday and exceptional hours: {override.hours.exceptionalHours}</p> : null}
              {override.calls?.specialInstructions ? <p>{override.calls.specialInstructions}</p> : null}
            </article>
          ))}
        </Section>
      ) : null}
    </>
  )
}

export function PreferenceReviewPage({
  reference,
  businessName,
  product,
  customerState,
  review,
  openChangeRequest,
}: {
  reference: string
  businessName: string
  product: "Telloya" | "Complete"
  customerState: PreferenceCustomerState
  review: PreferenceReviewSnapshot | null
  openChangeRequest: PreferenceChangeRequestView | null
}) {
  const [notes, setNotes] = useState("")
  const [requesting, setRequesting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [state, setState] = useState(customerState)

  async function submit(operation: "confirm" | "request_changes") {
    if (!review || review.status !== "ready_for_review") return
    if (operation === "request_changes" && notes.trim().length === 0) {
      setMessage("Please describe what needs adjusting.")
      return
    }
    setBusy(true)
    setMessage(null)
    try {
      const response = await fetch("/api/portal/onboarding/setup/preferences", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          selector: reference,
          operation,
          expectedReviewVersion: review.reviewVersion,
          notes: operation === "request_changes" ? notes.trim() : undefined,
        }),
      })
      const body = await response.json().catch(() => null) as { message?: string } | null
      if (!response.ok) {
        setMessage(body?.message ?? "We couldn't save that just now.")
        return
      }
      setState(operation === "confirm" ? "preparing_receptionist" : "change_requested")
      setRequesting(false)
      setMessage(body?.message ?? null)
    } catch {
      setMessage("We couldn't save that just now.")
    } finally {
      setBusy(false)
    }
  }

  const confirmed = state === "confirmed" || state === "preparing_receptionist"
  const ready = state === "ready_for_review" && review?.status === "ready_for_review" && review.answers
  const hero = heroCopy(state)

  return (
    <div className="setup-pref">
      <header className="setup-pref-hero">
        <div className="setup-pref-hero-glow" aria-hidden="true" />
        <Image
          className="setup-pref-lockup"
          src="/brand/telloya-connected-t-lockup.webp"
          alt="Telloya"
          width={360}
          height={120}
          sizes="(max-width: 640px) 70vw, 192px"
          priority
        />
        <p className="setup-pref-kicker">{product} · {businessName}</p>
        <h1>{hero.title}</h1>
        <p className="lead">{hero.lead}</p>
      </header>

      {state === "none" ? (
        <section className="setup-pref-card">
          <h2>Not ready for review yet</h2>
          <p>Final receptionist preferences are prepared after your setup consultation. Nothing here confirms a live receptionist or takes a further payment.</p>
        </section>
      ) : null}

      {state === "preparing" ? (
        <section className="setup-pref-card">
          <h2>Preferences being prepared</h2>
          <p>Your setup team is preparing the proposed receptionist preferences. This page will open for your review when they are ready. Your receptionist is not operational yet.</p>
        </section>
      ) : null}

      {state === "change_requested" ? (
        <section className="setup-pref-card">
          <h2>Changes requested</h2>
          <p>We have your notes. The current review is preserved until a revised version is ready. This does not change your questionnaire answers.</p>
          {openChangeRequest ? <p className="muted">You asked: {openChangeRequest.notes}</p> : null}
        </section>
      ) : null}

      {confirmed ? (
        <section className="setup-pref-confirm" aria-live="polite">
          <p className="setup-pref-kicker">Preferences confirmed</p>
          <h2>Thank you — technical setup comes next</h2>
          <p>
            We have your confirmed receptionist preferences. The team will now prepare the technical configuration.
            This does not mean your receptionist is answering calls, and no telephone number has been allocated yet.
          </p>
        </section>
      ) : null}

      {review?.answers && (ready || state === "change_requested" || confirmed) ? (
        <Summaries answers={review.answers} locationOverrides={review.locationOverrides} />
      ) : null}

      {review?.outstandingInformation ? (
        <Section title="Outstanding or uncertain information">
          <p>{review.outstandingInformation}</p>
        </Section>
      ) : null}

      {ready ? (
        <section className="setup-pref-actions">
          <p className="muted">Confirming does not take a further payment or make the receptionist live.</p>
          <div className="setup-pref-buttons">
            <button type="button" className="portal-button" disabled={busy} onClick={() => submit("confirm")}>
              Confirm my receptionist preferences
            </button>
            <button type="button" className="portal-button-secondary" disabled={busy} onClick={() => setRequesting(true)}>
              Request changes
            </button>
          </div>
          {requesting ? (
            <form className="setup-pref-change" onSubmit={event => { event.preventDefault(); void submit("request_changes") }}>
              <label htmlFor="preference-change-notes">What needs adjusting?</label>
              <textarea
                id="preference-change-notes"
                value={notes}
                onChange={event => setNotes(event.target.value)}
                maxLength={4000}
                rows={5}
                required
              />
              <button type="submit" className="portal-button" disabled={busy}>Send change request</button>
            </form>
          ) : null}
        </section>
      ) : null}

      {message ? <p role="status" className="setup-pref-status">{message}</p> : null}

      <aside className="setup-q-privacy" aria-labelledby="setup-pref-privacy-heading">
        <h3 id="setup-pref-privacy-heading">Your business. Your information.</h3>
        <p>
          Your answers are used to personalise and operate your AI receptionist.
          How we handle personal information — including processing by service providers — is
          described in our{" "}
          <a href={`${marketingOrigin}/privacy`} rel="noopener noreferrer" target="_blank">privacy notice</a>.
        </p>
      </aside>
      <p><a href="/portal/onboarding/setup">Back to Setup Centre</a></p>
    </div>
  )
}

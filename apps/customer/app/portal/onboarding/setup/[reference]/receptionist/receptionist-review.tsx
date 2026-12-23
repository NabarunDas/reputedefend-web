"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import type { ReceptionistReviewLocation } from "@/lib/portal/onboarding/receptionist-review"
import { receptionistAcceptedNextStep, type ReceptionistConnectionMethod } from "@/lib/portal/onboarding/receptionist-review-copy"

const examples = [
  "Please use a shorter greeting.",
  "Please change the hours we quote to callers.",
  "Please ask for the job address before taking a message.",
]

const promisedReturn = /\b(will call|we will call|we'll call|call you back|calls you back|callback on the next|next working day)\b/i

function promisesReturnCall(value: string | null | undefined) {
  return typeof value === "string" && promisedReturn.test(value)
}

export function ReceptionistReviewForm({
  reference,
  businessName,
  locations,
  connectionMethod = "unknown",
}: {
  reference: string
  businessName: string
  locations: readonly ReceptionistReviewLocation[]
  connectionMethod?: ReceptionistConnectionMethod
}) {
  const open = locations.filter(location => location.acceptanceStatus === "awaiting" && location.demonstrationStatus === "approval_requested")
  const [locationId, setLocationId] = useState(open[0]?.locationId ?? locations[0]?.locationId ?? "")
  const place = locations.find(location => location.locationId === locationId) ?? locations[0]
  const router = useRouter()
  const [comment, setComment] = useState("")
  const [changesOpen, setChangesOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [key, setKey] = useState(() => crypto.randomUUID())
  if (!place) {
    return (
      <section className="rx-review" aria-labelledby="rx-waiting-heading">
        <section className="ty-hero rx-hero" aria-labelledby="rx-waiting-heading">
          <div>
            <p className="ty-eyebrow">Meet your AI receptionist</p>
            <h2 id="rx-waiting-heading">We&apos;re preparing your receptionist</h2>
            <p>{businessName}</p>
            <p className="rx-status">Our team is configuring and testing your receptionist. You&apos;ll be able to review it once these checks are complete. It is not answering live calls.</p>
          </div>
          <div className="rx-hero-side">
            <p className="ty-pill">Not live yet</p>
          </div>
        </section>
      </section>
    )
  }
  const canDecide = place.acceptanceStatus === "awaiting"
    && place.demonstrationStatus === "approval_requested"
    && place.internalQa === "passed"
    && (place.provisionState == null || place.provisionState === "AWAITING_CONFIRMATION")
    && Boolean(place.snapshotAttestationId)
    && typeof place.approvalCycleSeq === "number"
    && place.approvalCycleSeq > 0
  const snapshotReady = place.snapshot?.complete === true
  const name = place.receptionistName ?? "Your receptionist"

  async function send(decision: "accepted" | "changes_requested") {
    setPending(true)
    setMessage(null)
    try {
      const response = await fetch("/api/portal/onboarding/setup/receptionist", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({
          reference,
          locationId: place.locationId,
          configurationVersion: place.configurationVersion,
          snapshotAttestationId: place.snapshotAttestationId,
          approvalCycleSeq: place.approvalCycleSeq,
          decision,
          ...(comment.trim() ? { comment: comment.trim() } : {}),
        }),
      })
      const payload = await response.json().catch(() => null) as { message?: string } | null
      setMessage(typeof payload?.message === "string" ? payload.message : "We couldn't save that just now. Please try again shortly.")
      if (response.ok) {
        setKey(crypto.randomUUID())
        router.refresh()
      } else if (response.status !== 408 && response.status !== 429 && response.status < 500) {
        setKey(crypto.randomUUID())
      }
    } catch {
      setMessage("We couldn't save that just now. Please try again shortly.")
    } finally {
      setPending(false)
    }
  }

  return (
    <form className="rx-review" onSubmit={event => event.preventDefault()}>
      <section className="ty-hero rx-hero" aria-labelledby="rx-heading">
        <div>
          <p className="ty-eyebrow">Meet your AI receptionist</p>
          <h2 id="rx-heading">{name}</h2>
          <p>{businessName}{canDecide ? (locations.length === 1 ? " · Ready for your approval" : ` · ${place.locationName}`) : ` · ${place.locationName}`}</p>
          <p className="rx-status">
            {place.acceptanceStatus === "accepted"
              ? "Approved by you. Not answering live calls."
              : place.acceptanceStatus === "changes_requested"
                ? "Changes requested. Not answering calls."
                : place.internalQa === "passed"
                  ? "Prepared for your review. Not answering calls."
                  : "Still being prepared. Not answering calls."}
          </p>
        </div>
        <div className="rx-hero-side">
          <p className="ty-pill">Not live yet</p>
        </div>
      </section>

      {locations.length > 1 ? (
        <label className="rx-location">Location
          <select value={place.locationId} onChange={event => { setLocationId(event.target.value); setComment(""); setMessage(null); setKey(crypto.randomUUID()) }}>
            {locations.map(location => <option key={location.locationId} value={location.locationId}>{location.locationName}</option>)}
          </select>
        </label>
      ) : null}

      {place.snapshot ? (
        <div className="rx-panels">
          <section className="rx-panel" aria-labelledby="rx-voice">
            <h3 id="rx-voice">Voice & greeting</h3>
            <blockquote className="rx-greeting">{place.snapshot.greeting ?? "Greeting not published with this version."}</blockquote>
            <dl className="rx-grid">
              <div><dt>Voice</dt><dd>{[place.snapshot.voice, place.snapshot.recordedVoice].filter(Boolean).join(" · ") || "Not published with this version."}</dd></div>
              <div><dt>Personality</dt><dd>{place.snapshot.personality ?? "Not published with this version."}</dd></div>
              <div><dt>Language</dt><dd>{place.snapshot.language ?? "Not published with this version."}</dd></div>
              <div><dt>Accent</dt><dd>{place.snapshot.accent ?? "Not published with this version."}</dd></div>
            </dl>
          </section>
          <section className="rx-panel" aria-labelledby="rx-knowledge">
            <h3 id="rx-knowledge">Business knowledge</h3>
            <p><strong>Hours.</strong> {place.snapshot.hours ?? place.snapshot.hoursNote ?? "Not published with this version."}</p>
            <p><strong>Services.</strong> {place.snapshot.services.length ? place.snapshot.services.join(", ") : place.snapshot.missing.includes("services") ? "Not published with this version." : "None published for this version."}</p>
            {place.snapshot.faqs.length ? (
              <div className="rx-faqs">
                {place.snapshot.faqs.map(faq => (
                  <details key={faq.question}>
                    <summary>{faq.question}</summary>
                    <p>{faq.answer}</p>
                  </details>
                ))}
              </div>
            ) : <p>{place.snapshot.missing.includes("faqs") ? "Approved answers are not published with this version." : "No approved answers were published for this version."}</p>}
          </section>
          <section className="rx-panel" aria-labelledby="rx-collected">
            <h3 id="rx-collected">Information collected</h3>
            {place.snapshot.callerFields.length ? (
              <ul className="rx-ticks">
                {place.snapshot.callerFields.map(field => <li key={field}>{field}</li>)}
              </ul>
            ) : <p>Caller details are not published with this version.</p>}
          </section>
          <section className="rx-panel" aria-labelledby="rx-handling">
            <h3 id="rx-handling">Call handling & updates</h3>
            <p><strong>Out of hours.</strong> {place.snapshot.outOfHours ?? "Not published with this version."}</p>
            <p><strong>Urgent calls.</strong> {place.snapshot.urgent ?? "Not published with this version."}</p>
            <p><strong>Messages.</strong> {place.snapshot.callback ?? "Not published with this version."}</p>
            {promisesReturnCall(place.snapshot.outOfHours) || promisesReturnCall(place.snapshot.callback) || promisesReturnCall(place.snapshot.urgent) ? (
              <p className="rx-conflict" role="status">This wording promises a return call. Approval does not make that a guarantee. Ask the setup team to review it if that is not what you agreed.</p>
            ) : null}
            <p><strong>Handling.</strong> {place.snapshot.handling ?? "Not published with this version."}</p>
            <p><strong>Notifications.</strong> {place.snapshot.notifications ?? "Not published with this version."}</p>
          </section>
          {place.snapshot.complete ? null : <p className="rx-missing" role="status">Some details are missing from this version. Approval stays closed until they are published.</p>}
        </div>
      ) : (
        <p className="rx-missing" role="status">Some receptionist details are not on this review yet. Approval stays closed until they are published.</p>
      )}

      {place.acceptanceStatus === "accepted" ? (
        <p role="status">{receptionistAcceptedNextStep(connectionMethod)}</p>
      ) : null}
      {place.acceptanceStatus === "changes_requested" ? <p role="status">Your feedback is with the setup team. {place.acceptanceComment}</p> : null}
      {place.acceptanceStatus === "awaiting" && !canDecide ? <p role="status">This receptionist is still being prepared for your review. It is not answering calls.</p> : null}

      {canDecide ? (
        <section className="rx-decision" aria-label="Your decision">
          <h3>Happy with {name}?</h3>
          <p>Approve the agreed setup. Approval does not turn the receptionist on.</p>
          <div className="rx-actions">
            <button type="button" className="rx-secondary" disabled={pending} onClick={() => setChangesOpen(true)}>Request changes</button>
            <button type="button" className="rx-primary" disabled={pending || !snapshotReady} onClick={() => void send("accepted")}>Approve receptionist</button>
          </div>
          {changesOpen ? (
            <div className="rx-changes">
              <label>What would you like changed?
                <textarea value={comment} maxLength={2000} onChange={event => setComment(event.target.value)} placeholder="Describe the change. A short description is required." />
              </label>
              <ul className="rx-examples">
                {examples.map(example => <li key={example}>{example}</li>)}
              </ul>
              <button type="button" className="rx-secondary" disabled={pending} onClick={() => {
                if (comment.trim().length < 12) {
                  setMessage("Please describe the changes you want.")
                  return
                }
                void send("changes_requested")
              }}>Send change request</button>
            </div>
          ) : null}
        </section>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
    </form>
  )
}

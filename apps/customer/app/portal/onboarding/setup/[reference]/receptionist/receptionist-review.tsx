"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import type { ReceptionistReviewLocation } from "@/lib/portal/onboarding/receptionist-review"

const examples = [
  "Please use a shorter greeting.",
  "Please change the hours we quote to callers.",
  "Please ask for the job address before taking a message.",
]

export function ReceptionistReviewForm({
  reference,
  businessName,
  locations,
}: {
  reference: string
  businessName: string
  locations: readonly ReceptionistReviewLocation[]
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
  if (!place) return null
  const canDecide = place.acceptanceStatus === "awaiting" && place.demonstrationStatus === "approval_requested"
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
      <section className="rx-hero" aria-labelledby="rx-heading">
        <p className="rx-kicker">Meet your receptionist</p>
        <h2 id="rx-heading">{name}</h2>
        <p>{businessName}{locations.length === 1 ? "" : ` · ${place.locationName}`}</p>
        <p className="rx-status">
          {place.acceptanceStatus === "accepted"
            ? "Approved by you. Not answering live calls."
            : place.acceptanceStatus === "changes_requested"
              ? "Changes requested. Not answering calls."
              : place.internalQa === "passed"
                ? "Prepared for your review. Not answering calls."
                : "Still being prepared. Not answering calls."}
        </p>
      </section>

      {locations.length > 1 ? (
        <label className="rx-location">Location
          <select value={place.locationId} onChange={event => { setLocationId(event.target.value); setComment(""); setMessage(null); setKey(crypto.randomUUID()) }}>
            {locations.map(location => <option key={location.locationId} value={location.locationId}>{location.locationName}</option>)}
          </select>
        </label>
      ) : null}

      {place.snapshot ? (
        <section className="rx-snapshot" aria-label="Published receptionist">
          <h3>What callers will hear</h3>
          <p className="rx-greeting">{place.snapshot.greeting ?? "Greeting not published with this version."}</p>
          <dl>
            <div><dt>Voice</dt><dd>{[place.snapshot.voice, place.snapshot.recordedVoice].filter(Boolean).join(" · ") || "Not published with this version."}</dd></div>
            <div><dt>Personality</dt><dd>{place.snapshot.personality ?? "Not published with this version."}</dd></div>
            <div><dt>Language</dt><dd>{place.snapshot.language ?? "Not published with this version."}</dd></div>
            <div><dt>Accent</dt><dd>{place.snapshot.accent ?? "Not published with this version."}</dd></div>
            <div><dt>Hours</dt><dd>{place.snapshot.hours ?? place.snapshot.hoursNote ?? "Not published with this version."}</dd></div>
            <div><dt>Out of hours</dt><dd>{place.snapshot.outOfHours ?? "Not published with this version."}</dd></div>
            <div><dt>Services</dt><dd>{place.snapshot.services.length ? place.snapshot.services.join(", ") : place.snapshot.missing.includes("services") ? "Not published with this version." : "None published for this version."}</dd></div>
            <div><dt>Caller details</dt><dd>{place.snapshot.callerFields.length ? place.snapshot.callerFields.join(", ") : "Not published with this version."}</dd></div>
            <div><dt>Handling</dt><dd>{place.snapshot.handling ?? "Not published with this version."}</dd></div>
            <div><dt>Messages</dt><dd>{place.snapshot.callback ?? "Not published with this version."}</dd></div>
            <div><dt>Urgent calls</dt><dd>{place.snapshot.urgent ?? "Not published with this version."}</dd></div>
            <div><dt>Notifications</dt><dd>{place.snapshot.notifications ?? "Not published with this version."}</dd></div>
          </dl>
          {place.snapshot.faqs.length ? (
            <div>
              <h4>Approved answers</h4>
              <ul>
                {place.snapshot.faqs.map(faq => <li key={faq.question}><strong>{faq.question}</strong> {faq.answer}</li>)}
              </ul>
            </div>
          ) : <p>{place.snapshot.missing.includes("faqs") ? "Approved answers are not published with this version." : "No approved answers were published for this version."}</p>}
          {place.snapshot.complete ? null : <p className="rx-missing" role="status">Some details are missing from this version. Approval stays closed until they are published.</p>}
        </section>
      ) : (
        <p className="rx-missing" role="status">Some receptionist details are not on this review yet. Approval stays closed until they are published.</p>
      )}

      {place.acceptanceStatus === "accepted" ? (
        <p role="status">Your approval is recorded. Telephone connection is the next step. This receptionist is not answering live calls.</p>
      ) : null}
      {place.acceptanceStatus === "changes_requested" ? <p role="status">Your feedback is with the setup team. {place.acceptanceComment}</p> : null}
      {place.acceptanceStatus === "awaiting" && !canDecide ? <p role="status">This receptionist is still being prepared for your review. It is not answering calls.</p> : null}

      {canDecide ? (
        <section className="rx-decision" aria-label="Your decision">
          <div className="rx-actions">
            <button type="button" className="rx-primary" disabled={pending || !snapshotReady} onClick={() => void send("accepted")}>Approve my receptionist</button>
            <button type="button" className="rx-secondary" disabled={pending} onClick={() => setChangesOpen(true)}>Request some changes</button>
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
          <p className="rx-note">Approving records your decision. It does not turn the receptionist on or start live calls.</p>
        </section>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
    </form>
  )
}

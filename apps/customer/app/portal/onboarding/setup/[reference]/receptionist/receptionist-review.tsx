"use client"

import { useState } from "react"
import type { ReceptionistReviewLocation } from "@/lib/portal/onboarding/receptionist-review"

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
  const [comment, setComment] = useState("")
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [key, setKey] = useState(() => crypto.randomUUID())
  if (!place) return null
  const canDecide = place.acceptanceStatus === "awaiting" && place.demonstrationStatus === "approval_requested"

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
          comment,
        }),
      })
      const payload = await response.json().catch(() => null) as { message?: string } | null
      setMessage(typeof payload?.message === "string" ? payload.message : "We couldn't save that just now. Please try again shortly.")
      if (!response.ok) setKey(crypto.randomUUID())
    } catch {
      setMessage("We couldn't save that just now. Please try again shortly.")
      setKey(crypto.randomUUID())
    } finally {
      setPending(false)
    }
  }

  return (
    <form className="setup-centre-panel" onSubmit={event => event.preventDefault()}>
      {locations.length > 1 ? (
        <label>Location
          <select value={place.locationId} onChange={event => { setLocationId(event.target.value); setComment(""); setMessage(null); setKey(crypto.randomUUID()) }}>
            {locations.map(location => <option key={location.locationId} value={location.locationId}>{location.locationName}</option>)}
          </select>
        </label>
      ) : <p>{place.locationName}</p>}
      <dl>
        <div><dt>Business</dt><dd>{businessName}</dd></div>
        <div><dt>Configuration</dt><dd>Version {place.configurationVersion}</dd></div>
        <div><dt>Internal test</dt><dd>{place.internalQa === "passed" ? "Passed" : "Still being prepared"}</dd></div>
      </dl>
      {place.acceptanceStatus === "accepted" ? <p role="status">You are happy with this receptionist. It is not answering live calls yet.</p> : null}
      {place.acceptanceStatus === "changes_requested" ? <p role="status">Your feedback is with the setup team. {place.acceptanceComment}</p> : null}
      {canDecide ? (
        <>
          <label>Comment
            <textarea value={comment} maxLength={2000} onChange={event => setComment(event.target.value)} />
          </label>
          <div className="setup-centre-actions">
            <button type="button" disabled={pending} onClick={() => void send("accepted")}>I&apos;m happy with my receptionist</button>
            <button type="button" disabled={pending || comment.trim().length < 12} onClick={() => void send("changes_requested")}>I&apos;d like some changes</button>
          </div>
          <p className="muted">A comment is optional when you are happy with the receptionist. A change request needs a short description.</p>
        </>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
    </form>
  )
}

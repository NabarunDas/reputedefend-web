"use client"

import { useState } from "react"
import type { ReceptionistDemonstrationLocation, SetupQueueItem } from "@/lib/commercial/setup-queue"
import { Notice } from "../../ui"

function stamp(value: string | null): string {
  if (!value) return "Not recorded"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "Not recorded"
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(date) + " UTC"
}

export function ReceptionistDemonstration({ item }: { item: SetupQueueItem }) {
  const progress = item.demonstrationProgress
  const locations = progress?.locations ?? []
  const [selected, setSelected] = useState(locations[0]?.locationId ?? "")
  const place = locations.find(location => location.locationId === selected) ?? locations[0]
  const [arrangedFor, setArrangedFor] = useState("")
  const [note, setNote] = useState("")
  const [revision, setRevision] = useState("rev-0005")
  const [attestation, setAttestation] = useState("")
  const [confirmed, setConfirmed] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<"success" | "warning" | "danger">("warning")
  const [key, setKey] = useState(() => crypto.randomUUID())

  if (!place || !item.subscriptionId || item.subscriptionVersion == null) {
    return <Notice tone="warning">Customer demonstration needs the recorded locations for this subscription.</Notice>
  }

  async function send(path: string, body: Record<string, unknown>) {
    setPending(true)
    setMessage(null)
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify(body),
      })
      const payload = await response.json().catch(() => null) as { message?: string } | null
      const text = typeof payload?.message === "string" ? payload.message : "The demonstration could not be recorded. Reload the customer before trying again."
      setMessage(text)
      setTone(response.ok ? "success" : "danger")
      if (!response.ok) setKey(crypto.randomUUID())
    } catch {
      setMessage("The demonstration could not be recorded. Reload the customer before trying again.")
      setTone("danger")
      setKey(crypto.randomUUID())
    } finally {
      setPending(false)
    }
  }

  const identity = {
    subscriptionId: item.subscriptionId,
    subscriptionVersion: item.subscriptionVersion,
    locationId: place.locationId,
    configurationVersion: place.configurationVersion,
  }

  return (
    <form className="commercial-command" onSubmit={event => event.preventDefault()}>
      <h3>Customer demonstration</h3>
      <p>{item.customerName} · {item.businessName}. The internal test is recorded. This step is the customer’s review of that receptionist. It does not place a call or turn the receptionist on.</p>
      <label>Location
        <select value={place.locationId} onChange={event => { setSelected(event.target.value); setMessage(null); setConfirmed(false); setKey(crypto.randomUUID()) }}>
          {locations.map(location => <option key={location.locationId} value={location.locationId}>{location.locationName}</option>)}
        </select>
      </label>
      <Review place={place} />
      {place.acceptanceStatus === "changes_requested" ? <ChangeRequest place={place} /> : null}
      {message ? <Notice tone={tone}><span role="status">{message}</span></Notice> : null}
      {place.internalQa === "passed" && place.acceptanceStatus === "awaiting" && place.demonstrationStatus === "not_arranged" ? (
        <>
          <label>Demonstration time, if already agreed
            <input type="datetime-local" value={arrangedFor} onChange={event => setArrangedFor(event.target.value)} />
          </label>
          <button type="button" disabled={pending} onClick={() => void send("/api/commercial/receptionist-demonstration", {
            ...identity,
            operation: "arrange",
            demonstrationVersion: place.demonstrationVersion,
            arrangedFor: arrangedFor ? new Date(arrangedFor).toISOString() : null,
          })}>Arrange demonstration</button>
        </>
      ) : null}
      {place.internalQa === "passed" && place.acceptanceStatus === "awaiting" && place.demonstrationStatus === "arranged" ? (
        <>
          <label>Note for the setup record
            <textarea value={note} maxLength={500} onChange={event => setNote(event.target.value)} />
          </label>
          <button type="button" disabled={pending} onClick={() => void send("/api/commercial/receptionist-demonstration", {
            ...identity,
            operation: "complete",
            demonstrationVersion: place.demonstrationVersion,
            staffNote: note,
          })}>Record demonstration</button>
        </>
      ) : null}
      {place.internalQa === "passed" && place.acceptanceStatus === "awaiting" && place.demonstrationStatus === "completed" ? (
        <button type="button" disabled={pending} onClick={() => void send("/api/commercial/receptionist-demonstration", {
          ...identity,
          operation: "request_approval",
          demonstrationVersion: place.demonstrationVersion,
        })}>Ask the customer to approve</button>
      ) : null}
      {place.acceptanceStatus === "changes_requested" ? (
        <>
          <p>Update the receptionist in the provider console, then record that published configuration here. The telephone number stays as it is.</p>
          <label>Provider agent reference<input value={place.agentRef ?? ""} readOnly /></label>
          <label>Provider revision<input value={revision} onChange={event => setRevision(event.target.value)} /></label>
          <label>Attestation<textarea value={attestation} maxLength={500} onChange={event => setAttestation(event.target.value)} /></label>
          <label><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /> I recorded this configuration in the provider console.</label>
          <button type="button" disabled={pending || !confirmed || attestation.trim().length < 20 || !place.agentRef} onClick={() => void send("/api/commercial/revise-published-configuration", {
            ...identity,
            provisionVersion: place.provisionVersion,
            agentRef: place.agentRef,
            revision,
            attestation: attestation.trim(),
            staffConfirmed: true,
          })}>Record the revised configuration</button>
        </>
      ) : null}
    </form>
  )
}

function Review({ place }: { place: ReceptionistDemonstrationLocation }) {
  const demonstration = place.demonstrationStatus === "not_arranged"
    ? "Not arranged"
    : place.demonstrationStatus === "arranged"
      ? "Arranged"
      : place.demonstrationStatus === "completed"
        ? "Completed"
        : "Approval requested"
  const acceptance = place.acceptanceStatus === "accepted"
    ? "Accepted"
    : place.acceptanceStatus === "changes_requested"
      ? "Changes requested"
      : "Awaiting the customer"
  return (
    <dl className="commercial-review">
      <div><dt>Receptionist</dt><dd>{place.agentRef ?? "Not recorded"}</dd></div>
      <div><dt>Configuration version</dt><dd>{place.configurationVersion}</dd></div>
      <div><dt>Internal test</dt><dd>{place.internalQa === "passed" ? "Passed" : "Needed for this version"}</dd></div>
      <div><dt>Demonstration</dt><dd>{demonstration}</dd></div>
      <div><dt>Demonstration time</dt><dd>{stamp(place.arrangedFor)}</dd></div>
      <div><dt>Customer decision</dt><dd>{acceptance}</dd></div>
    </dl>
  )
}

function ChangeRequest({ place }: { place: ReceptionistDemonstrationLocation }) {
  return <Notice tone="warning"><span role="status">Customer feedback: {place.acceptanceComment ?? "The customer asked for changes."}</span></Notice>
}

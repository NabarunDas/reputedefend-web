"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import type { ReceptionistDemonstrationLocation, ReviewNotice, SetupQueueItem } from "@/lib/commercial/setup-queue"
import { Notice } from "../../ui"

function stamp(value: string | null): string {
  if (!value) return "Not recorded"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "Not recorded"
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(date) + " UTC"
}

function uncertain(status: number): boolean {
  return status === 408 || status === 429 || status >= 500
}

function noticeCopy(notice: ReviewNotice | null | undefined): string | null {
  if (!notice || notice.status === "none") return null
  if (notice.status === "queued") return "The review notice is queued. Queued is not sent or delivered, and another notice is not created."
  if (notice.status === "attach_pending") return "The branded review notice is not attached yet. The mail provider was not called. Process this same queued email from Communications to retry. A second notice is not created."
  if (notice.status === "sent") return "The mail provider accepted the review notice. Delivery is not confirmed, and another notice is not created."
  if (notice.status === "delivered") return "The review notice was delivered. Another notice is not created."
  if (notice.status === "failed") return "The review notice failed. A replacement can be queued. It is not sent from this page."
  if (notice.status === "recipient_not_allowed") return "The customer can review this receptionist in Setup Centre. This recipient is not on the development mail allowlist, so no email was queued."
  if (notice.status === "template_approval_required") return "The customer can review this receptionist in Setup Centre. Approve SETUP_RECEPTIONIST_REVIEW in communication settings before a development notice can be queued."
  return "The review notice has not been queued. The customer can still review this receptionist in Setup Centre."
}

export function ReceptionistDemonstration({ item }: { item: SetupQueueItem }) {
  const router = useRouter()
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
      if (response.ok) {
        setTone("success")
        setKey(crypto.randomUUID())
        router.refresh()
      } else if (uncertain(response.status)) {
        setTone("danger")
      } else {
        setTone("danger")
        setKey(crypto.randomUUID())
      }
    } catch {
      setMessage("The demonstration could not be recorded. Reload the customer before trying again.")
      setTone("danger")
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
  const review = noticeCopy(item.reviewNotice)
  const snapshotBlocksApproval = place.publishedSnapshot != null && place.publishedSnapshot.complete !== true

  return (
    <form className="commercial-command" onSubmit={event => event.preventDefault()}>
      <h3>Customer demonstration</h3>
      {locations.length > 1 ? (
        <label>Location
          <select value={place.locationId} onChange={event => { setSelected(event.target.value); setMessage(null); setConfirmed(false); setArrangedFor(""); setKey(crypto.randomUUID()) }}>
            {locations.map(location => <option key={location.locationId} value={location.locationId}>{location.locationName}</option>)}
          </select>
        </label>
      ) : <p>{place.locationName}</p>}
      <Review place={place} />
      {place.internalQa === "passed" ? <SnapshotForm key={place.locationId} item={item} place={place} pending={pending} send={send} /> : null}
      {place.acceptanceStatus === "changes_requested" ? <ChangeRequest place={place} /> : null}
      {review ? <p className="muted" role="status">{review}</p> : null}
      {message ? <Notice tone={tone}><span role="status">{message}</span></Notice> : null}
      {place.internalQa === "passed" && place.acceptanceStatus === "awaiting" && place.demonstrationStatus === "not_arranged" ? (
        <>
          <label>Demonstration time, if already agreed
            <input type="datetime-local" value={arrangedFor} onChange={event => setArrangedFor(event.target.value)} />
          </label>
          <p className="muted">Enter the time in your local timezone. The record is shown in UTC.</p>
          <button type="button" disabled={pending} onClick={() => void send("/api/commercial/receptionist-demonstration", {
            ...identity,
            operation: "arrange",
            demonstrationVersion: place.demonstrationVersion,
            ...(arrangedFor ? { arrangedFor: new Date(arrangedFor).toISOString() } : {}),
          })}>Arrange demonstration</button>
        </>
      ) : null}
      {place.internalQa === "passed" && place.acceptanceStatus === "awaiting" && place.demonstrationStatus === "arranged" ? (
        <>
          <label>New demonstration time
            <input type="datetime-local" value={arrangedFor} onChange={event => setArrangedFor(event.target.value)} />
          </label>
          <p className="muted">Enter the time in your local timezone. The record is shown in UTC. Leave the time empty to clear it.</p>
          <button type="button" disabled={pending} onClick={() => void send("/api/commercial/receptionist-demonstration", {
            ...identity,
            operation: "arrange",
            demonstrationVersion: place.demonstrationVersion,
            arrangedFor: arrangedFor ? new Date(arrangedFor).toISOString() : null,
          })}>{arrangedFor ? "Reschedule demonstration" : "Clear demonstration time"}</button>
          <label>Note for the setup record
            <textarea value={note} maxLength={500} onChange={event => setNote(event.target.value)} />
          </label>
          <button type="button" disabled={pending} onClick={() => void send("/api/commercial/receptionist-demonstration", {
            ...identity,
            operation: "complete",
            demonstrationVersion: place.demonstrationVersion,
            ...(note.trim() ? { staffNote: note.trim() } : {}),
          })}>Record demonstration</button>
        </>
      ) : null}
      {place.internalQa === "passed" && place.acceptanceStatus === "awaiting" && place.demonstrationStatus === "completed" ? (
        <>
          {snapshotBlocksApproval ? <p>Publish the receptionist snapshot before asking the customer to approve. Approval stays closed until this version is complete.</p> : null}
          <button type="button" disabled={pending || snapshotBlocksApproval} onClick={() => void send("/api/commercial/receptionist-demonstration", {
            ...identity,
            operation: "request_approval",
            demonstrationVersion: place.demonstrationVersion,
          })}>Ask the customer to approve</button>
        </>
      ) : null}
      {item.reviewNotice?.status === "failed" && item.subscriptionId && item.subscriptionVersion != null ? (
        <button type="button" disabled={pending} onClick={() => void send("/api/commercial/retry-review-notice", {
          subscriptionId: item.subscriptionId,
          subscriptionVersion: item.subscriptionVersion,
        })}>Queue a replacement review notice</button>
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
      <div><dt>Receptionist</dt><dd>{place.receptionistName ?? "Name not recorded"}</dd></div>
      <div><dt>Provider reference</dt><dd>{place.agentRef ?? "Not recorded"}</dd></div>
      <div><dt>Configuration version</dt><dd>{place.configurationVersion}</dd></div>
      <div><dt>Internal test</dt><dd>{place.internalQa === "passed" ? "Passed" : "Needed for this version"}</dd></div>
      <div><dt>Demonstration</dt><dd>{demonstration}</dd></div>
      <div><dt>Demonstration time</dt><dd>{stamp(place.arrangedFor)}</dd></div>
      <div><dt>Customer decision</dt><dd>{acceptance}</dd></div>
    </dl>
  )
}

function fact(value: string | null | undefined): string {
  return value && value.trim() ? value : "Not published with this version."
}

function SnapshotForm({
  item,
  place,
  pending,
  send,
}: {
  item: SetupQueueItem
  place: ReceptionistDemonstrationLocation
  pending: boolean
  send: (path: string, body: Record<string, unknown>) => Promise<void>
}) {
  const snapshot = place.publishedSnapshot
  const attested = Boolean(snapshot?.personality)
  const [personality, setPersonality] = useState(snapshot?.personality ?? snapshot?.preferencePersonality ?? "")
  const [services, setServices] = useState<string[]>(snapshot?.services.length ? snapshot.services : [""])
  const [noServices, setNoServices] = useState(!snapshot || snapshot.services.length === 0)
  const [faqs, setFaqs] = useState(snapshot?.faqs.length ? snapshot.faqs : snapshot?.preferenceFaqs.length ? snapshot.preferenceFaqs : [])
  const [noFaqs, setNoFaqs] = useState(snapshot ? snapshot.faqs.length === 0 && snapshot.preferenceFaqs.length === 0 : true)
  const [notifications, setNotifications] = useState(snapshot?.notifications ?? snapshot?.notificationHint ?? "")
  const [attestation, setAttestation] = useState("")
  if (!snapshot) return null
  const publishedServices = noServices ? [] : services.map(item => item.trim()).filter(Boolean)
  const publishedFaqs = noFaqs ? [] : faqs
  const ready = personality.trim().length >= 2
    && personality.trim().length <= 80
    && notifications.trim().length >= 8
    && notifications.trim().length <= 200
    && !notifications.includes("@")
    && attestation.trim().length >= 20
    && publishedServices.every(item => item.length >= 2 && item.length <= 80)
    && publishedFaqs.every(item => item.question.trim().length >= 8 && item.answer.trim().length >= 8)
  return (
    <section>
      <h4>Customer review snapshot</h4>
      <p className="muted">These published details come from the current configuration. They are not typed again here.</p>
      <dl className="commercial-review">
        <div><dt>Greeting</dt><dd>{fact(snapshot.greeting)}</dd></div>
        <div><dt>Voice</dt><dd>{fact([snapshot.voice, snapshot.recordedVoice].filter(Boolean).join(" · "))}</dd></div>
        <div><dt>Language</dt><dd>{fact(snapshot.language)}</dd></div>
        <div><dt>Hours</dt><dd>{fact(snapshot.hours)}</dd></div>
        <div><dt>Caller details</dt><dd>{snapshot.callerFields.length ? snapshot.callerFields.join(", ") : "Not published with this version."}</dd></div>
        <div><dt>Handling</dt><dd>{fact(snapshot.handling)}</dd></div>
        <div><dt>Messages</dt><dd>{fact(snapshot.callback)}</dd></div>
        <div><dt>Urgent calls</dt><dd>{fact(snapshot.urgent)}</dd></div>
        <div><dt>Snapshot</dt><dd>{snapshot.complete ? "Published for this configuration" : attested ? "Recorded, with other details still missing from this version" : "Not published for this configuration"}</dd></div>
      </dl>
      {attested ? (
        <>
          <p>Personality, services, approved answers, and the notification summary are already recorded for this version.</p>
          <dl className="commercial-review">
            <div><dt>Personality</dt><dd>{snapshot.personality}</dd></div>
            <div><dt>Services</dt><dd>{snapshot.services.length ? snapshot.services.join(", ") : "None published for this version."}</dd></div>
            <div><dt>Approved answers</dt><dd>{snapshot.faqs.length ? snapshot.faqs.map(faq => `${faq.question} ${faq.answer}`).join(" ") : "None published for this version."}</dd></div>
            <div><dt>Notifications</dt><dd>{snapshot.notifications ?? "Not published with this version."}</dd></div>
          </dl>
        </>
      ) : (
        <>
          <p>Record only details you can attest. Leave services or approved answers empty when none were published. Do not invent them.</p>
          {snapshot.preferencePersonality ? <p className="muted">Personality is prefilled from the confirmed preferences.</p> : null}
          {snapshot.preferenceFaqs.length ? <p className="muted">Approved answers are prefilled from the confirmed preferences. Remove any that were not agreed.</p> : null}
          {snapshot.notificationHint ? <p className="muted">The notification summary is suggested from the confirmed address. It does not include that address.</p> : null}
          <label>Personality
            <input value={personality} maxLength={80} onChange={event => setPersonality(event.target.value)} />
          </label>
          <label><input type="checkbox" checked={noServices} onChange={event => setNoServices(event.target.checked)} /> No services were published</label>
          {noServices ? null : services.map((service, index) => (
            <label key={index}>Service
              <input value={service} maxLength={80} onChange={event => setServices(current => current.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} />
            </label>
          ))}
          {noServices || services.length >= 12 ? null : <button type="button" onClick={() => setServices(current => [...current, ""])}>Add a service</button>}
          <label><input type="checkbox" checked={noFaqs} onChange={event => setNoFaqs(event.target.checked)} /> No approved answers were published</label>
          {noFaqs ? null : faqs.map((faq, index) => (
            <div key={index}>
              <label>Question
                <input value={faq.question} maxLength={200} onChange={event => setFaqs(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, question: event.target.value } : item))} />
              </label>
              <label>Answer
                <textarea value={faq.answer} maxLength={400} onChange={event => setFaqs(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, answer: event.target.value } : item))} />
              </label>
            </div>
          ))}
          {noFaqs || faqs.length >= 12 ? null : <button type="button" onClick={() => setFaqs(current => [...current, { question: "", answer: "" }])}>Add an approved answer</button>}
          <label>Notification summary
            <input value={notifications} maxLength={200} onChange={event => setNotifications(event.target.value)} />
          </label>
          <p className="muted">Describe where notifications go without typing an email address.</p>
          <label>Attestation
            <textarea value={attestation} maxLength={500} onChange={event => setAttestation(event.target.value)} />
          </label>
          <button type="button" disabled={pending || !ready || !item.subscriptionId || item.subscriptionVersion == null} onClick={() => void send("/api/commercial/receptionist-snapshot", {
            subscriptionId: item.subscriptionId,
            subscriptionVersion: item.subscriptionVersion,
            locationId: place.locationId,
            configurationVersion: place.configurationVersion,
            personality: personality.trim(),
            services: publishedServices,
            faqs: publishedFaqs.map(faq => ({ question: faq.question.trim(), answer: faq.answer.trim() })),
            notifications: notifications.trim(),
            attestation: attestation.trim(),
          })}>Publish this receptionist snapshot</button>
        </>
      )}
    </section>
  )
}

function ChangeRequest({ place }: { place: ReceptionistDemonstrationLocation }) {
  return <Notice tone="warning"><span role="status">Customer feedback: {place.acceptanceComment ?? "The customer asked for changes."}</span></Notice>
}

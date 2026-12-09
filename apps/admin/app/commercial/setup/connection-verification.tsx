"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import type { ActivationReadiness, ConnectionLocation, SetupQueueItem } from "@/lib/commercial/setup-queue"
import { Notice } from "../../ui"

function uncertain(status: number): boolean {
  return status === 408 || status === 429 || status >= 500
}

function forwardingLabel(status: ConnectionLocation["forwardingStatus"]): string {
  if (status === "shared") return "Instructions shared"
  if (status === "draft") return "Draft saved"
  return "Not recorded"
}

function modeLabel(mode: string | null): string {
  if (mode === "UNANSWERED") return "Unanswered calls"
  if (mode === "BUSY") return "Busy calls"
  if (mode === "UNREACHABLE") return "Unreachable calls"
  if (mode === "UNANSWERED_BUSY_UNREACHABLE") return "Unanswered, busy, or unreachable calls"
  return mode ?? ""
}

export function ConnectionVerification({ item }: { item: SetupQueueItem }) {
  const router = useRouter()
  const progress = item.connectionProgress
  const locations = progress?.locations ?? []
  const [selected, setSelected] = useState(locations[0]?.locationId ?? "")
  const place = locations.find(location => location.locationId === selected) ?? locations[0]
  const [callRef, setCallRef] = useState("")
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<"success" | "warning" | "danger">("warning")
  const [key, setKey] = useState(() => crypto.randomUUID())

  if (!progress || !place || !item.subscriptionId || item.subscriptionVersion == null) {
    return <Notice tone="warning">Telephone connection progress is not available, so verification stays closed.</Notice>
  }

  async function send(body: Record<string, unknown>) {
    setPending(true)
    setMessage(null)
    try {
      const response = await fetch("/api/commercial/connection-verification", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify(body),
      })
      const payload = await response.json().catch(() => null) as { message?: string } | null
      const text = typeof payload?.message === "string" ? payload.message : "The connection check could not be recorded. Reload the customer before trying again."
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
      setMessage("The connection check could not be recorded. Reload the customer before trying again.")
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
    verificationVersion: place.verificationVersion,
  }

  return (
    <form className="commercial-command" onSubmit={event => event.preventDefault()}>
      <h3>Telephone connection</h3>
      {locations.length > 1 ? (
        <label>Location
          <select value={place.locationId} onChange={event => { setSelected(event.target.value); setMessage(null); setCallRef(""); setKey(crypto.randomUUID()) }}>
            {locations.map(location => <option key={location.locationId} value={location.locationId}>{location.locationName}</option>)}
          </select>
        </label>
      ) : null}
      <dl className="commercial-review">
        <div><dt>Customer</dt><dd>{item.customerName}</dd></div>
        <div><dt>Location</dt><dd>{place.locationName}</dd></div>
        <div><dt>Business number</dt><dd>{place.businessNumber ?? "Not recorded"}</dd></div>
        <div><dt>Allocated answering number</dt><dd>{place.allocatedNumber ?? "Not recorded"}</dd></div>
        <div><dt>Provider binding</dt><dd>{place.providerBinding ?? "Not recorded"}</dd></div>
        <div><dt>Routing</dt><dd>{place.routingVerified ? "A current call matches this customer, location, allocated number, and receptionist." : place.providerBinding ? "A provider binding is recorded. That is not verification that calls reach this customer and location." : "Not verified"}</dd></div>
        <div><dt>Receptionist</dt><dd>{place.receptionistName ?? "Name not recorded"}</dd></div>
        <div><dt>Provider reference</dt><dd>{place.agentRef ?? "Not recorded"}</dd></div>
        <div><dt>Configuration version</dt><dd>{place.configurationVersion}</dd></div>
        <div><dt>Customer acceptance</dt><dd>{place.acceptanceStatus === "accepted" ? "Accepted for this configuration" : "Not accepted for this configuration"}</dd></div>
        <div><dt>Forwarding instructions</dt><dd>{forwardingLabel(place.forwardingStatus)}{place.forwardingMode ? ` · ${modeLabel(place.forwardingMode)}` : ""}</dd></div>
        <div><dt>Telephone test</dt><dd>{place.callProcessing === "completed" ? "A current completed call matches this location" : place.callProcessing === "recorded" ? "A current call matches this location, and it is not completed" : "No current call is recorded for this location"}</dd></div>
        <div><dt>Connection</dt><dd>{place.verificationStatus === "failed" ? "Failed" : place.verificationStatus === "forwarding_confirmed" ? "Customer says forwarding is configured" : place.verificationStatus === "withdrawn" ? "Customer withdrew the confirmation" : "Pending"}</dd></div>
      </dl>
      {place.instructionText ? <p>{place.instructionText}</p> : null}
      <p>{progress.dependency}</p>
      <p className="muted">A passed connection cannot be recorded until a call to the customer’s own number is shown to have been forwarded. This page does not place that call or change the customer’s telephone settings.</p>
      <ReleasePanel item={item} place={place} pending={pending} onReleased={(text, nextTone) => { setMessage(text); setTone(nextTone); setKey(crypto.randomUUID()); router.refresh() }} />
      {place.verificationStatus === "failed" ? <Notice tone="warning"><span role="status">{place.failureReason === "incorrect_routing" ? "The controlled test call did not match this customer, location, number, or receptionist. Correct the forwarding or the provider binding, then record another failed check only against that test." : "The controlled test call did not complete. Ask the customer to check the forwarding condition, then record another check against that test."}</span></Notice> : null}
      {message ? <Notice tone={tone}><span role="status">{message}</span></Notice> : null}
      <button type="button" disabled={pending || place.acceptanceStatus !== "accepted"} onClick={() => void send({ ...identity, operation: "confirm_forwarding" })}>Customer has configured forwarding</button>
      <label>Provider call already recorded
        <input value={callRef} onChange={event => setCallRef(event.target.value)} autoComplete="off" />
      </label>
      <p className="muted">A failed connection can be recorded only for the controlled test call for this location. Another customer’s call, or an older call, cannot be attached.</p>
      <button type="button" disabled={pending || !callRef.trim() || place.acceptanceStatus !== "accepted"} onClick={() => void send({
        ...identity,
        operation: "record_outcome",
        outcome: "failed",
        providerCallRef: callRef.trim(),
      })}>Record a failed connection</button>
      <p><Link href={`/telloya/setup/${encodeURIComponent(item.reference)}?stage=activation`}>Review activation readiness</Link></p>
    </form>
  )
}

const releaseCopy: Record<string, string> = {
  payment: "Payment is not active for the current period.",
  provision: "This location is not ready for a controlled test, or live answering is already recorded.",
  allocation: "No telephone allocation is recorded for this configuration.",
  instruction: "No shared forwarding instruction matches this configuration.",
  mismatch: "The shared instruction is not the allocated answering number.",
  acceptance: "The customer has not accepted this receptionist.",
  internal_test: "The current internal test has not passed.",
}

function ReleasePanel({
  item,
  place,
  pending,
  onReleased,
}: {
  item: SetupQueueItem
  place: ConnectionLocation
  pending: boolean
  onReleased: (message: string, tone: "success" | "danger") => void
}) {
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState(() => crypto.randomUUID())
  if (place.releaseReady == null && !place.releaseId) return null
  const blockers = place.releaseBlockers ?? []
  async function release() {
    setBusy(true)
    try {
      const response = await fetch("/api/commercial/release-connection-test", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({
          subscriptionId: item.subscriptionId,
          subscriptionVersion: item.subscriptionVersion,
          locationId: place.locationId,
          configurationVersion: place.configurationVersion,
        }),
      })
      const payload = await response.json().catch(() => null) as { message?: string } | null
      const text = typeof payload?.message === "string" ? payload.message : "The answering number could not be released. Reload the customer before trying again."
      if (response.ok) onReleased(text, "success")
      else {
        onReleased(text, "danger")
        if (!uncertain(response.status)) setKey(crypto.randomUUID())
      }
    } catch {
      onReleased("The answering number could not be released. Reload the customer before trying again.", "danger")
    } finally {
      setBusy(false)
    }
  }
  return (
    <section>
      <h4>Controlled-test release</h4>
      <p>Releasing the answering number lets the customer see it and confirm forwarding. It does not prove that a call to the customer’s own number was forwarded, and it does not turn live answering on.</p>
      {place.releaseId ? <p role="status">This allocation and instruction are released. The customer can see the answering number.</p> : null}
      {blockers.length ? (
        <ul>
          {blockers.map(blocker => <li key={blocker}>{releaseCopy[blocker] ?? "This release is not ready."}</li>)}
        </ul>
      ) : null}
      {place.releaseReady && !place.releaseId ? (
        <button type="button" disabled={pending || busy} onClick={() => void release()}>Release the answering number</button>
      ) : null}
    </section>
  )
}

export function ActivationReadinessList({ readiness }: { readiness: ActivationReadiness | null | undefined }) {
  if (!readiness) return <p>Activation readiness is not available, so activation stays closed.</p>
  return (
    <>
      <p>Live activation stays closed. The receptionist is not answering calls.</p>
      <dl className="evidence-dl">
        {readiness.requirements.map(requirement => (
          <div key={requirement.id}>
            <dt>{requirement.label}</dt>
            <dd>{requirement.status === "met" ? "Met" : "Outstanding"}. {requirement.explanation}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}

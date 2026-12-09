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
      {place.testSummary ? (
        <section>
          <h4>Controlled test summary</h4>
          <p>{place.testSummary.summary}</p>
          <p className="muted">{place.testSummary.customerRead ? "The authorised customer has opened this summary." : "The authorised customer has not opened this summary yet."} It stays separate from operational call history, and it is not a bill.</p>
        </section>
      ) : null}
      {place.instructionText ? <p>{place.instructionText}</p> : null}
      <p>{progress.dependency}</p>
      <p className="muted">A passed connection cannot be recorded until a call to the customer’s own number is shown to have been forwarded. This page does not place that call or change the customer’s telephone settings.</p>
      <ReleasePanel item={item} place={place} pending={pending} onReleased={(text, nextTone) => { setMessage(text); setTone(nextTone); setKey(crypto.randomUUID()); router.refresh() }} />
      <PreparationPanel item={item} place={place} pending={pending} onDone={(text, nextTone) => { setMessage(text); setTone(nextTone); setKey(crypto.randomUUID()); router.refresh() }} />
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
  business_number: "The customer's own business number is not recorded.",
  unsafe_instruction: "The shared instruction still says not to enable forwarding.",
  revert_plan: "The shared instruction does not say how to turn forwarding off.",
  provider_line: "The telephone provider and line type are not recorded with the revert step.",
  owner_binding: "The allocated number is not tied to this customer and location.",
  provider_admission: "No current DEV provider-configuration read is recorded for this number, so the answering number stays hidden.",
}

function safeInstruction(allocated: string | null): string {
  const number = allocated ?? "the allocated answering number"
  return `Forward unanswered calls from the customer's own business number to ${number}. If the controlled test fails, turn forwarding off with the telephone provider so calls return to the business number. This instruction does not change the telephone line by itself and does not switch on live answering.`
}

function PreparationPanel({
  item,
  place,
  pending,
  onDone,
}: {
  item: SetupQueueItem
  place: ConnectionLocation
  pending: boolean
  onDone: (message: string, tone: "success" | "danger") => void
}) {
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [telephone, setTelephone] = useState(place.businessNumber ?? "")
  const [instruction, setInstruction] = useState(place.instructionText && !/do not enable/i.test(place.instructionText) ? place.instructionText : safeInstruction(place.allocatedNumber))
  const [caller, setCaller] = useState("")
  const [evidenceRef, setEvidenceRef] = useState("")
  async function post(body: Record<string, unknown>) {
    setBusy(true)
    try {
      const response = await fetch("/api/commercial/telephone-test", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({
          subscriptionId: item.subscriptionId,
          subscriptionVersion: item.subscriptionVersion,
          locationId: place.locationId,
          configurationVersion: place.configurationVersion,
          ...body,
        }),
      })
      const payload = await response.json().catch(() => null) as { message?: string } | null
      const text = typeof payload?.message === "string" ? payload.message : "The telephone step could not be recorded. Reload the customer before trying again."
      onDone(text, response.ok ? "success" : "danger")
      if (!uncertain(response.status)) setKey(crypto.randomUUID())
    } catch {
      onDone("The telephone step could not be recorded. Reload the customer before trying again.", "danger")
    } finally {
      setBusy(false)
    }
  }
  const test = place.telephoneTest
  return (
    <section>
      <h4>Connection preparation</h4>
      <p>Record the customer’s own number and how to turn forwarding off. Releasing the answering number does not place a call, and a confirmation from the customer is not a technical check.</p>
      <label>Business number
        <input value={telephone} onChange={event => setTelephone(event.target.value)} autoComplete="off" placeholder="+441242555010" />
      </label>
      <label>Instruction, including the revert step
        <textarea value={instruction} onChange={event => setInstruction(event.target.value)} rows={5} />
      </label>
      <button type="button" disabled={pending || busy || place.acceptanceStatus !== "accepted"} onClick={() => void post({
        operation: "record_preparation",
        customerTelephone: telephone.trim(),
        instructionText: instruction.trim(),
      })}>Record business number</button>
      <button type="button" disabled={pending || busy} onClick={() => void post({ operation: "reconcile_binding" })}>Register inactive binding</button>
      <label>Approved test caller
        <input value={caller} onChange={event => setCaller(event.target.value)} autoComplete="off" placeholder="+447700900123" />
      </label>
      <h4>Direct reachability test</h4>
      <p>This uses the dedicated DEV number only. It does not use the customer’s business number and it does not prove forwarding. This page does not start the call.</p>
      {place.directTest ? <p role="status">Direct window: {place.directTest.status}.{place.directTest.approvedCaller ? ` Approved caller ${place.directTest.approvedCaller}.` : ""}{place.directTest.agentVersion != null ? ` Agent version ${place.directTest.agentVersion}.` : ""}</p> : <p>No direct window is open.</p>}
      <button type="button" disabled={pending || busy} onClick={() => void post({ operation: "open_direct_session", approvedCaller: caller.trim() })}>Open a 30-minute direct test</button>
      <h4>Forwarded connection test</h4>
      <p>Open a 30-minute window, then place the test from a separate phone to the business number. This page does not start that call.</p>
      {test ? <p role="status">Forwarded window: {test.status}{test.outcome ? `, result ${test.outcome}` : ""}.{test.approvedCaller ? ` Approved caller ${test.approvedCaller}.` : ""}</p> : <p>No forwarded window is open.</p>}
      <button type="button" disabled={pending || busy || !place.releaseId} onClick={() => void post({ operation: "open_session", approvedCaller: caller.trim() })}>Open a 30-minute forwarded test</button>
      <label>Recorded provider call
        <input value={evidenceRef} onChange={event => setEvidenceRef(event.target.value)} autoComplete="off" />
      </label>
      <button type="button" disabled={pending || busy || !test?.sessionId || !evidenceRef.trim()} onClick={() => void post({
        operation: "record_result",
        result: "passed",
        sessionId: test?.sessionId,
        providerCallRef: evidenceRef.trim(),
      })}>Record forwarding evidence</button>
      <p className="muted">Passed is refused unless the correlated call shows the business number as the forwarded-from number. A missing carrier field stays pending. No email is sent from this step.</p>
    </section>
  )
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

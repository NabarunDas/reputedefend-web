"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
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

function windowState(status: string, expiresAt: string | null): string {
  if (status === "open" && expiresAt && Date.parse(expiresAt) <= Date.now()) return "Expired"
  if (status === "recorded" || status === "consumed" || status === "revoked") return status === "revoked" ? "Closed" : "Completed"
  if (status === "expired") return "Expired"
  return status
}

function windowOpen(status: string, expiresAt: string | null): boolean {
  return status === "open" && !(expiresAt && Date.parse(expiresAt) <= Date.now())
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
      <p><strong>{currentStep(place)}</strong></p>
      {place.directTest ? (
        <section>
          <h4>Direct test</h4>
          <p>This is reachability on the dedicated DEV number. It is separate from forwarding and from live answering.</p>
          <dl className="commercial-review">
            <div><dt>Window</dt><dd>{windowState(place.directTest.status, place.directTest.expiresAt)}</dd></div>
            <div><dt>Agent version</dt><dd>{place.directTest.agentVersion ?? "Not recorded"}</dd></div>
            <div><dt>Processing</dt><dd>{place.callProcessing === "completed" ? "Processed" : place.callProcessing === "recorded" ? "Recorded, not completed" : "Not recorded"}</dd></div>
          </dl>
          {place.testSummary ? (
            <div>
              <p style={{ whiteSpace: "pre-line" }}>{place.testSummary.summary}</p>
              <p className="muted">{place.testSummary.customerRead ? "The customer has opened this summary." : "The customer has not opened this summary yet."} Controlled test. Not a bill and not a live call.</p>
            </div>
          ) : <p className="muted">No controlled-test summary is stored for this location.</p>}
          <TestNoticePanel item={item} place={place} pending={pending} onDone={(text, nextTone) => { setMessage(text); setTone(nextTone); setKey(crypto.randomUUID()); router.refresh() }} />
        </section>
      ) : <p>No direct window is open.</p>}
      {locations.length > 1 ? (
        <label>Location
          <select value={place.locationId} onChange={event => { setSelected(event.target.value); setMessage(null); setCallRef(""); setKey(crypto.randomUUID()) }}>
            {locations.map(location => <option key={location.locationId} value={location.locationId}>{location.locationName}</option>)}
          </select>
        </label>
      ) : null}
      <details>
        <summary>Location, routing, and forwarding details</summary>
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
      </details>
      {!place.directTest && place.testSummary ? (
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

function currentStep(place: ConnectionLocation): string {
  if (!place.businessNumber) return "Record the customer's business number, the carrier or line type, and how to turn forwarding off."
  if (place.directTest && windowState(place.directTest.status, place.directTest.expiresAt) === "Completed" && place.testSummary) {
    return "The direct test is complete. Forwarding from the business number is still a separate check, and live answering stays off."
  }
  if (place.directTest && windowState(place.directTest.status, place.directTest.expiresAt) === "Expired") {
    return "The direct test window has expired. Opening another window is a separate action."
  }
  if (place.releaseBlockers && place.releaseBlockers.length > 0) {
    return `Still to record: ${place.releaseBlockers.map(blocker => releaseCopy[blocker] ?? blocker).join(" ")}`
  }
  return "Forwarding is not verified. Live answering stays off."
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
      {place.directTest ? <p role="status">Direct window: {windowState(place.directTest.status, place.directTest.expiresAt)}.{place.directTest.approvedCaller ? ` Approved caller ${place.directTest.approvedCaller}.` : ""}{place.directTest.agentVersion != null ? ` Agent version ${place.directTest.agentVersion}.` : ""}</p> : <p>No direct window is open.</p>}
      <button type="button" disabled={pending || busy || (place.directTest != null && (windowOpen(place.directTest.status, place.directTest.expiresAt) || windowState(place.directTest.status, place.directTest.expiresAt) === "Completed"))} onClick={() => void post({ operation: "open_direct_session", approvedCaller: caller.trim() })}>Open a 30-minute direct test</button>
      {place.directTest?.sessionId && windowOpen(place.directTest.status, place.directTest.expiresAt) ? (
        <button type="button" disabled={pending || busy} onClick={() => void post({ operation: "record_result", result: "revoke", sessionId: place.directTest?.sessionId })}>Close this direct window</button>
      ) : null}
      <ProviderConfigurationPanel item={item} place={place} pending={pending || busy} onDone={text => onDone(text, text.startsWith("The DEV provider") ? "success" : "danger")} />
      <h4>Forwarded connection test</h4>
      <p>Open a 30-minute window, then place the test from a separate phone to the business number. This page does not start that call.</p>
      {test ? <p role="status">Forwarded window: {windowState(test.status, test.expiresAt)}{test.outcome ? `, result ${test.outcome}` : ""}.{test.approvedCaller ? ` Approved caller ${test.approvedCaller}.` : ""}</p> : <p>No forwarded window is open.</p>}
      <button type="button" disabled={pending || busy || !place.releaseId || (test != null && (windowOpen(test.status, test.expiresAt) || windowState(test.status, test.expiresAt) === "Completed"))} onClick={() => void post({ operation: "open_session", approvedCaller: caller.trim() })}>Open a 30-minute forwarded test</button>
      {test?.sessionId && windowOpen(test.status, test.expiresAt) ? (
        <button type="button" disabled={pending || busy} onClick={() => void post({ operation: "record_result", result: "revoke", sessionId: test.sessionId })}>Close this forwarded window</button>
      ) : null}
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

function ProviderConfigurationPanel({
  item,
  place,
  pending,
  onDone,
}: {
  item: SetupQueueItem
  place: ConnectionLocation
  pending: boolean
  onDone: (message: string) => void
}) {
  const [version, setVersion] = useState("")
  const [trunk, setTrunk] = useState("profilerelaunch-retell-test")
  const [backupOff, setBackupOff] = useState(false)
  const [diversionIsTrunk, setDiversionIsTrunk] = useState(false)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  async function record() {
    if (!place.allocatedNumber || !place.agentRef) return
    const agentVersion = Number(version)
    if (!Number.isInteger(agentVersion) || agentVersion < 0) {
      onDone("Enter the published agent version you read from the provider. A blank version is not recorded.")
      return
    }
    setBusy(true)
    try {
      const response = await fetch("/api/commercial/telephone-test", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({
          operation: "record_provider_configuration",
          subscriptionId: item.subscriptionId,
          subscriptionVersion: item.subscriptionVersion,
          locationId: place.locationId,
          e164: place.allocatedNumber,
          agentRef: place.agentRef,
          agentVersion,
          trunkName: trunk.trim(),
          backupRoutingDisabled: backupOff,
          diversionIsTrunkDid: diversionIsTrunk,
        }),
      })
      const payload = await response.json().catch(() => null) as { message?: string } | null
      onDone(typeof payload?.message === "string" ? payload.message : "The provider configuration could not be recorded. No call was placed.")
      if (!uncertain(response.status)) setKey(crypto.randomUUID())
    } catch {
      onDone("The provider configuration could not be recorded. No call was placed.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <details>
      <summary>Record the provider configuration you read</summary>
      <p className="muted">This reads the current DEV number from the provider. It does not assign a default agent, enable backup routing, place a call, or turn live answering on. Diversion on the trunk is the trunk number, not proof of forwarding.</p>
      <label>Published agent version
        <input value={version} onChange={event => setVersion(event.target.value)} inputMode="numeric" autoComplete="off" />
      </label>
      <label>Trunk name
        <input value={trunk} onChange={event => setTrunk(event.target.value)} autoComplete="off" />
      </label>
      <label><input type="checkbox" checked={backupOff} onChange={event => setBackupOff(event.target.checked)} /> Backup routing is off</label>
      <label><input type="checkbox" checked={diversionIsTrunk} onChange={event => setDiversionIsTrunk(event.target.checked)} /> Diversion is the trunk number, not the business number</label>
      <button type="button" disabled={pending || busy || !backupOff || !diversionIsTrunk || !place.allocatedNumber || !place.agentRef} onClick={() => void record()}>Record this provider read</button>
    </details>
  )
}

type NoticePreview = {
  html: string | null
  recipient: string
  recipientAllowlisted: boolean
  dispatchReady: boolean
  templateStatus: string
  templateVersion: number
  noticeStatus: string | null
  noticeLifecycle: string
  noticeLabel: string
  resumeEligible: boolean
  summaryId: string
  locationId: string
  contentFingerprint: string | null
  successfulDirect: boolean
  scope: string
}

type NoticePayload = {
  message?: string
  html?: string | null
  recipient?: string | null
  recipientAllowlisted?: boolean
  dispatchReady?: boolean
  templateStatus?: string | null
  templateVersion?: number | null
  noticeStatus?: string | null
  noticeLifecycle?: string | null
  noticeLabel?: string | null
  resumeEligible?: boolean
  summaryId?: string | null
  locationId?: string | null
  contentFingerprint?: string | null
  successfulDirect?: boolean
}

function TestNoticePanel({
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
  const [preview, setPreview] = useState<NoticePreview | null>(null)
  const previewScope = `${place.locationId}\n${place.testSummary?.summary ?? ""}\n${place.testSummary?.customerRead === true}`
  const shown = preview?.scope === previewScope ? preview : null
  const queuedAlready = shown != null && shown.noticeLifecycle !== "not_queued"
  const canQueue = shown != null
    && shown.html != null
    && shown.contentFingerprint != null
    && shown.templateStatus === "APPROVED"
    && shown.recipientAllowlisted
    && shown.dispatchReady
    && shown.successfulDirect
    && !queuedAlready
  const canResume = shown != null
    && shown.html != null
    && shown.contentFingerprint != null
    && shown.templateStatus === "APPROVED"
    && shown.recipientAllowlisted
    && shown.dispatchReady
    && shown.successfulDirect
    && shown.resumeEligible
  function applyNotice(payload: {
    html?: string | null
    recipient?: string | null
    recipientAllowlisted?: boolean
    dispatchReady?: boolean
    templateStatus?: string | null
    templateVersion?: number | null
    noticeStatus?: string | null
    noticeLifecycle?: string | null
    noticeLabel?: string | null
    resumeEligible?: boolean
    summaryId?: string | null
    locationId?: string | null
    contentFingerprint?: string | null
    successfulDirect?: boolean
  }, html: string | null, fingerprint: string | null, summaryId: string) {
    const lifecycle = payload.noticeLifecycle ?? (payload.noticeStatus ? "queued" : "not_queued")
    setPreview({
      html,
      recipient: payload.recipient ?? shown?.recipient ?? "not recorded",
      recipientAllowlisted: payload.recipientAllowlisted === true,
      dispatchReady: payload.dispatchReady === true,
      templateStatus: payload.templateStatus ?? shown?.templateStatus ?? "DRAFT",
      templateVersion: typeof payload.templateVersion === "number" ? payload.templateVersion : shown?.templateVersion ?? 0,
      noticeStatus: payload.noticeStatus ?? null,
      noticeLifecycle: lifecycle,
      noticeLabel: payload.noticeLabel ?? (lifecycle === "not_queued" ? "Not queued" : lifecycle),
      resumeEligible: payload.resumeEligible === true,
      summaryId,
      locationId: payload.locationId ?? place.locationId,
      contentFingerprint: fingerprint,
      successfulDirect: payload.successfulDirect === true,
      scope: previewScope,
    })
  }
  async function post(operation: "preview_test_notice" | "prepare_test_notice" | "resume_test_notice") {
    setBusy(true)
    try {
      const response = await fetch("/api/commercial/telephone-test", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({
          operation,
          subscriptionId: item.subscriptionId,
          subscriptionVersion: item.subscriptionVersion,
          locationId: place.locationId,
          ...((operation === "prepare_test_notice" || operation === "resume_test_notice") && shown ? {
            summaryId: shown.summaryId,
            templateVersion: shown.templateVersion,
            contentFingerprint: shown.contentFingerprint,
          } : {}),
        }),
      })
      const payload = await response.json().catch(() => null) as NoticePayload | null
      const text = typeof payload?.message === "string" ? payload.message : "The test notice could not be prepared. Nothing was sent."
      if (response.ok && operation === "preview_test_notice" && payload?.summaryId && payload.locationId === place.locationId && typeof payload.templateVersion === "number") {
        applyNotice(payload, payload.html ?? null, payload.contentFingerprint ?? null, payload.summaryId)
      } else if (response.ok && operation !== "preview_test_notice" && shown && payload) {
        applyNotice({
          ...payload,
          recipient: payload.recipient ?? shown.recipient,
          templateStatus: payload.templateStatus ?? shown.templateStatus,
          templateVersion: payload.templateVersion ?? shown.templateVersion,
          successfulDirect: payload.successfulDirect ?? shown.successfulDirect,
          recipientAllowlisted: payload.recipientAllowlisted ?? shown.recipientAllowlisted,
          dispatchReady: payload.dispatchReady ?? shown.dispatchReady,
        }, shown.html, shown.contentFingerprint, shown.summaryId)
      }
      onDone(text, response.ok ? "success" : "danger")
      if (!uncertain(response.status)) setKey(crypto.randomUUID())
    } catch {
      onDone("The test notice could not be prepared. Nothing was sent.", "danger")
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (!place.testSummary) return
    let cancelled = false
    const requestKey = crypto.randomUUID()
    void fetch("/api/commercial/telephone-test", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": requestKey },
      body: JSON.stringify({
        operation: "preview_test_notice",
        subscriptionId: item.subscriptionId,
        subscriptionVersion: item.subscriptionVersion,
        locationId: place.locationId,
      }),
    }).then(async response => {
      const payload = await response.json().catch(() => null) as NoticePayload | null
      if (cancelled || !response.ok || !payload?.summaryId || payload.locationId !== place.locationId || typeof payload.templateVersion !== "number") return
      applyNotice(payload, payload.html ?? null, payload.contentFingerprint ?? null, payload.summaryId)
    }).catch(() => undefined)
    return () => {
      cancelled = true
    }
  // Load the stored notice status for this location. Queue stays disabled if one already exists.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh when the location summary changes
  }, [previewScope, item.subscriptionId, item.subscriptionVersion, place.locationId])
  return (
    <section>
      <h4>Customer test notice</h4>
      <p className="muted">Preview uses the same renderer as the queued snapshot. Viewing this page does not send mail. After a notice is queued for this summary, queue stays closed, including after refresh or sign-in. Send uses the existing stored notice and the shared mail handler.</p>
      {shown ? (
        <dl className="commercial-review">
          <div><dt>Notice</dt><dd>{shown.noticeLabel}</dd></div>
          <div><dt>Recipient</dt><dd>{shown.recipient}</dd></div>
          <div><dt>Allowlist</dt><dd>{shown.recipientAllowlisted ? "Enabled DEV test address" : "Not an enabled DEV test address"}</dd></div>
          <div><dt>Dispatch</dt><dd>{shown.dispatchReady ? "Active" : "Inactive. This notice is not send-ready."}</dd></div>
          <div><dt>Template</dt><dd>{shown.templateStatus} version {shown.templateVersion}.</dd></div>
        </dl>
      ) : null}
      <button type="button" disabled={pending || busy || !place.testSummary} onClick={() => void post("preview_test_notice")}>Preview the test notice</button>
      <button type="button" disabled={pending || busy || !canQueue} onClick={() => void post("prepare_test_notice")}>Queue the approved notice</button>
      {canResume ? (
        <button type="button" disabled={pending || busy} onClick={() => void post("resume_test_notice")}>Send the queued notice</button>
      ) : null}
      {queuedAlready ? <p className="muted">A notice already exists for this summary. Queue cannot create another one.</p> : null}
      {shown?.html ? (
        <iframe title="Test notice preview" sandbox="" srcDoc={shown.html} style={{ width: "100%", minHeight: 420, border: "1px solid #dfe6df", background: "#fff" }} />
      ) : null}
    </section>
  )
}

type Requirement = { id: string; label: string; status: string; explanation: string }

function requirementList(requirements: Requirement[]) {
  return (
    <dl className="evidence-dl">
      {requirements.map(requirement => (
        <div key={requirement.id}>
          <dt>{requirement.label}</dt>
          <dd>{requirement.status === "met" ? "Met" : "Outstanding"}. {requirement.explanation}</dd>
        </div>
      ))}
    </dl>
  )
}

type ActivationPayload = { message?: string; requirements?: Requirement[]; html?: string }

export function TelloyaActivationControls({ item }: { item: SetupQueueItem }) {
  const [message, setMessage] = useState<string | null>(null)
  const [requirements, setRequirements] = useState<Requirement[] | null>(null)
  const [reports, setReports] = useState<{ label: string; requirements: Requirement[] }[] | null>(null)
  const [previewHtml, setPreviewHtml] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const version = item.subscriptionVersion
  async function call(operation: string, locationId: string, environment: "dev" | "production") {
    const response = await fetch("/api/commercial/telloya-activation", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
      body: JSON.stringify({
        operation,
        subscriptionId: item.subscriptionId,
        subscriptionVersion: version,
        locationId,
        environment,
      }),
    })
    const payload = await response.json().catch(() => null) as ActivationPayload | null
    return { ok: response.ok, payload }
  }
  async function post(operation: string, locationId: string) {
    if (version == null) return
    setBusy(true)
    try {
      if (operation === "evaluate") {
        const dev = await call("evaluate", locationId, "dev")
        const production = await call("evaluate", locationId, "production")
        setMessage("Readiness is shown for development and for production. Neither check turns live answering on.")
        setRequirements(null)
        setReports([
          { label: "Development", requirements: Array.isArray(dev.payload?.requirements) ? dev.payload.requirements : [] },
          { label: "Production", requirements: Array.isArray(production.payload?.requirements) ? production.payload.requirements : [] },
        ])
        setPreviewHtml(null)
        return
      }
      const result = await call(operation, locationId, "dev")
      setReports(null)
      setMessage(typeof result.payload?.message === "string" ? result.payload.message : "Activation stays closed.")
      setRequirements(Array.isArray(result.payload?.requirements) ? result.payload.requirements : null)
      setPreviewHtml(operation === "welcome" && result.ok && typeof result.payload?.html === "string" ? result.payload.html : null)
    } catch {
      setMessage("Activation stays closed. Reload the customer before trying again.")
      setReports(null)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section>
      <h3>Location controls</h3>
      <p className="muted">Suspend stops a new customer call for that location. Recover clears the suspension and revokes an open customer release. It does not turn live answering on. A customer release stays closed while the live-activation constraint is present. The activation note is a preview unless the template is separately approved, and approval does not send it. Production provider configuration stays unverified.</p>
      {item.locations.map(location => (
        <div key={location.locationId}>
          <p>{location.locationName}</p>
          <button type="button" disabled={busy || version == null} onClick={() => void post("evaluate", location.locationId)}>Check readiness</button>
          <button type="button" disabled={busy || version == null} onClick={() => void post("suspend", location.locationId)}>Suspend this location</button>
          <button type="button" disabled={busy || version == null} onClick={() => void post("recover", location.locationId)}>Recover this location</button>
          <button type="button" disabled={busy || version == null} onClick={() => void post("release", location.locationId)}>Customer release stays closed</button>
          <button type="button" disabled={busy || version == null} onClick={() => void post("welcome", location.locationId)}>Preview the activation note</button>
        </div>
      ))}
      {message ? <p>{message}</p> : null}
      {reports?.map(report => (
        <div key={report.label}>
          <h4>{report.label}</h4>
          {requirementList(report.requirements)}
        </div>
      ))}
      {requirements ? requirementList(requirements) : null}
      {previewHtml ? <iframe title="Activation note preview" sandbox="" srcDoc={previewHtml} style={{ width: "100%", minHeight: 320, border: "1px solid #dfe6df", background: "#fff" }} /> : null}
    </section>
  )
}

export function ActivationReadinessList({ readiness }: { readiness: ActivationReadiness | null | undefined }) {
  if (!readiness) return <p>Activation readiness is not available, so activation stays closed.</p>
  return (
    <>
      <p>Live activation stays closed. The receptionist is not answering calls.</p>
      {requirementList(readiness.requirements)}
    </>
  )
}

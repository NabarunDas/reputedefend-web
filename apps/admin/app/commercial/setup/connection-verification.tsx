"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import type { ActivationReadiness, ActivationRequirement, ConnectionLocation, SetupQueueItem } from "@/lib/commercial/setup-queue"
import { activationGroups, blockerLink, buildConnectionGuide, requirementStage, stageHref } from "@/lib/commercial/connection-guide"
import { providerConnectionAssistance } from "../../../../customer/lib/portal/telloya/call-forwarding-help"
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

  const guide = buildConnectionGuide(item, place.locationId)
  const blockers = place.releaseBlockers ?? []

  return (
    <form className="commercial-command connection-guide" onSubmit={event => event.preventDefault()}>
      {guide ? <ConnectionGuideSummary guide={guide} reference={item.reference} blockers={blockers} /> : null}
      {locations.length > 1 ? (
        <label>Location
          <select value={place.locationId} onChange={event => { setSelected(event.target.value); setMessage(null); setCallRef(""); setKey(crypto.randomUUID()) }}>
            {locations.map(location => <option key={location.locationId} value={location.locationId}>{location.locationName}</option>)}
          </select>
        </label>
      ) : null}
      {guide?.next.id === "line" || guide?.next.id === "instructions" ? (
        <PreparationPanel mode="primary" item={item} place={place} pending={pending} onDone={(text, nextTone) => { setMessage(text); setTone(nextTone); setKey(crypto.randomUUID()); router.refresh() }} />
      ) : null}
      {guide?.next.id === "share" && place.releaseReady && !place.releaseId ? (
        <ReleasePanel item={item} place={place} pending={pending} onReleased={(text, nextTone) => { setMessage(text); setTone(nextTone); setKey(crypto.randomUUID()); router.refresh() }} />
      ) : null}
      {guide?.next.id === "share" && blockers.length > 0 ? (
        <ul>
          {blockers.map(blocker => {
            const link = blockerLink(item.reference, blocker)
            return <li key={blocker}><Link href={link.href}>{link.label}</Link>. {releaseCopy[blocker] ?? "This release is not ready."}</li>
          })}
        </ul>
      ) : null}
      {guide?.next.id === "customer" ? <p>{guide.next.detail}</p> : null}
      {guide?.next.id === "assistance" ? <Notice tone="warning"><span>{guide.next.detail}</span> <a href={guide.helpHref} target="_blank" rel="noopener noreferrer">{guide.helpLabel} (new tab)</a></Notice> : null}
      {guide?.next.id === "evidence" ? <p>{guide.next.detail}</p> : null}
      {guide?.next.id === "readiness" ? <p><Link href={stageHref(item.reference, "activation")}>Review activation readiness</Link></p> : null}
      {place.verificationStatus === "failed" ? <Notice tone="warning"><span role="status">{place.failureReason === "incorrect_routing" ? "The controlled test call did not match this customer, location, number, or receptionist. Correct the forwarding or the provider binding, then record another failed check only against that test." : "The controlled test call did not complete. Ask the customer to check the forwarding condition, then record another check against that test."}</span></Notice> : null}
      {message ? <Notice tone={tone}><span role="status">{message}</span></Notice> : null}
      {guide && guide.completed.length > 0 ? (
        <details>
          <summary>Completed checks ({guide.completedCount})</summary>
          <ul>
            {guide.completed.map(entry => <li key={entry.id}><strong>{entry.title}.</strong> {entry.detail}</li>)}
            {guide.directTestRetained ? <li>The direct reachability test is already recorded. It is not forwarding verification, and it does not need to be repeated.</li> : null}
          </ul>
        </details>
      ) : null}
      <details>
        <summary>Technical diagnostics</summary>
        <p className="muted">{progress.dependency} A passed connection cannot be recorded until a call to the customer’s own number is shown to have been forwarded. This page does not place that call or change the customer’s telephone settings.</p>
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
          </section>
        ) : <p>No direct window is open.</p>}
        <TestNoticePanel item={item} place={place} pending={pending} onDone={(text, nextTone) => { setMessage(text); setTone(nextTone); setKey(crypto.randomUUID()); router.refresh() }} />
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
          <div><dt>Connection</dt><dd>{place.verificationStatus === "failed" ? "Failed" : place.verificationStatus === "forwarding_confirmed" ? "Customer says forwarding is configured. This is not verified forwarding." : place.verificationStatus === "withdrawn" ? "Customer withdrew the confirmation" : "Pending"}</dd></div>
        </dl>
        <PreparationPanel mode="diagnostics" item={item} place={place} pending={pending} onDone={(text, nextTone) => { setMessage(text); setTone(nextTone); setKey(crypto.randomUUID()); router.refresh() }} />
        <button type="button" disabled={pending || place.acceptanceStatus !== "accepted"} onClick={() => void send({ ...identity, operation: "confirm_forwarding" })}>Record the customer confirmation</button>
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
      </details>
    </form>
  )
}

function ConnectionGuideSummary({
  guide,
  reference,
  blockers,
}: {
  guide: NonNullable<ReturnType<typeof buildConnectionGuide>>
  reference: string
  blockers: string[]
}) {
  return (
    <section className="connection-guide-summary" aria-label="Connection readiness">
      <h3>Connection readiness</h3>
      <p><strong>{guide.completedCount} completed.</strong> {guide.outstandingCount} outstanding. Next: {guide.next.title}.</p>
      <p>{guide.next.detail}</p>
      {guide.next.href && guide.next.hrefLabel ? (
        guide.next.href.startsWith("/")
          ? <p><Link href={guide.next.href}>{guide.next.hrefLabel}</Link></p>
          : <p><a href={guide.next.href} target="_blank" rel="noopener noreferrer">{guide.next.hrefLabel} (new tab)</a></p>
      ) : null}
      {guide.groups.map(group => group.steps.length ? (
        <div key={group.owner}>
          <h4>{group.title}</h4>
          <ul>
            {group.steps.map(entry => <li key={entry.id}>{entry.state === "current" ? "Next: " : ""}{entry.title}. {entry.detail}</li>)}
          </ul>
        </div>
      ) : null)}
      {guide.next.id === "share" && blockers.length > 0 ? (
        <p>Open the blocking step: {blockers.map((blocker, index) => {
          const link = blockerLink(reference, blocker)
          return <span key={blocker}>{index ? ", " : ""}<Link href={link.href}>{link.label}</Link></span>
        })}.</p>
      ) : null}
      {guide.otherLocations.length > 0 ? (
        <p>{guide.otherLocations.filter(location => location.outstanding).length} other location{guide.otherLocations.length === 1 ? "" : "s"} still outstanding: {guide.otherLocations.map(location => location.locationName).join(", ")}.</p>
      ) : null}
    </section>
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
  mode,
}: {
  item: SetupQueueItem
  place: ConnectionLocation
  pending: boolean
  onDone: (message: string, tone: "success" | "danger") => void
  mode: "primary" | "diagnostics"
}) {
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const forwarding = item.forwardingProgress?.locations.find(location => location.locationId === place.locationId)
  const assistance = providerConnectionAssistance(forwarding?.carrierName ?? null)
  const [telephone, setTelephone] = useState(place.businessNumber ?? forwarding?.customerTelephone ?? "")
  const [instruction, setInstruction] = useState(place.instructionText && !/do not enable/i.test(place.instructionText) ? place.instructionText : safeInstruction(place.allocatedNumber))
  const [lineType, setLineType] = useState(assistance.suggestedLineType ?? "")
  const [revertNoted, setRevertNoted] = useState(false)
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
  if (mode === "primary") {
    return (
      <section>
        <h4>Record the connection instruction</h4>
        <p>This records the customer’s own number, the service type, and how to turn forwarding off. It does not change the telephone line, and it does not verify forwarding. {assistance.guide.providerLabel === "your telephone provider" ? "Record the telephone provider on the forwarding step first." : `Telephone provider: ${assistance.guide.providerLabel}.`}</p>
        <p><a href={assistance.guide.href} target="_blank" rel="noopener noreferrer">{assistance.guide.linkLabel} (new tab)</a></p>
        <label>Business number
          <input value={telephone} onChange={event => setTelephone(event.target.value)} autoComplete="off" placeholder="+441242555010" />
        </label>
        <label>Service type
          <select value={lineType} onChange={event => setLineType(event.target.value)}>
            <option value="">Choose the service type</option>
            <option value="landline">Landline</option>
            <option value="mobile">Mobile</option>
            <option value="voip">Business telephone system</option>
          </select>
        </label>
        <label>Instruction, including how to turn forwarding off
          <textarea value={instruction} onChange={event => setInstruction(event.target.value)} rows={5} />
        </label>
        <label><input type="checkbox" checked={revertNoted} onChange={event => setRevertNoted(event.target.checked)} /> The instruction includes the restoration step</label>
        <button type="button" disabled={pending || busy || place.acceptanceStatus !== "accepted" || !revertNoted || (lineType !== "landline" && lineType !== "mobile" && lineType !== "voip")} onClick={() => void post({
          operation: "record_preparation",
          customerTelephone: telephone.trim(),
          instructionText: instruction.trim(),
          provider: "twilio",
          lineType,
          revertRecorded: true,
        })}>Record the connection instruction</button>
        <p className="muted">The answering platform value sent with this record is the existing preparation check. It is not the customer’s telephone provider, and it does not turn managed telephony on.</p>
      </section>
    )
  }
  return (
    <section>
      <h4>Advanced telephone checks</h4>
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

function requirementList(requirements: Requirement[], reference: string | null) {
  const grouped = activationGroups(requirements as ActivationRequirement[])
  return (
    <div>
      <p><strong>{grouped.completed.length} completed.</strong> {grouped.outstanding.length} outstanding.{grouped.next ? ` Next: ${grouped.next.label}.` : ""}</p>
      {grouped.next ? <p>{grouped.next.explanation}</p> : null}
      {grouped.groups.map(group => group.requirements.length ? (
        <div key={group.owner}>
          <h5>{group.title}</h5>
          <ul>
            {group.requirements.map(requirement => {
              const stage = requirementStage(requirement.id)
              return (
                <li key={requirement.id}>
                  {stage && reference ? <Link href={stageHref(reference, stage)}>{requirement.label}</Link> : requirement.label}. {requirement.explanation}
                </li>
              )
            })}
          </ul>
        </div>
      ) : null)}
      {grouped.completed.length ? (
        <details>
          <summary>Completed checks ({grouped.completed.length})</summary>
          <dl className="evidence-dl">
            {grouped.completed.map(requirement => (
              <div key={requirement.id}>
                <dt>{requirement.label}</dt>
                <dd>Met. {requirement.explanation}</dd>
              </div>
            ))}
          </dl>
        </details>
      ) : null}
    </div>
  )
}

type ActivationPayload = { message?: string; requirements?: Requirement[]; html?: string; status?: string; templateStatus?: string; queued?: boolean; delivered?: boolean }

function readinessFailed(result: { ok: boolean; payload: ActivationPayload | null }): boolean {
  return !result.ok || !result.payload || !Array.isArray(result.payload.requirements) || result.payload.requirements.length === 0
}

export function TelloyaActivationControls({ item }: { item: SetupQueueItem }) {
  const [message, setMessage] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [requirements, setRequirements] = useState<Requirement[] | null>(null)
  const [reports, setReports] = useState<{ label: string; requirements: Requirement[] }[] | null>(null)
  const [previewHtml, setPreviewHtml] = useState<string | null>(null)
  const [previewState, setPreviewState] = useState<string | null>(null)
  const [hold, setHold] = useState<"unknown" | "closed" | "suspended">("unknown")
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
    setFailure(null)
    try {
      if (operation === "evaluate") {
        const dev = await call("evaluate", locationId, "dev")
        const production = await call("evaluate", locationId, "production")
        if (readinessFailed(dev) || readinessFailed(production)) {
          setReports(null)
          setRequirements(null)
          setFailure("Readiness could not be loaded. This is not an empty successful report. Live activation stays closed.")
          setMessage(null)
          return
        }
        setMessage("Readiness is shown for development and for production. Neither check turns live answering on.")
        setRequirements(null)
        setReports([
          { label: "Development", requirements: dev.payload?.requirements ?? [] },
          { label: "Production", requirements: production.payload?.requirements ?? [] },
        ])
        setHold(dev.payload?.status === "suspended" || production.payload?.status === "suspended" ? "suspended" : dev.payload?.status === "closed" ? "closed" : "unknown")
        setPreviewHtml(null)
        return
      }
      const result = await call(operation, locationId, "dev")
      if (operation === "welcome" && (!result.ok || typeof result.payload?.html !== "string")) {
        setFailure("The activation note could not be previewed. Nothing was queued and nothing was sent.")
        setPreviewHtml(null)
        setMessage(null)
        return
      }
      if (operation === "suspend" && result.ok && result.payload?.status === "suspended") setHold("suspended")
      if (operation === "recover" && result.ok && result.payload?.status === "closed") setHold("closed")
      setReports(null)
      setMessage(typeof result.payload?.message === "string" ? result.payload.message : "Activation stays closed.")
      setRequirements(Array.isArray(result.payload?.requirements) && result.payload.requirements.length > 0 ? result.payload.requirements : null)
      setPreviewHtml(operation === "welcome" && result.ok && typeof result.payload?.html === "string" ? result.payload.html : null)
      setPreviewState(operation === "welcome" && result.ok
        ? `${result.payload?.templateStatus === "APPROVED" ? "Approved template" : "Draft"}. ${result.payload?.queued ? "Queued." : "Not queued."} ${result.payload?.delivered ? "Delivered." : "Not sent."}`
        : null)
    } catch {
      setFailure("Activation stays closed. The readiness request failed. Reload the customer before trying again.")
      setReports(null)
      setMessage(null)
    } finally {
      setBusy(false)
    }
  }
  const reference = item.reference
  return (
    <section className="connection-guide">
      <h3>Activation readiness</h3>
      <p className="muted">Live activation stays closed. A customer release is not available while that constraint is present. The activation note stays a draft until the template is separately approved, and approval does not send it. Production provider configuration stays unverified.</p>
      <p>A customer release is not available.</p>
      {item.locations.map(location => (
        <div key={location.locationId}>
          <p>{location.locationName}</p>
          <button type="button" disabled={busy || version == null} onClick={() => void post("evaluate", location.locationId)}>Check readiness</button>
          <button type="button" disabled={busy || version == null} onClick={() => void post("welcome", location.locationId)}>Preview the activation note</button>
          {hold === "suspended" ? (
            <button type="button" disabled={busy || version == null} onClick={() => void post("recover", location.locationId)}>Recover this location</button>
          ) : null}
          {hold === "closed" ? (
            <details>
              <summary>Location hold</summary>
              <p className="muted">This location is not suspended. Suspend it only when a new customer call must be stopped. This does not activate the service.</p>
              <button type="button" disabled={busy || version == null} onClick={() => void post("suspend", location.locationId)}>Suspend this location</button>
            </details>
          ) : null}
        </div>
      ))}
      {failure ? <Notice tone="danger"><span role="alert">{failure}</span></Notice> : null}
      {message ? <p>{message}</p> : null}
      {reports?.map(report => (
        <div key={report.label}>
          <h4>{report.label}</h4>
          {requirementList(report.requirements, reference)}
        </div>
      ))}
      {requirements ? requirementList(requirements, reference) : null}
      {previewHtml ? (
        <div className="activation-preview">
          <p>{previewState ?? "Draft. Not queued. Not sent."}</p>
          <iframe title="Activation note preview" sandbox="" srcDoc={previewHtml} />
        </div>
      ) : null}
    </section>
  )
}

export function ActivationReadinessList({ readiness, reference = null }: { readiness: ActivationReadiness | null | undefined; reference?: string | null }) {
  if (!readiness) return <Notice tone="danger"><span role="alert">Activation readiness could not be loaded. This is not an empty successful report, and activation stays closed.</span></Notice>
  if (readiness.requirements.length === 0) return <Notice tone="danger"><span role="alert">The readiness report did not include any checks. This is not an empty successful report, and activation stays closed.</span></Notice>
  return (
    <>
      <p>Live activation stays closed. The receptionist is not answering calls.</p>
      {requirementList(readiness.requirements, reference)}
    </>
  )
}

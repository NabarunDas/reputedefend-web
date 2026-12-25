"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import type { ActivationReadiness, ActivationRequirement, ConnectionLocation, SetupQueueItem } from "@/lib/commercial/setup-queue"
import { activationGroups, blockerLink, buildConnectionGuide, requirementStage, stageHref } from "@/lib/commercial/connection-guide"
import { preparationFieldErrors } from "@/lib/commercial/connection-preparation"
import { providerConnectionAssistance, resolveCallForwardingGuide } from "../../../../customer/lib/portal/telloya/call-forwarding-help"
import { providerByName, providerLineType, selectableProviders, serviceNames, verifiedServiceGuidance } from "../../../../telloya/lib/call-forwarding/preparation-contract"
import { Notice } from "../../ui"
import { ManagedNumberSetupPanel } from "./managed-number-setup"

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
  if (item.connectionMethod === "managed_business_number") {
    return <ManagedRoutingVerification item={item} />
  }
  return <ForwardingConnectionVerification item={item} />
}

function ManagedRoutingVerification({ item }: { item: SetupQueueItem }) {
  const router = useRouter()
  const progress = item.connectionProgress
  const locations = progress?.locations ?? []
  const [selected, setSelected] = useState(locations[0]?.locationId ?? "")
  const place = locations.find(location => location.locationId === selected) ?? locations[0]
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<"success" | "warning" | "danger">("warning")
  const [busy, setBusy] = useState(false)
  return <>
    <Notice tone="warning">Managed routing verification is separate from call forwarding. Do not record a forwarded-call test for this customer.</Notice>
    <ManagedNumberSetupPanel item={item} />
    {place && item.subscriptionId && item.subscriptionVersion != null ? (
      <>
        {locations.length > 1 ? (
          <label>Location
            <select value={place.locationId} onChange={event => setSelected(event.target.value)}>
              {locations.map(location => (
                <option key={location.locationId} value={location.locationId}>{location.locationName}</option>
              ))}
            </select>
          </label>
        ) : null}
        {message ? <Notice tone={tone}>{message}</Notice> : null}
        <TestNoticePanel
          item={item}
          place={place}
          pending={busy}
          onBusy={setBusy}
          onDone={(text, nextTone) => { setMessage(text); setTone(nextTone); router.refresh() }}
        />
      </>
    ) : null}
  </>
}

function ForwardingConnectionVerification({ item }: { item: SetupQueueItem }) {
  const router = useRouter()
  const progress = item.connectionProgress
  const locations = progress?.locations ?? []
  const [selected, setSelected] = useState(locations[0]?.locationId ?? "")
  const place = locations.find(location => location.locationId === selected) ?? locations[0]
  const [callRef, setCallRef] = useState("")
  const [pending, setPending] = useState(false)
  const [busyPanels, setBusyPanels] = useState<Record<string, boolean>>({})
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
  const scope = `${place.locationId}:${place.configurationVersion}`
  const anyBusy = pending || Object.values(busyPanels).some(Boolean)
  const showProviderRead = blockers.includes("provider_admission") && guide?.next.id !== "assistance"
  const showBinding = blockers.includes("owner_binding") && guide?.next.id !== "assistance"
  function reportBusy(id: string, busy: boolean) {
    setBusyPanels(current => current[id] === busy ? current : { ...current, [id]: busy })
  }
  function chooseLocation(locationId: string) {
    if (anyBusy) return
    setSelected(locationId)
    setBusyPanels({})
    setMessage(null)
    setCallRef("")
    setKey(crypto.randomUUID())
  }

  return (
    <form className="commercial-command connection-guide" onSubmit={event => event.preventDefault()}>
      {guide ? <ConnectionGuideSummary guide={guide} item={item} blockers={blockers} /> : null}
      {locations.length > 1 ? (
        <label>Location
          <select value={place.locationId} disabled={anyBusy} onChange={event => chooseLocation(event.target.value)}>
            {locations.map(location => <option key={location.locationId} value={location.locationId}>{location.locationName}</option>)}
          </select>
        </label>
      ) : null}
      <PreparationPanel key={`${scope}:primary`} mode="primary" item={item} place={place} pending={anyBusy} onBusy={busy => reportBusy("primary", busy)} onDone={(text, nextTone) => { setMessage(text ? text : null); setTone(nextTone); if (!text) return; setKey(crypto.randomUUID()); router.refresh() }} />
      {showBinding ? (
        <BindingAction key={`${scope}:binding`} item={item} place={place} pending={anyBusy} onBusy={busy => reportBusy("binding", busy)} onDone={(text, nextTone) => { setMessage(text); setTone(nextTone); setKey(crypto.randomUUID()); router.refresh() }} />
      ) : null}
      {showProviderRead ? (
        <section id="provider-read" key={`${scope}:provider`}>
          <h4>Provider read</h4>
          <p>This is a Telloya system check. Record it only after reading the current DEV number. It does not verify forwarding, and it does not turn answering on.</p>
          <ProviderConfigurationPanel item={item} place={place} pending={anyBusy} onDone={text => { setMessage(text); setTone(text.startsWith("The DEV provider") ? "success" : "danger"); setKey(crypto.randomUUID()); router.refresh() }} />
        </section>
      ) : null}
      {guide?.next.id === "share" && place.releaseReady && !place.releaseId ? (
        <ReleasePanel key={`${scope}:release`} item={item} place={place} pending={anyBusy} onBusy={busy => reportBusy("release", busy)} onReleased={(text, nextTone) => { setMessage(text); setTone(nextTone); setKey(crypto.randomUUID()); router.refresh() }} />
      ) : null}
      {guide?.next.id === "share" && blockers.length > 0 ? (
        <ul>
          {blockers.map(blocker => <BlockerItem key={blocker} item={item} blocker={blocker} />)}
        </ul>
      ) : null}
      {guide?.next.id === "customer" ? <p>{guide.next.detail}</p> : null}
      {guide?.next.id === "assistance" ? <Notice tone="warning"><span>{guide.next.detail}</span> <a href={guide.helpHref} target="_blank" rel="noopener noreferrer">{guide.helpLabel} (new tab)</a></Notice> : null}
      {guide?.next.id === "evidence" ? <Notice tone="warning"><span>{guide.next.detail}</span></Notice> : null}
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
        <TestNoticePanel key={`${scope}:notice`} item={item} place={place} pending={anyBusy} onBusy={busy => reportBusy("notice", busy)} onDone={(text, nextTone) => { setMessage(text); setTone(nextTone); setKey(crypto.randomUUID()); router.refresh() }} />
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
          <div><dt>Connection</dt><dd>{place.verificationStatus === "failed" ? "Failed" : place.verificationStatus === "forwarding_confirmed" ? "Customer says forwarding is configured. This is not verified forwarding." : place.verificationStatus === "withdrawn" ? "Customer withdrew the confirmation" : place.guideAcknowledged ? "The customer acknowledged the provider guide. The answering number stays hidden. This is not a forwarding confirmation." : "Pending"}</dd></div>
        </dl>
        <PreparationPanel key={`${scope}:diagnostics`} mode="diagnostics" item={item} place={place} pending={anyBusy} showBinding={!showBinding} showProviderRead={!showProviderRead} onBusy={busy => reportBusy("diagnostics", busy)} onDone={(text, nextTone) => { setMessage(text); setTone(nextTone); setKey(crypto.randomUUID()); router.refresh() }} />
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

function BlockerItem({ item, blocker }: { item: SetupQueueItem; blocker: string }) {
  const link = blockerLink(item, blocker)
  const copy = releaseCopy[blocker] ?? "This release is not ready."
  return (
    <li>
      {link.href ? <Link href={link.href}>{link.label}</Link> : link.label}. {copy}
      {link.href ? "" : " This earlier step is already recorded, so opening it does not clear the blocker."}
    </li>
  )
}

function ConnectionGuideSummary({
  guide,
  item,
  blockers,
}: {
  guide: NonNullable<ReturnType<typeof buildConnectionGuide>>
  item: SetupQueueItem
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
          const link = blockerLink(item, blocker)
          return <span key={blocker}>{index ? ", " : ""}{link.href ? <Link href={link.href}>{link.label}</Link> : link.label}</span>
        })}.</p>
      ) : null}
      {guide.otherLocations.some(location => location.outstanding) ? (
        <p>{guide.otherLocations.filter(location => location.outstanding).length} other location{guide.otherLocations.filter(location => location.outstanding).length === 1 ? "" : "s"} still outstanding: {guide.otherLocations.filter(location => location.outstanding).map(location => location.locationName).join(", ")}.</p>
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
  revert_plan: "The shared instruction has no preparation contract for this service.",
  provider_line: "The telephone provider and line type are not recorded with the revert step.",
  owner_binding: "The allocated number is not tied to this customer and location.",
  provider_admission: "No current DEV provider-configuration read is recorded for this number, so the answering number stays hidden.",
}

function PreparationPanel({
  item,
  place,
  pending,
  onDone,
  onBusy,
  mode,
  showBinding = true,
  showProviderRead = true,
}: {
  item: SetupQueueItem
  place: ConnectionLocation
  pending: boolean
  onDone: (message: string, tone: "success" | "danger") => void
  onBusy?: (busy: boolean) => void
  mode: "primary" | "diagnostics"
  showBinding?: boolean
  showProviderRead?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const forwarding = item.forwardingProgress?.locations.find(location => location.locationId === place.locationId)
  const [carrier, setCarrier] = useState(forwarding?.carrierName ?? "")
  const [telephone, setTelephone] = useState(place.businessNumber ?? forwarding?.customerTelephone ?? "")
  const [activation, setActivation] = useState("")
  const [restoration, setRestoration] = useState("")
  const [lineType, setLineType] = useState("")
  const [serviceName, setServiceName] = useState("")
  const [otherName, setOtherName] = useState("")
  const [providerConfirmed, setProviderConfirmed] = useState(false)
  const [revertNoted, setRevertNoted] = useState(false)
  const [draftVersion, setDraftVersion] = useState<number | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [caller, setCaller] = useState("")
  const [evidenceRef, setEvidenceRef] = useState("")
  const dirty = useRef(false)
  function markBusy(next: boolean) {
    setBusy(next)
    onBusy?.(next)
  }
  function changeField(field: string, apply: (value: string) => void, value: string) {
    dirty.current = true
    apply(value)
    setErrors(current => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })
  }
  async function post(body: Record<string, unknown>) {
    markBusy(true)
    try {
      const response = await fetch("/api/commercial/telephone-test", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({
          subscriptionId: item.subscriptionId,
          subscriptionVersion: item.subscriptionVersion,
          locationId: place.locationId,
          configurationVersion: place.configurationVersion,
          allocatedNumber: place.allocatedNumber,
          ...body,
        }),
      })
      const payload = await response.json().catch(() => null) as { message?: string; error?: string; fields?: Record<string, string>; draftVersion?: number; mode?: string } | null
      if (payload?.fields && typeof payload.fields === "object") setErrors(payload.fields)
      else if (response.ok) setErrors({})
      if (response.ok && payload?.mode === "draft" && typeof payload.draftVersion === "number") setDraftVersion(payload.draftVersion)
      if (response.ok && payload?.mode === "record") setDraftVersion(null)
      const serverText = typeof payload?.message === "string" ? payload.message : typeof payload?.error === "string" ? payload.error : null
      const fallback = body.operation === "save_preparation_draft"
        ? "The draft could not be saved."
        : "The telephone step could not be recorded."
      const base = serverText ?? (response.status === 401 ? "Staff sign-in is required." : fallback)
      const text = response.ok || /not verified|not released/i.test(base)
        ? base
        : `${base.replace(/\.$/, "")}. Nothing was released, and forwarding is not verified.`
      onDone(text, response.ok ? "success" : "danger")
      if (!uncertain(response.status)) setKey(crypto.randomUUID())
    } catch {
      const fallback = body.operation === "save_preparation_draft"
        ? "The draft could not be saved. Nothing was released, and forwarding is not verified."
        : "The telephone step could not be recorded. Nothing was released, and forwarding is not verified."
      onDone(fallback, "danger")
    } finally {
      markBusy(false)
    }
  }
  useEffect(() => {
    if (mode !== "primary") return
    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch("/api/commercial/telephone-test", {
          method: "POST",
          headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
          body: JSON.stringify({
            operation: "read_preparation_draft",
            subscriptionId: item.subscriptionId,
            subscriptionVersion: item.subscriptionVersion,
            locationId: place.locationId,
            configurationVersion: place.configurationVersion,
          }),
          signal: controller.signal,
        })
        const payload = await response.json().catch(() => null) as { found?: boolean; draftVersion?: number | null; draft?: Record<string, unknown> | null; message?: string; error?: string } | null
        if (!response.ok) {
          if (!controller.signal.aborted && !dirty.current) {
            const serverText = typeof payload?.message === "string" ? payload.message : typeof payload?.error === "string" ? payload.error : null
            setLoadError(serverText ?? "The draft could not be loaded. Nothing was released, and forwarding is not verified.")
          }
          return
        }
        if (!dirty.current) setLoadError(null)
        if (payload?.found !== true || dirty.current) return
        const draft = payload.draft ?? {}
        setDraftVersion(typeof payload.draftVersion === "number" ? payload.draftVersion : null)
        setCarrier(typeof draft.carrierName === "string" ? draft.carrierName : "")
        setTelephone(typeof draft.businessNumber === "string" ? draft.businessNumber : "")
        setLineType(draft.lineType === "landline" || draft.lineType === "mobile" || draft.lineType === "voip" ? draft.lineType : "")
        setActivation(typeof draft.activationText === "string" ? draft.activationText : "")
        setRestoration(typeof draft.restorationText === "string" ? draft.restorationText : "")
      } catch {
        if (!controller.signal.aborted && !dirty.current) setLoadError("The draft could not be loaded. Nothing was released, and forwarding is not verified.")
      }
    })()
    return () => controller.abort()
  }, [mode, item.subscriptionId, item.subscriptionVersion, place.locationId, place.configurationVersion])
  const test = place.telephoneTest
  function fieldError(field: string) {
    return errors[field] ? <p className="field-error" id={`${field}-error`}>{errors[field]}</p> : null
  }
  if (mode === "primary") {
    const providers = selectableProviders()
    const selected = providerByName(carrier)
    const choosingOther = carrier.trim().toLowerCase() === "other"
    const services = selected ? serviceNames(selected.slug) : []
    const guidance = selected && serviceName ? verifiedServiceGuidance(selected.slug, serviceName) : null
    const guide = resolveCallForwardingGuide(selected?.name ?? (choosingOther ? null : carrier))
    const described = (field: string) => errors[field] ? `${field}-error` : undefined
    function saveDraft() {
      const next = preparationFieldErrors({
        carrierName: carrier,
        customerTelephone: telephone,
        lineType,
        activationText: activation,
        restorationText: restoration,
        allocatedNumber: place.allocatedNumber,
      }, "draft")
      setErrors(next)
      if (Object.keys(next).length > 0) {
        onDone("", "danger")
        return
      }
      void post({
        operation: "save_preparation_draft",
        carrierName: carrier.trim(),
        customerTelephone: telephone.trim(),
        activationText: activation.trim(),
        restorationText: restoration.trim(),
        lineType,
        draftVersion,
      })
    }
    function shareGuide() {
      const next: Record<string, string> = {}
      const numberError = preparationFieldErrors({ customerTelephone: telephone, allocatedNumber: place.allocatedNumber }, "record").customerTelephone
      if (numberError) next.customerTelephone = numberError
      const providerName = choosingOther ? otherName.trim() : carrier.trim()
      if (!carrier.trim()) next.carrierName = "Choose the customer's telephone provider."
      else if (!selected && !choosingOther) next.carrierName = "Choose a listed provider, or Other."
      else if (choosingOther && !providerName) next.carrierName = "Enter the customer's telephone provider."
      else if (providerName.length > 80) next.carrierName = "Use the provider name in 80 characters or fewer."
      if (selected && !serviceName) next.serviceName = "Choose the customer's service."
      if (!selected && !lineType) next.lineType = "Choose landline, mobile, or business telephone system."
      setErrors(next)
      if (Object.keys(next).length > 0) {
        onDone("", "danger")
        return
      }
      void post({
        operation: "share_connection_guide",
        carrierName: providerName,
        customerTelephone: telephone.trim(),
        lineType: selected ? providerLineType(selected.slug) : lineType,
        serviceName: selected ? serviceName : undefined,
        draftVersion,
      })
    }
    function preparePublished() {
      if (!selected || !guidance) return
      const numberError = preparationFieldErrors({ customerTelephone: telephone, allocatedNumber: place.allocatedNumber }, "record").customerTelephone
      const next: Record<string, string> = {}
      if (numberError) next.customerTelephone = numberError
      setErrors(next)
      if (Object.keys(next).length > 0) {
        onDone("", "danger")
        return
      }
      void post({
        operation: "record_preparation",
        carrierName: selected.name,
        customerTelephone: telephone.trim(),
        activationText: guidance.activationTemplate,
        restorationText: guidance.restoration,
        provider: "twilio",
        lineType: guidance.lineType,
        revertRecorded: true,
        providerConfirmed: true,
        restorationConfirmed: true,
        evidenceBasis: "catalogue",
        accountAttested: true,
        catalogueSlug: guidance.slug,
        serviceName: guidance.serviceName,
      })
    }
    function recordAssisted() {
      const assistedCarrier = choosingOther ? otherName.trim() : carrier.trim()
      const assistedLine = guidance?.lineType ?? providerConnectionAssistance(assistedCarrier).suggestedLineType ?? lineType
      const next = preparationFieldErrors({
        carrierName: assistedCarrier || carrier,
        customerTelephone: telephone,
        lineType: assistedLine,
        activationText: activation,
        restorationText: restoration,
        providerConfirmed,
        restorationConfirmed: revertNoted,
        allocatedNumber: place.allocatedNumber,
      }, "record")
      if (!assistedCarrier || assistedCarrier.toLowerCase() === "other") next.carrierName = "Enter the customer's telephone provider."
      setErrors(next)
      if (Object.keys(next).length > 0) {
        onDone("", "danger")
        return
      }
      void post({
        operation: "record_preparation",
        carrierName: assistedCarrier,
        customerTelephone: telephone.trim(),
        activationText: activation.trim(),
        restorationText: restoration.trim(),
        provider: "twilio",
        lineType: assistedLine,
        revertRecorded: true,
        providerConfirmed: true,
        restorationConfirmed: true,
        evidenceBasis: "assisted",
      })
    }
    return (
      <section id="connection-record" className="connection-record">
        <h4>Telephone connection</h4>
        {loadError ? <p className="field-error" role="alert">{loadError}</p> : null}
        <p>The customer confirms the business number and provider in the portal. The matching guide appears there. The answering number stays hidden until a safe connection test is ready, nothing is emailed, and answering stays off.</p>
        <label htmlFor="connection-number">Business number</label>
        <input id="connection-number" value={telephone} aria-invalid={errors.customerTelephone ? true : undefined} aria-describedby={described("customerTelephone")} onChange={event => changeField("customerTelephone", setTelephone, event.target.value)} autoComplete="off" placeholder="+441242555010" />
        <p className="field-example">Example: +441242555010. This is the customer’s existing business number.</p>
        {fieldError("customerTelephone")}
        <label htmlFor="connection-carrier">Telephone provider</label>
        <input id="connection-carrier" list="connection-providers" value={carrier} aria-invalid={errors.carrierName ? true : undefined} aria-describedby={described("carrierName")} onChange={event => { setServiceName(""); changeField("carrierName", setCarrier, event.target.value) }} autoComplete="off" placeholder="Search providers" />
        <datalist id="connection-providers">
          {providers.map(provider => <option key={provider.slug} value={provider.name} />)}
          <option value="Other" />
        </datalist>
        <p className="field-help">Search the published providers. Choose Other when the provider is not listed. The provider name alone does not show that a plan can forward calls.</p>
        {fieldError("carrierName")}
        {choosingOther ? (
          <>
            <label htmlFor="connection-other">Provider name</label>
            <input id="connection-other" value={otherName} aria-invalid={errors.carrierName ? true : undefined} onChange={event => { dirty.current = true; setOtherName(event.target.value) }} autoComplete="off" placeholder="The company that provides this number" />
          </>
        ) : null}
        <label htmlFor="connection-line">{selected ? "Service" : "Service type"}</label>
        {selected ? (
          <select id="connection-line" value={serviceName} aria-invalid={errors.serviceName ? true : undefined} aria-describedby={described("serviceName")} onChange={event => { dirty.current = true; setServiceName(event.target.value); setErrors(current => { if (!current.serviceName) return current; const next = { ...current }; delete next.serviceName; return next }) }}>
            <option value="">Choose the service</option>
            {services.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        ) : (
          <select id="connection-line" value={lineType} aria-invalid={errors.lineType ? true : undefined} aria-describedby={described("lineType")} onChange={event => changeField("lineType", setLineType, event.target.value)}>
            <option value="">Choose the service type</option>
            <option value="landline">Landline</option>
            <option value="mobile">Mobile</option>
            <option value="voip">Business telephone system</option>
          </select>
        )}
        <p className="field-help">{guidance ? "This service has a published guide and a published way to restore the previous setting. The customer sees that guide after saving the service. Saving does not release the answering number." : "The customer follows the provider guide and can ask for help in the portal. The answering number stays hidden."}</p>
        {fieldError("serviceName")}
        {fieldError("lineType")}
        <p id="connection-allocated"><span className="field-help">Assigned Telloya number</span><br /><strong>{place.allocatedNumber ?? "Not assigned yet"}</strong></p>
        <p><a href={guide.href} target="_blank" rel="noopener noreferrer">{guide.linkLabel} (new tab)</a></p>
        {errors.allocatedNumber ? <p className="field-error">{errors.allocatedNumber}</p> : null}
        <details>
          <summary>Assisted connection</summary>
          <p className="field-help">The customer normally saves the provider in the portal and the guide appears there. Use these actions only when staff must record the same guide or a published service for a later test. Neither action releases the answering number.</p>
          <div className="button-row">
            <button type="button" disabled={pending || busy} onClick={shareGuide}>Share connection guide</button>
          </div>
          {guidance ? (
            <div className="button-row">
              <button type="button" disabled={pending || busy} onClick={preparePublished}>Prepare this published service for a later test</button>
            </div>
          ) : null}
          <p className="field-help">Use this only when the published guide does not cover the customer’s service. These notes stay with Telloya. They do not send the number, and they do not verify forwarding.</p>
          <label htmlFor="connection-activation">Forwarding steps</label>
          <textarea id="connection-activation" value={activation} aria-invalid={errors.activationText ? true : undefined} aria-describedby={described("activationText")} onChange={event => changeField("activationText", setActivation, event.target.value)} rows={3} />
          {fieldError("activationText")}
          <label htmlFor="connection-restoration">Restoration steps</label>
          <textarea id="connection-restoration" value={restoration} aria-invalid={errors.restorationText ? true : undefined} aria-describedby={described("restorationText")} onChange={event => changeField("restorationText", setRestoration, event.target.value)} rows={3} />
          <p className="field-example">Write the steps that return the line to the previous setting. A stock phrase is not required.</p>
          {fieldError("restorationText")}
          <label className="checkbox"><input type="checkbox" checked={providerConfirmed} aria-invalid={errors.providerConfirmed ? true : undefined} onChange={event => { dirty.current = true; setProviderConfirmed(event.target.checked) }} /> This is the customer’s telephone provider</label>
          {fieldError("providerConfirmed")}
          <label className="checkbox"><input type="checkbox" checked={revertNoted} aria-invalid={errors.restorationConfirmed ? true : undefined} onChange={event => { dirty.current = true; setRevertNoted(event.target.checked) }} /> These steps restore the previous setting</label>
          {fieldError("restorationConfirmed")}
          <div className="button-row">
            <button type="button" disabled={pending || busy} onClick={saveDraft}>Save draft</button>
            <button type="button" disabled={pending || busy} onClick={recordAssisted}>Record assisted instructions</button>
          </div>
        </details>
      </section>
    )
  }
  return (
    <section>
      <h4>Advanced telephone checks</h4>
      {showBinding ? (
        <div id="binding">
          <h4>Number binding</h4>
          <p>This is a Telloya system check. Registering an inactive binding uses the existing number owner. It does not verify forwarding.</p>
          <button type="button" disabled={pending || busy} onClick={() => void post({ operation: "reconcile_binding" })}>Register inactive binding</button>
        </div>
      ) : null}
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
      {showProviderRead ? (
        <div id="provider-read">
          <h4>Provider read</h4>
          <p>This is a Telloya system check. Record it only after reading the current DEV number. It does not verify forwarding.</p>
          <ProviderConfigurationPanel item={item} place={place} pending={pending || busy} onDone={text => onDone(text, text.startsWith("The DEV provider") ? "success" : "danger")} />
        </div>
      ) : null}
      <h4>Forwarded connection test</h4>
      <p>The answering number is released automatically when the current allocation, provider admission, and isolated test number are ready. This page does not start a call and does not release the number by itself.</p>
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

function BindingAction({
  item,
  place,
  pending,
  onBusy,
  onDone,
}: {
  item: SetupQueueItem
  place: ConnectionLocation
  pending: boolean
  onBusy?: (busy: boolean) => void
  onDone: (message: string, tone: "success" | "danger") => void
}) {
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState(() => crypto.randomUUID())
  async function register() {
    setBusy(true)
    onBusy?.(true)
    try {
      const response = await fetch("/api/commercial/telephone-test", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({
          operation: "reconcile_binding",
          subscriptionId: item.subscriptionId,
          subscriptionVersion: item.subscriptionVersion,
          locationId: place.locationId,
          configurationVersion: place.configurationVersion,
        }),
      })
      const payload = await response.json().catch(() => null) as { message?: string } | null
      const text = typeof payload?.message === "string" ? payload.message : "The number binding could not be recorded. Reload the customer before trying again."
      onDone(text, response.ok ? "success" : "danger")
      if (!uncertain(response.status)) setKey(crypto.randomUUID())
    } catch {
      onDone("The number binding could not be recorded. Reload the customer before trying again.", "danger")
    } finally {
      setBusy(false)
      onBusy?.(false)
    }
  }
  return (
    <section id="binding">
      <h4>Number binding</h4>
      <p>This is a Telloya system check. Registering an inactive binding uses the existing number owner. It does not verify forwarding, and it does not turn answering on.</p>
      <button type="button" disabled={pending || busy} onClick={() => void register()}>Register inactive binding</button>
    </section>
  )
}

function ReleasePanel({
  item,
  place,
  pending: _pending,
  onBusy: _onBusy,
  onReleased: _onReleased,
}: {
  item: SetupQueueItem
  place: ConnectionLocation
  pending: boolean
  onBusy?: (busy: boolean) => void
  onReleased: (message: string, tone: "success" | "danger") => void
}) {
  if (place.releaseReady == null && !place.releaseId) return null
  const blockers = place.releaseBlockers ?? []
  return (
    <section>
      <h4>Controlled-test release</h4>
      <p>Releasing the answering number lets the customer see it and confirm forwarding. It does not prove that a call to the customer’s own number was forwarded, and it does not turn live answering on.</p>
      {place.releaseId ? <p role="status">This allocation and instruction are released. The customer can see the answering number.</p> : null}
      {blockers.length ? (
        <ul>
          {blockers.map(blocker => <BlockerItem key={blocker} item={item} blocker={blocker} />)}
        </ul>
      ) : null}
      {place.releaseReady && !place.releaseId ? (
        <p role="status">The answering number is released automatically when this location passes the safe connection checks. This page does not release it.</p>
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
  onBusy,
  onDone,
}: {
  item: SetupQueueItem
  place: ConnectionLocation
  pending: boolean
  onBusy?: (busy: boolean) => void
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
    onBusy?.(true)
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
      onBusy?.(false)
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
          <div><dt>Recipient check</dt><dd>{shown.recipientAllowlisted ? "Verified customer email" : "Not the verified customer email"}</dd></div>
          <div><dt>Dispatch</dt><dd>{shown.dispatchReady ? "Not paused" : "Paused. Queueing is allowed. Sending is held."}</dd></div>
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

type ActivationPayload = {
  message?: string
  requirements?: Requirement[]
  html?: string
  status?: string
  templateStatus?: string
  queued?: boolean
  delivered?: boolean
  nextAction?: string
  reason?: string
  live?: boolean
  admissionMode?: string
  grantOpen?: boolean
  unmetRequirement?: string
}

function readinessFailed(result: { ok: boolean; payload: ActivationPayload | null }): boolean {
  return !result.ok || !result.payload || !Array.isArray(result.payload.requirements) || result.payload.requirements.length === 0
}

function LocationActivation({
  item,
  locationId,
  locationName,
}: {
  item: SetupQueueItem
  locationId: string
  locationName: string
}) {
  const [message, setMessage] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [requirements, setRequirements] = useState<Requirement[] | null>(null)
  const [reports, setReports] = useState<{ label: string; requirements: Requirement[] }[] | null>(null)
  const [previewHtml, setPreviewHtml] = useState<string | null>(null)
  const [previewState, setPreviewState] = useState<string | null>(null)
  const [hold, setHold] = useState<"unknown" | "closed" | "suspended" | "live">("unknown")
  const [confirmSuspend, setConfirmSuspend] = useState(false)
  const [confirmRecover, setConfirmRecover] = useState(false)
  const [confirmGrant, setConfirmGrant] = useState(false)
  const [confirmRelease, setConfirmRelease] = useState(false)
  const [confirmRevoke, setConfirmRevoke] = useState(false)
  const [confirmExpire, setConfirmExpire] = useState(false)
  const [grantOpen, setGrantOpen] = useState(false)
  const [grantNote, setGrantNote] = useState("Authorised DEV operational testing. Direct dial. No forwarding evidence.")
  const [grantCaller, setGrantCaller] = useState("")
  const [grantHours, setGrantHours] = useState("24")
  const [busy, setBusy] = useState(false)
  const version = item.subscriptionVersion
  function clearHold() {
    setHold("unknown")
    setReports(null)
    setRequirements(null)
    setPreviewHtml(null)
    setPreviewState(null)
    setConfirmSuspend(false)
    setConfirmRecover(false)
    setConfirmGrant(false)
    setConfirmRelease(false)
    setConfirmRevoke(false)
    setConfirmExpire(false)
    setGrantOpen(false)
  }
  async function call(operation: string, environment: "dev" | "production", extra: Record<string, unknown> = {}) {
    const response = await fetch("/api/commercial/telloya-activation", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
      body: JSON.stringify({
        operation,
        subscriptionId: item.subscriptionId,
        subscriptionVersion: version,
        locationId,
        environment,
        ...extra,
      }),
    })
    const payload = await response.json().catch(() => null) as ActivationPayload | null
    return { ok: response.ok, payload, locationId }
  }
  async function post(operation: string) {
    if (version == null) return
    if (operation === "suspend" && !confirmSuspend) return
    if (operation === "recover" && !confirmRecover) return
    if (operation === "grant" && !confirmGrant) return
    if (operation === "release" && !confirmRelease) return
    if (operation === "revoke" && !confirmRevoke) return
    if (operation === "expire" && !confirmExpire) return
    setBusy(true)
    setFailure(null)
    try {
      if (operation === "evaluate") {
        const dev = await call("evaluate", "dev")
        const production = await call("evaluate", "production")
        if (dev.locationId !== locationId || production.locationId !== locationId || readinessFailed(dev) || readinessFailed(production)) {
          clearHold()
          setFailure("Readiness could not be loaded. This is not an empty successful report. Live activation stays closed.")
          setMessage(null)
          return
        }
        const next = [dev.payload?.nextAction, production.payload?.nextAction].find(value => typeof value === "string" && value.length > 0)
        const live = dev.payload?.live === true || dev.payload?.status === "live"
        setMessage(live
          ? "Readiness is shown for development and for production. Development is on authorised DEV operational testing. That is not verified production forwarding."
          : next
            ? `Readiness is shown for development and for production. Next: ${next} Production forwarding stays unverified until it is separately evidenced.`
            : "Readiness is shown for development and for production. Production forwarding stays unverified until it is separately evidenced.")
        setRequirements(null)
        setPreviewHtml(null)
        setPreviewState(null)
        setConfirmSuspend(false)
        setConfirmRecover(false)
        setReports([
          { label: "Development", requirements: dev.payload?.requirements ?? [] },
          { label: "Production", requirements: production.payload?.requirements ?? [] },
        ])
        setHold(dev.payload?.status === "suspended" || production.payload?.status === "suspended"
          ? "suspended"
          : live
            ? "live"
            : "closed")
        setGrantOpen(dev.payload?.grantOpen === true)
        return
      }
      const extra = operation === "grant"
        ? {
          note: grantNote,
          authorisedFromE164: grantCaller,
          expiresAt: new Date(Date.now() + Math.min(72, Math.max(1, Number(grantHours) || 24)) * 60 * 60 * 1000).toISOString(),
        }
        : {}
      const result = await call(operation, "dev", extra)
      if (result.locationId !== locationId) return
      if (operation === "welcome" && (!result.ok || typeof result.payload?.html !== "string")) {
        setFailure("The activation note could not be previewed. Nothing was queued and nothing was sent.")
        setPreviewHtml(null)
        setPreviewState(null)
        setMessage(null)
        return
      }
      if (!result.ok) {
        setFailure(typeof result.payload?.message === "string" ? result.payload.message : "Activation stays closed. The request failed.")
        setMessage(null)
        setRequirements(Array.isArray(result.payload?.requirements) && result.payload.requirements.length > 0 ? result.payload.requirements : null)
        return
      }
      if (operation === "suspend" && result.payload?.status === "suspended") {
        setHold("suspended")
        setConfirmSuspend(false)
        setConfirmRecover(false)
      }
      if (operation === "recover" && result.payload?.status === "closed") {
        setHold("closed")
        setConfirmSuspend(false)
        setConfirmRecover(false)
      }
      if (result.payload?.status === "granted") {
        setHold("closed")
        setGrantOpen(true)
        setConfirmGrant(false)
        setConfirmRelease(true)
      }
      if (result.payload?.status === "live" || result.payload?.live === true) {
        setHold("live")
        setGrantOpen(true)
        setConfirmRelease(false)
      }
      if (result.payload?.status === "revoked" || result.payload?.status === "expired") {
        setHold("closed")
        setGrantOpen(false)
        setConfirmRevoke(false)
        setConfirmExpire(false)
      }
      setReports(null)
      setMessage(typeof result.payload?.message === "string" ? result.payload.message : "Activation stays closed.")
      setRequirements(Array.isArray(result.payload?.requirements) && result.payload.requirements.length > 0 ? result.payload.requirements : null)
      setPreviewHtml(operation === "welcome" && typeof result.payload?.html === "string" ? result.payload.html : null)
      setPreviewState(operation === "welcome"
        ? `${result.payload?.templateStatus === "APPROVED" ? "Approved template" : "Draft"}. ${result.payload?.queued ? "Queued." : "Not queued."} ${result.payload?.delivered ? "Delivered." : "Not sent."}`
        : null)
    } catch {
      clearHold()
      setFailure("Activation stays closed. The readiness request failed. Reload the customer before trying again.")
      setMessage(null)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      <h4>{locationName}</h4>
      <button type="button" disabled={busy || version == null} onClick={() => void post("evaluate")}>Check readiness for {locationName}</button>
      <button type="button" disabled={busy || version == null} onClick={() => void post("welcome")}>Preview the activation note for {locationName}</button>
      {hold === "suspended" ? (
        <div>
          <label><input type="checkbox" checked={confirmRecover} onChange={event => setConfirmRecover(event.target.checked)} /> Confirm recovery for {locationName}. This clears the suspension and revokes open releases. It does not activate the service.</label>
          <button type="button" disabled={busy || version == null || !confirmRecover} onClick={() => void post("recover")}>Recover {locationName}</button>
        </div>
      ) : null}
      {hold === "live" ? (
        <div>
          <p>This location is live for authorised DEV operational testing. Verified production forwarding is not in place.</p>
          <label><input type="checkbox" checked={confirmRevoke} onChange={event => setConfirmRevoke(event.target.checked)} /> Confirm revoke for {locationName}. New calls will be refused. An admitted call can still finish.</label>
          <button type="button" disabled={busy || version == null || !confirmRevoke} onClick={() => void post("revoke")}>Revoke DEV testing for {locationName}</button>
        </div>
      ) : null}
      {hold === "closed" ? (
        <details>
          <summary>DEV operational grant for {locationName}</summary>
          <p className="muted">This grants bounded DEV direct-dial testing of the allocated number. It does not record forwarding evidence and it is not production activation.</p>
          <label>Authorised test caller (E.164)<input value={grantCaller} onChange={event => setGrantCaller(event.target.value)} inputMode="tel" autoComplete="off" /></label>
          <label>Hours until expiry<input value={grantHours} onChange={event => setGrantHours(event.target.value)} inputMode="numeric" /></label>
          <label>Note<textarea value={grantNote} onChange={event => setGrantNote(event.target.value)} rows={3} /></label>
          <label><input type="checkbox" checked={confirmGrant} onChange={event => setConfirmGrant(event.target.checked)} /> Confirm the DEV grant for {locationName}. Production forwarding stays unverified.</label>
          <button type="button" disabled={busy || version == null || !confirmGrant || grantCaller.trim().length < 8} onClick={() => void post("grant")}>Grant DEV testing for {locationName}</button>
          <label><input type="checkbox" checked={confirmRelease} onChange={event => setConfirmRelease(event.target.checked)} /> Confirm activation for {locationName} after a current DEV grant. This is not verified production forwarding.</label>
          <button type="button" disabled={busy || version == null || !confirmRelease} onClick={() => void post("release")}>Activate DEV testing for {locationName}</button>
          {grantOpen ? (
            <>
              <p>An authorised DEV operational grant is open. Unsuccessful and expired grants cannot admit calls.</p>
              <label><input type="checkbox" checked={confirmRevoke} onChange={event => setConfirmRevoke(event.target.checked)} /> Confirm revoke for {locationName}. New calls will be refused. An admitted call can still finish.</label>
              <button type="button" disabled={busy || version == null || !confirmRevoke} onClick={() => void post("revoke")}>Revoke DEV grant for {locationName}</button>
              <label><input type="checkbox" checked={confirmExpire} onChange={event => setConfirmExpire(event.target.checked)} /> Confirm expiry for {locationName}. New calls will be refused. An admitted call can still finish.</label>
              <button type="button" disabled={busy || version == null || !confirmExpire} onClick={() => void post("expire")}>Expire DEV grant for {locationName}</button>
            </>
          ) : null}
        </details>
      ) : null}
      {hold === "closed" ? (
        <details>
          <summary>Location hold for {locationName}</summary>
          <p className="muted">This location is not suspended. Suspend it only when a new customer call must be stopped. This does not activate the service.</p>
          <label><input type="checkbox" checked={confirmSuspend} onChange={event => setConfirmSuspend(event.target.checked)} /> Confirm suspend for {locationName}. A new customer call will be refused.</label>
          <button type="button" disabled={busy || version == null || !confirmSuspend} onClick={() => void post("suspend")}>Suspend {locationName}</button>
        </details>
      ) : null}
      {failure ? <Notice tone="danger"><span role="alert">{failure}</span></Notice> : null}
      {message ? <p>{message}</p> : null}
      {reports?.map(report => (
        <div key={report.label}>
          <h5>{report.label}</h5>
          {requirementList(report.requirements, item.reference)}
        </div>
      ))}
      {requirements ? requirementList(requirements, item.reference) : null}
      {previewHtml ? (
        <div className="activation-preview">
          <p>{previewState ?? "Draft. Not queued. Not sent."}</p>
          <iframe title={`Activation note preview for ${locationName}`} sandbox="" srcDoc={previewHtml} />
        </div>
      ) : null}
    </div>
  )
}

export function TelloyaActivationControls({ item }: { item: SetupQueueItem }) {
  const router = useRouter()
  const progress = item.connectionProgress
  const locations = progress?.locations ?? []
  const [selected, setSelected] = useState(locations[0]?.locationId ?? item.locations[0]?.locationId ?? "")
  const place = locations.find(location => location.locationId === selected) ?? locations[0]
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<"success" | "warning" | "danger">("warning")
  const [busy, setBusy] = useState(false)
  return (
    <section className="connection-guide">
      <h3>Activation readiness</h3>
      <p className="muted">Authorised DEV operational testing uses a named grant, a bounded expiry, and the allocated number. It is not verified production forwarding. The live-on activation note stays a draft until the template is separately approved, and approval does not send it. Production provider configuration stays unverified.</p>
      <p>DEV operational testing and verified production forwarding are separate. Production stays closed without production evidence.</p>
      {item.connectionMethod === "managed_business_number" && place && item.subscriptionId && item.subscriptionVersion != null ? (
        <>
          {locations.length > 1 ? (
            <label>Location
              <select value={place.locationId} onChange={event => setSelected(event.target.value)}>
                {locations.map(location => (
                  <option key={location.locationId} value={location.locationId}>{location.locationName}</option>
                ))}
              </select>
            </label>
          ) : null}
          {message ? <Notice tone={tone}>{message}</Notice> : null}
          <TestNoticePanel
            item={item}
            place={place}
            pending={busy}
            onBusy={setBusy}
            onDone={(text, nextTone) => { setMessage(text); setTone(nextTone); router.refresh() }}
          />
        </>
      ) : null}
      {item.locations.map(location => (
        <LocationActivation key={location.locationId} item={item} locationId={location.locationId} locationName={location.locationName} />
      ))}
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

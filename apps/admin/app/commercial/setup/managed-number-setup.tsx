"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"
import { formatAllowanceDuration } from "@/lib/commercial/usage-duration"
import { Notice } from "../../ui"

type Prerequisite = { code?: string; message?: string }
type ObservationFacet = "ai_fallback" | "caller_identity" | "two_way_audio"

type RoutingCall = {
  callId?: string
  outcome?: string
  durationSeconds?: number
  retellConnected?: boolean
  startedAt?: string
  recordedFacets?: unknown
  eligibleFacets?: unknown
}

type RoutingFacet = { facet?: string; callId?: string }

type SetupRead = {
  status?: string
  message?: string
  recordVersion?: number
  preferredDiallingArea?: string
  destinationMobileE164?: string | null
  assignedNumberE164?: string | null
  providerAllocationRef?: string
  configurationStatus?: "pending" | "configured"
  testResult?: "pending" | "passed" | "failed"
  routingTestStatus?: string | null
  routingTestExpiresAt?: string | null
  routingTestCallerE164?: string | null
  providerVerified?: boolean
  providerSource?: string | null
  agentRef?: string | null
  agentVersion?: number | null
  locationId?: string
  routingEvidenceComplete?: boolean
  routingFacets?: RoutingFacet[]
  routingCalls?: RoutingCall[]
  missingPrerequisites?: Prerequisite[]
  complete?: boolean
  facet?: string
}

const OBSERVATION_ATTESTATION = "Operator observed this controlled routing test on the dedicated DID."

function listedFacets(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((entry): entry is string => typeof entry === "string")
}

const FALLBACK_OUTCOMES = new Set([
  "no_answer",
  "rejected",
  "missing_dtmf",
  "invalid_dtmf",
  "voicemail_or_unaccepted",
  "ai",
])

function callLabel(call: RoutingCall) {
  const outcome = typeof call.outcome === "string" && call.outcome ? call.outcome.replaceAll("_", " ") : "Completed call"
  const duration = typeof call.durationSeconds === "number" ? formatAllowanceDuration(call.durationSeconds) : null
  const when = typeof call.startedAt === "string" && call.startedAt ? call.startedAt : null
  const retell = call.retellConnected === true ? "Retell connected" : "Retell not connected"
  return [outcome, duration, when, retell].filter(Boolean).join(" · ")
}

function listedCall(call: RoutingCall) {
  return typeof call.callId === "string" && call.callId.length >= 8
}

function eligibleFacets(call: RoutingCall): ObservationFacet[] {
  const recorded = new Set(listedFacets(call.eligibleFacets))
  if (recorded.size > 0) {
    return (["ai_fallback", "caller_identity", "two_way_audio"] as const).filter(facet => recorded.has(facet))
  }
  const outcome = typeof call.outcome === "string" ? call.outcome : ""
  const duration = typeof call.durationSeconds === "number" ? call.durationSeconds : 0
  if (outcome === "accepted" && duration >= 1) return ["caller_identity", "two_way_audio"]
  if (FALLBACK_OUTCOMES.has(outcome)) return ["ai_fallback"]
  return []
}

export function ManagedNumberSetupPanel({ item }: { item: SetupQueueItem }) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [tone, setTone] = useState<"success" | "warning" | "danger">("warning")
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [version, setVersion] = useState(0)
  const [area, setArea] = useState("")
  const [destination, setDestination] = useState("")
  const [assigned, setAssigned] = useState("")
  const [allocationRef, setAllocationRef] = useState("")
  const [configuration, setConfiguration] = useState<"pending" | "configured">("pending")
  const [testResult, setTestResult] = useState<"pending" | "passed" | "failed">("pending")
  const [approvedCaller, setApprovedCaller] = useState("")
  const [routingTest, setRoutingTest] = useState<{ status: string | null; expiresAt: string | null; caller: string | null }>({
    status: null,
    expiresAt: null,
    caller: null,
  })
  const [providerVerified, setProviderVerified] = useState(false)
  const [providerSource, setProviderSource] = useState<string | null>(null)
  const [agentRef, setAgentRef] = useState("")
  const [agentVersion, setAgentVersion] = useState("1")
  const [inboundWebhook, setInboundWebhook] = useState("")
  const [attestation, setAttestation] = useState("")
  const [approveVerification, setApproveVerification] = useState(false)
  const [missing, setMissing] = useState<Prerequisite[]>([])
  const [routingCalls, setRoutingCalls] = useState<RoutingCall[]>([])
  const [routingFacets, setRoutingFacets] = useState<string[]>([])
  const [routingEvidenceComplete, setRoutingEvidenceComplete] = useState(false)

  useEffect(() => {
    if (!item.subscriptionId) return
    let cancelled = false
    void fetch(`/api/commercial/managed-number-setup?subscriptionId=${encodeURIComponent(item.subscriptionId)}`)
      .then(async response => {
        const body = await response.json().catch(() => null) as SetupRead | null
        if (cancelled || !body || body.status !== "ready") return
        setVersion(body.recordVersion ?? 0)
        setArea(body.preferredDiallingArea ?? "")
        setDestination(body.destinationMobileE164 ?? "")
        setAssigned(body.assignedNumberE164 ?? "")
        setAllocationRef(body.providerAllocationRef ?? "")
        setConfiguration(body.configurationStatus === "configured" ? "configured" : "pending")
        setTestResult(body.testResult === "passed" || body.testResult === "failed" ? body.testResult : "pending")
        setRoutingTest({
          status: typeof body.routingTestStatus === "string" ? body.routingTestStatus : null,
          expiresAt: typeof body.routingTestExpiresAt === "string" ? body.routingTestExpiresAt : null,
          caller: typeof body.routingTestCallerE164 === "string" ? body.routingTestCallerE164 : null,
        })
        if (typeof body.routingTestCallerE164 === "string" && body.routingTestCallerE164) {
          setApprovedCaller(body.routingTestCallerE164)
        }
        setProviderVerified(body.providerVerified === true)
        setProviderSource(typeof body.providerSource === "string" ? body.providerSource : null)
        if (typeof body.agentRef === "string" && body.agentRef) setAgentRef(body.agentRef)
        if (typeof body.agentVersion === "number" && body.agentVersion >= 1) setAgentVersion(String(body.agentVersion))
        setMissing(Array.isArray(body.missingPrerequisites) ? body.missingPrerequisites : [])
        setRoutingCalls(Array.isArray(body.routingCalls) ? body.routingCalls : [])
        setRoutingFacets((Array.isArray(body.routingFacets) ? body.routingFacets : [])
          .map(entry => entry.facet)
          .filter((facet): facet is string => typeof facet === "string"))
        setRoutingEvidenceComplete(body.routingEvidenceComplete === true)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [item.subscriptionId])

  if (!item.subscriptionId) {
    return <Notice tone="warning">Managed number setup is not available on this customer.</Notice>
  }

  async function save() {
    setPending(true)
    setMessage(null)
    try {
      const response = await fetch("/api/commercial/managed-number-setup", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({
          subscriptionId: item.subscriptionId,
          expectedVersion: version,
          preferredDiallingArea: area.trim(),
          destinationMobileE164: destination.trim() || null,
          assignedNumberE164: assigned.trim() || null,
          providerAllocationRef: allocationRef.trim(),
          configurationStatus: configuration,
          testResult,
        }),
      })
      const body = await response.json().catch(() => null) as SetupRead | null
      const text = typeof body?.message === "string"
        ? body.message
        : "The managed number record could not be saved. Reload the customer before trying again."
      setMessage(text)
      if (response.ok) {
        setTone("success")
        setKey(crypto.randomUUID())
        if (typeof body?.recordVersion === "number") setVersion(body.recordVersion)
        router.refresh()
      } else {
        setTone("danger")
        if (response.status !== 408 && response.status !== 429 && response.status < 500) setKey(crypto.randomUUID())
      }
    } catch {
      setTone("danger")
      setMessage("The managed number record could not be saved. Check the connection and try again.")
    } finally {
      setPending(false)
    }
  }

  async function verifyProvider() {
    const locationId = item.locations[0]?.locationId
    if (!locationId) {
      setTone("danger")
      setMessage("This customer has no location recorded, so VoIPline/Asterisk verification cannot be recorded.")
      return
    }
    setPending(true)
    setMessage(null)
    try {
      const response = await fetch("/api/commercial/managed-number-setup", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({
          operation: "verify_provider",
          subscriptionId: item.subscriptionId,
          expectedVersion: version,
          locationId,
          assignedE164: assigned.trim(),
          agentRef: agentRef.trim(),
          agentVersion: Number(agentVersion),
          inboundContext: "voipline-inbound-test",
          canonicalExtension: assigned.trim().replace(/^\+/, ""),
          voiplineEndpoint: "voipline-outbound",
          retellEndpoint: "retell-rd",
          inboundWebhookUrl: inboundWebhook.trim(),
          attestation: attestation.trim(),
          approveProviderVerification: approveVerification,
        }),
      })
      const body = await response.json().catch(() => null) as SetupRead | null
      const text = typeof body?.message === "string"
        ? body.message
        : "VoIPline/Asterisk verification could not be recorded. Reload the customer before trying again."
      setMessage(text)
      setMissing(Array.isArray(body?.missingPrerequisites) ? body.missingPrerequisites : [])
      if (response.ok) {
        setTone("success")
        setKey(crypto.randomUUID())
        setProviderVerified(true)
        setProviderSource(typeof body?.providerSource === "string" ? body.providerSource : "asterisk_voipline_attested")
        router.refresh()
      } else {
        setTone("danger")
        if (response.status !== 408 && response.status !== 429 && response.status < 500) setKey(crypto.randomUUID())
      }
    } catch {
      setTone("danger")
      setMessage("VoIPline/Asterisk verification could not be recorded. Check the connection and try again.")
    } finally {
      setPending(false)
    }
  }

  async function openRoutingTest() {
    const locationId = item.locations[0]?.locationId
    if (!locationId) {
      setTone("danger")
      setMessage("This customer has no location recorded, so a managed routing test cannot be opened.")
      return
    }
    setPending(true)
    setMessage(null)
    try {
      const response = await fetch("/api/commercial/managed-number-setup", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({
          operation: "open_routing_test",
          subscriptionId: item.subscriptionId,
          expectedVersion: version,
          locationId,
          approvedCaller: approvedCaller.trim(),
        }),
      })
      const body = await response.json().catch(() => null) as SetupRead & { expiresAt?: string; approvedCallerE164?: string } | null
      const text = typeof body?.message === "string"
        ? body.message
        : "The managed routing test could not be opened. Reload the customer before trying again."
      setMessage(text)
      if (response.ok) {
        setTone("success")
        setKey(crypto.randomUUID())
        setRoutingTest({
          status: "open",
          expiresAt: typeof body?.expiresAt === "string" ? body.expiresAt : null,
          caller: typeof body?.approvedCallerE164 === "string" ? body.approvedCallerE164 : approvedCaller.trim(),
        })
        router.refresh()
      } else {
        setTone("danger")
        if (response.status !== 408 && response.status !== 429 && response.status < 500) setKey(crypto.randomUUID())
      }
    } catch {
      setTone("danger")
      setMessage("The managed routing test could not be opened. Check the connection and try again.")
    } finally {
      setPending(false)
    }
  }

  async function confirmObservation(call: RoutingCall, facet: ObservationFacet) {
    const locationId = item.locations[0]?.locationId
    const callId = typeof call.callId === "string" ? call.callId : ""
    if (!locationId || !callId) {
      setTone("danger")
      setMessage("No completed routing-test call is available to record this observation against.")
      return
    }
    setPending(true)
    setMessage(null)
    try {
      const response = await fetch("/api/commercial/managed-number-setup", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({
          operation: "confirm_observation",
          subscriptionId: item.subscriptionId,
          expectedVersion: version,
          locationId,
          callId,
          facet,
          observedCaller: facet === "caller_identity" ? (routingTest.caller ?? approvedCaller.trim()) : "",
          audioObservation: facet === "two_way_audio" ? "two_way" : "",
          retellObservation: facet === "ai_fallback" ? "answered" : "",
          attestation: OBSERVATION_ATTESTATION,
        }),
      })
      const body = await response.json().catch(() => null) as SetupRead | null
      const complete = response.ok && body?.complete === true
      const text = typeof body?.message === "string"
        ? body.message
        : "The observed routing test could not be recorded. Reload the customer before trying again."
      setMessage(complete ? null : text)
      if (response.ok) {
        setTone("success")
        setKey(crypto.randomUUID())
        const recorded = typeof body?.facet === "string" ? body.facet : facet
        setRoutingFacets(current => current.includes(recorded) ? current : [...current, recorded])
        setRoutingCalls(current => current.map(entry => {
          if (entry.callId !== callId) return entry
          const facets = listedFacets(entry.recordedFacets)
          return { ...entry, recordedFacets: facets.includes(recorded) ? facets : [...facets, recorded] }
        }))
        if (complete) setRoutingEvidenceComplete(true)
        router.refresh()
      } else {
        setTone("danger")
        if (response.status !== 408 && response.status !== 429 && response.status < 500) setKey(crypto.randomUUID())
      }
    } catch {
      setTone("danger")
      setMessage("The observed routing test could not be recorded. Check the connection and try again.")
    } finally {
      setPending(false)
    }
  }

  const recordedFacets = new Set([
    ...routingFacets,
    ...routingCalls.flatMap(call => listedFacets(call.recordedFacets)),
  ])
  const showCalls = providerVerified || routingCalls.length > 0 || routingEvidenceComplete
  const observationCalls = routingCalls.filter(listedCall)

  return (
    <form
      className="setup-form"
      aria-labelledby="managed-number-setup-title"
      onSubmit={event => {
        event.preventDefault()
        void save()
      }}
    >
      <h3 id="managed-number-setup-title">Managed Business Number setup</h3>
      <p className="muted">Record the dedicated Managed Business Number customers will call. That DID is the customer-facing number. Do not allocate a separate Retell conversation-test number. This does not provision a live telephone number, change Asterisk, or mark the service live.</p>
      <label>Preferred dialling area
        <input value={area} maxLength={80} onChange={event => setArea(event.target.value)} />
      </label>
      <label>Destination mobile (E.164)
        <input value={destination} maxLength={16} onChange={event => setDestination(event.target.value)} placeholder="+447..." />
      </label>
      <label>Dedicated managed business number (E.164)
        <input value={assigned} maxLength={16} onChange={event => setAssigned(event.target.value)} placeholder="+4420..." />
      </label>
      <label>Provider allocation reference
        <input value={allocationRef} maxLength={128} onChange={event => setAllocationRef(event.target.value)} />
      </label>
      <label>Configuration status
        <select value={configuration} onChange={event => setConfiguration(event.target.value as "pending" | "configured")}>
          <option value="pending">Pending</option>
          <option value="configured">Configured</option>
        </select>
      </label>
      <label>Managed routing test result
        <select value={testResult} onChange={event => setTestResult(event.target.value as "pending" | "passed" | "failed")}>
          <option value="pending">Pending</option>
          <option value="passed">Passed</option>
          <option value="failed">Failed</option>
        </select>
      </label>
      <p className="muted">Telephone verification stays incomplete until these routing tests have passed: the dedicated number rings the destination mobile, DTMF 1 acceptance, AI fallback when the call is not accepted, caller identity passthrough, and two-way audio. Do not mark Passed from a Retell conversation test or a customer forwarding test. Recording Passed does not turn live answering on.</p>
      <h4>VoIPline/Asterisk provider verification</h4>
      <p className="muted">Record verified admission against this dedicated DID. This is an audited VoIPline/Asterisk binding for the recorded customer, location, receptionist agent, and published version. It is not a Retell phone-number API result and it does not turn live answering on.</p>
      {missing.length > 0 ? (
        <Notice tone="warning">
          <span role="status">
            {missing.map(entry => entry.message).filter(Boolean).join(" ")}
          </span>
        </Notice>
      ) : null}
      {providerVerified ? (
        <Notice tone="success">
          <span role="status">
            Provider admission is verified{providerSource ? ` (${providerSource})` : ""} for {assigned || "this dedicated number"}.
            A 30-minute routing test can be opened. Live answering stays off.
          </span>
        </Notice>
      ) : null}
      <label>Recorded Retell agent reference
        <input value={agentRef} maxLength={128} onChange={event => setAgentRef(event.target.value)} placeholder="agent_…" />
      </label>
      <label>Published agent version
        <input value={agentVersion} maxLength={8} onChange={event => setAgentVersion(event.target.value)} placeholder="1" />
      </label>
      <label>Inbound webhook URL
        <input value={inboundWebhook} maxLength={240} onChange={event => setInboundWebhook(event.target.value)} placeholder="https://…/api/webhooks/retell" />
      </label>
      <label>Verification attestation
        <textarea value={attestation} maxLength={500} onChange={event => setAttestation(event.target.value)} rows={3} />
      </label>
      <label>
        <input type="checkbox" checked={approveVerification} onChange={event => setApproveVerification(event.target.checked)} />
        Confirm VoIPline/Asterisk facts for this dedicated DID. This does not turn live answering on.
      </label>
      <h4>Controlled routing test</h4>
      <p className="muted">Open a 30-minute window after provider verification. The authorised caller rings the dedicated number, which rings the saved destination mobile. These calls do not consume the customer&apos;s mobile routing or operational AI allowance, and they do not turn live answering on. Do not insert database rows or switch a global Asterisk purpose.</p>
      <label>Authorised caller (UK or E.164)
        <input value={approvedCaller} maxLength={16} onChange={event => setApprovedCaller(event.target.value)} placeholder="07700… or +447…" />
      </label>
      {routingTest.status === "open" ? (
        <Notice tone="warning">
          <span role="status">
            A routing test is open{routingTest.caller ? ` for ${routingTest.caller}` : ""}.
            {routingTest.expiresAt ? ` It expires at ${routingTest.expiresAt}.` : ""} Live answering stays off.
          </span>
        </Notice>
      ) : null}
      {showCalls ? (
        <>
          <h4>Completed routing test calls</h4>
          {routingEvidenceComplete ? (
            <Notice tone="success">
              <span role="status">
                Controlled routing tests are complete for this dedicated number. Continue demonstration and approval.
                Do not allocate a separate Retell conversation-test number. Live answering stays off.
              </span>
            </Notice>
          ) : (
            <p className="muted">Record what you observed on each listed call. Confirm AI answered on the unanswered mobile call that fell back to Retell. Confirm caller identity and two-way audio on the accepted mobile conversation. An unanswered Asterisk mobile leg may show 0 sec; that is not proof Retell answered. Do not type a call identifier or run SQL.</p>
          )}
          {routingCalls.length === 0 ? (
            <p className="muted">No completed routing-test calls yet. Open a 30-minute test and call the dedicated number from the authorised caller.</p>
          ) : (
            <ul>
              {observationCalls.map(call => {
                const callId = typeof call.callId === "string" ? call.callId : ""
                const facets = listedFacets(call.recordedFacets)
                const remaining = eligibleFacets(call).filter(facet => !recordedFacets.has(facet) && !facets.includes(facet))
                return (
                  <li key={callId || callLabel(call)}>
                    <p>{callLabel(call)}</p>
                    {facets.length > 0 ? (
                      <p className="muted">Recorded: {facets.map(facet => facet.replaceAll("_", " ")).join(", ")}</p>
                    ) : null}
                    {!routingEvidenceComplete && remaining.length > 0 ? (
                      <p>
                        {remaining.includes("ai_fallback") ? (
                          <button type="button" disabled={pending} onClick={() => void confirmObservation(call, "ai_fallback")}>
                            Confirm AI answered
                          </button>
                        ) : null}
                        {remaining.includes("caller_identity") ? (
                          <button
                            type="button"
                            disabled={pending || !(routingTest.caller || approvedCaller.trim())}
                            onClick={() => void confirmObservation(call, "caller_identity")}
                          >
                            Confirm caller identity
                          </button>
                        ) : null}
                        {remaining.includes("two_way_audio") ? (
                          <button type="button" disabled={pending} onClick={() => void confirmObservation(call, "two_way_audio")}>
                            Confirm two-way audio
                          </button>
                        ) : null}
                      </p>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </>
      ) : null}
      {message ? <Notice tone={tone}><span role="status">{message}</span></Notice> : null}
      <button type="submit" disabled={pending}>{pending ? "Saving…" : "Save managed number record"}</button>
      <button
        type="button"
        disabled={pending || configuration !== "configured" || version < 1 || !approveVerification}
        onClick={() => void verifyProvider()}
      >
        {pending ? "Working…" : "Record VoIPline/Asterisk verification"}
      </button>
      <button
        type="button"
        disabled={pending || configuration !== "configured" || version < 1 || !providerVerified}
        onClick={() => void openRoutingTest()}
      >
        {pending ? "Working…" : "Open a 30-minute managed routing test"}
      </button>
    </form>
  )
}

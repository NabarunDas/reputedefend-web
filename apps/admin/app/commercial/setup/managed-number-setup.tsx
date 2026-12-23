"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import type { SetupQueueItem } from "@/lib/commercial/setup-queue"
import { Notice } from "../../ui"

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
      <p className="muted">Record the dedicated Managed Business Number customers will call. This is not the Retell receptionist number used for conversation tests. This does not provision a live telephone number, change Asterisk, or mark the service live.</p>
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
      {message ? <Notice tone={tone}><span role="status">{message}</span></Notice> : null}
      <button type="submit" disabled={pending}>{pending ? "Saving…" : "Save managed number record"}</button>
    </form>
  )
}

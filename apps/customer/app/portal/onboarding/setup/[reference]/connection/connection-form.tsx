"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import type { ConnectionLocation } from "@/lib/portal/onboarding/connection"

export function ConnectionForm({
  reference,
  businessName,
  locations,
}: {
  reference: string
  businessName: string
  locations: readonly ConnectionLocation[]
}) {
  const actionable = locations.filter(location => location.stage === "ready" || location.stage === "failed" || location.stage === "confirmed")
  const [locationId, setLocationId] = useState(actionable[0]?.locationId ?? locations[0]?.locationId ?? "")
  const place = locations.find(location => location.locationId === locationId) ?? locations[0]
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [copied, setCopied] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [key, setKey] = useState(() => crypto.randomUUID())
  if (!place) return null

  async function submit(operation: "confirm" | "withdraw") {
    if (!place.releaseId) return
    setPending(true)
    setMessage(null)
    try {
      const response = await fetch("/api/portal/onboarding/setup/connection", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({
          operation,
          reference,
          locationId: place.locationId,
          configurationVersion: place.configurationVersion,
          releaseId: place.releaseId,
        }),
      })
      const payload = await response.json().catch(() => null) as { message?: string } | null
      setMessage(typeof payload?.message === "string" ? payload.message : "We couldn't save that just now. Please try again shortly.")
      if (response.ok) {
        setKey(crypto.randomUUID())
        router.refresh()
      } else if (response.status !== 408 && response.status !== 429 && response.status < 500) {
        setKey(crypto.randomUUID())
      }
    } catch {
      setMessage("We couldn't save that just now. Please try again shortly.")
    } finally {
      setPending(false)
    }
  }

  async function copyNumber() {
    if (!place.e164) return
    try {
      await navigator.clipboard.writeText(place.e164)
      setCopied(true)
    } catch {
      setCopied(false)
      setMessage("Select the number and copy it from your device.")
    }
  }

  return (
    <section className="cx-connection" aria-labelledby="cx-heading">
      <p className="ty-crumb"><a href="/portal/onboarding/setup">Setup Centre</a> / Telephone</p>
      <header className="ty-pagehead">
        <div>
          <p className="ty-eyebrow">{businessName} · Connection</p>
          <h1 id="cx-heading">Connect your business phone</h1>
          <p className="ty-sub">We&apos;ll guide you through the next step, without changing your telephone provider.</p>
        </div>
        <p className={place.e164 ? "ty-pill" : "ty-pill ty-wait"}>{place.stage === "waiting_for_telloya" || place.stage === "before_acceptance" ? "Waiting for Telloya" : place.stage === "confirmed" ? "Confirmation recorded" : place.stage === "failed" ? "Check did not succeed" : "Ready for you"}</p>
      </header>
      <div className="ty-hero">
        <div>
          <p className="ty-eyebrow">{place.e164 ? "Next step · Your action" : "Next step · Controlled test"}</p>
          <h2>{place.e164 ? "Your answering number is ready." : "We're preparing your connection."}</h2>
          <p>{place.e164
            ? "Configure forwarding with your own telephone provider, then tell us. That confirmation is not a technical check, and the receptionist is not answering live calls."
            : "Nothing is required from you right now. Your answering number and instructions will only be available after we have authorised a safe test."}</p>
        </div>
      </div>
      <div className="ty-cols">
      <div className="ty-stack">
      <section className="ty-card">
        <h2>How connection works</h2>
        <ul className="ty-ticks">
          <li>Keep your existing business number.</li>
          <li>Telloya provides a dedicated answering number.</li>
          <li>Configure the agreed forwarding settings only during the authorised test.</li>
          <li>Tell us when forwarding is configured. We&apos;ll verify the connection separately.</li>
        </ul>
        {place.e164 ? null : <p className="ty-callout">Your receptionist is not live yet. No number or actionable instructions will appear before the test is released.</p>}
      </section>

      {locations.length > 1 ? (
        <label className="cx-location">Location
          <select value={place.locationId} onChange={event => { setLocationId(event.target.value); setMessage(null); setCopied(false); setKey(crypto.randomUUID()) }}>
            {locations.map(location => <option key={location.locationId} value={location.locationId}>{location.locationName}</option>)}
          </select>
        </label>
      ) : place.locationName !== businessName ? <p className="cx-place">{place.locationName}</p> : null}

      {place.stage === "before_acceptance" ? (
        <p className="cx-wait" role="status">Your telephone connection is next. Nothing to do yet.</p>
      ) : null}
      {place.stage === "waiting_for_telloya" ? (
        <p className="cx-wait" role="status">Waiting for Telloya. There is no number to copy and nothing to configure yet.</p>
      ) : null}

      {place.e164 ? (
        <div className="cx-number">
          <p>Answering number</p>
          <p className="cx-e164">{place.e164}</p>
          <button type="button" onClick={() => void copyNumber()}>{copied ? "Copied" : "Copy number"}</button>
          {place.forwardingLabel ? <p>Agreed forwarding: {place.forwardingLabel}.</p> : null}
          {place.carrierName ? <p>Telephone provider: {place.carrierName}.</p> : <p>The exact setting depends on your telephone provider. We do not show dial codes here.</p>}
          {place.existingNumberMasked ? <p>Your existing number is stored {place.existingNumberMasked}.</p> : null}
          <p>Ask your telephone provider to forward calls to this answering number, then tell us when that is done. You can undo that setting with the same provider. Telloya does not change it for you.</p>
        </div>
      ) : null}

      {place.stage === "failed" ? (
        <p role="status">The last connection check did not succeed. This is not a live service. Check the forwarding with your telephone provider, or tell us you have switched it off.</p>
      ) : null}
      {place.withdrawn ? (
        <p role="status">You withdrew the previous confirmation. It stays in the history and does not count as the current connection.</p>
      ) : null}
      {place.stage === "confirmed" || place.customerConfirmed ? (
        <p role="status">Your confirmation is recorded for this release. It is not a technical check, and the receptionist is not answering live calls.</p>
      ) : null}

      {place.e164 && place.releaseId && place.stage !== "confirmed" ? (
        <div className="cx-actions">
          <button type="button" className="cx-primary" disabled={pending} onClick={() => void submit("confirm")}>I&apos;ve configured call forwarding</button>
          <a href="/portal/messages">I need help with this</a>
        </div>
      ) : null}
      {place.e164 && place.releaseId && place.stage === "confirmed" ? (
        <div className="cx-actions">
          <button type="button" className="cx-secondary" disabled={pending} onClick={() => void submit("withdraw")}>I&apos;ve switched forwarding off</button>
          <a href="/portal/messages">I need help with this</a>
        </div>
      ) : null}
      {place.e164 && place.stage !== "confirmed" ? (
        <p className="cx-later"><a href="/portal/onboarding/setup">I haven&apos;t configured it yet</a></p>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
      <section className="ty-card">
        <h2>Need help connecting?</h2>
        <p className="ty-sub">Our setup team can guide you through your provider&apos;s verified instructions and how to revert forwarding.</p>
        <p><a href="/portal/messages">Contact Telloya support</a></p>
      </section>
      </div>
      <section className="ty-card">
        <h2>Connection checklist</h2>
        <ol className="ty-steps" aria-label="Connection steps">
          <li className={place.stage === "before_acceptance" ? "is-current" : "is-complete"}><span>1</span><b>Receptionist approved</b></li>
          <li className={place.stage === "waiting_for_telloya" ? "is-current" : place.stage === "before_acceptance" ? "is-upcoming" : "is-complete"}><span>2</span><b>Safe test release</b>{place.stage === "waiting_for_telloya" ? <small>Waiting for Telloya</small> : null}</li>
          <li className={place.e164 && place.stage !== "confirmed" && place.stage !== "failed" ? "is-current" : place.stage === "confirmed" || place.stage === "failed" ? "is-complete" : "is-upcoming"}><span>3</span><b>Configure forwarding</b><small>Your action after release</small></li>
          <li className={place.stage === "confirmed" ? "is-current" : "is-upcoming"}><span>4</span><b>Confirm forwarding</b><small>Not technical verification</small></li>
          <li className="is-upcoming"><span>5</span><b>Connection verified</b><small>Telloya checks the result</small></li>
        </ol>
      </section>
      </div>
    </section>
  )
}

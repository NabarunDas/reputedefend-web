"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import type { ConnectionLocation } from "@/lib/portal/onboarding/connection"
import { currentTestSummary, testSummaryRows, type TestSummary } from "@/lib/portal/onboarding/test-summary"
import { markTestSummaryViewed } from "./mark-summary-viewed"
import { PortalLink } from "@/components/portal-link"
import { withProductContext } from "@/lib/portal/product-context"
import { CallForwardingHelpCard } from "@/app/portal/telloya/call-forwarding-help-card"
import { providerConnectionAssistance } from "@/lib/portal/telloya/call-forwarding-help"

export function ConnectionForm({
  reference,
  businessName,
  locations,
  summaries = [],
  recordView = false,
}: {
  reference: string
  businessName: string
  locations: readonly ConnectionLocation[]
  summaries?: readonly TestSummary[]
  recordView?: boolean
}) {
  const actionable = locations.filter(location => location.stage === "ready" || location.stage === "guide_acknowledged" || location.stage === "failed" || location.stage === "confirmed")
  const [locationId, setLocationId] = useState(actionable[0]?.locationId ?? locations[0]?.locationId ?? "")
  const place = locations.find(location => location.locationId === locationId) ?? locations[0]
  const summary = place ? currentTestSummary(summaries, place.locationId) : null
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [keptSettings, setKeptSettings] = useState(false)
  const [canRestore, setCanRestore] = useState(false)
  const [copied, setCopied] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const shownLocation = place?.locationId
  const shownSummary = summary?.summaryId
  useEffect(() => {
    if (!recordView || !shownLocation || !shownSummary) return
    void markTestSummaryViewed(reference, shownLocation, shownSummary)
  }, [recordView, reference, shownLocation, shownSummary])
  if (!place) return null
  const assistance = providerConnectionAssistance(place.carrierName)
  const guideShared = place.guideShared === true && !place.e164
  const guideAcknowledged = guideShared && (place.stage === "guide_acknowledged" || place.guideAcknowledged === true)
  const assistedOnly = assistance.unsupported || (assistance.needsAssistance && !guideShared)
  const waiting = place.stage === "waiting_for_telloya" || place.stage === "before_acceptance"
  const confirmed = !guideShared && (place.stage === "confirmed" || place.customerConfirmed)
  const pill = assistedOnly && assistance.unsupported
    ? "Connection assistance"
    : guideAcknowledged
      ? "Waiting for a connection test"
      : waiting
        ? "Waiting for Telloya"
        : place.stage === "confirmed"
          ? "Awaiting verification"
          : place.stage === "failed"
            ? "Check did not succeed"
            : guideShared
              ? "Review your provider guide"
              : "Configure your telephone"

  async function submit(operation: "confirm" | "withdraw") {
    const guideConfirmation = guideShared && !place.releaseId
    if (!place.releaseId && !guideConfirmation) return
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
          releaseId: guideConfirmation ? undefined : place.releaseId,
          guideConfirmation,
          originalSettingsKept: keptSettings,
          restorationKnown: canRestore,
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
      <p className="ty-crumb"><PortalLink href="/portal/onboarding/setup">Setup Centre</PortalLink> / Telephone</p>
      <header className="ty-pagehead">
        <div>
          <p className="ty-eyebrow">{businessName} · Connection</p>
          <h1 id="cx-heading">Connect your business phone</h1>
          <p className="ty-sub">We&apos;ll guide you through the next step, without changing your telephone provider.</p>
        </div>
        <p className={waiting || assistance.unsupported ? "ty-pill ty-wait" : "ty-pill"}>{pill}</p>
      </header>
      <div className="ty-hero">
        <div>
          <p className="ty-eyebrow">{assistedOnly || guideAcknowledged ? "Next step · Telloya" : confirmed ? "Next step · Telloya" : guideShared || place.e164 ? "Next step · Your action" : "Next step"}</p>
          <h2>{assistedOnly ? "This connection needs help from Telloya." : guideAcknowledged ? "Waiting for Telloya to arrange connection test." : confirmed ? "Await Telloya connection verification." : guideShared ? "Review your provider guide." : place.e164 ? "Configure call forwarding." : "Waiting for Telloya."}</h2>
          <p>{assistedOnly
            ? `${assistance.message} Message Telloya from this portal. You do not need to send another sales enquiry. This page does not turn the receptionist on.`
            : guideAcknowledged
              ? "Telloya has not arranged a connection test. The answering number stays hidden. This acknowledgement is not a forwarding confirmation, and the receptionist is not answering live calls."
            : confirmed
              ? "You have confirmed the configuration. Telloya still has to verify a forwarded call. Your confirmation is not that check, and the receptionist is not answering live calls."
              : guideShared
                ? "Review your provider’s guide. Confirm that your provider supports forwarding and that you know how to restore the original settings. The answering number is not on this page, and the receptionist is not answering live calls."
              : place.e164
                ? "Use your provider’s guide, keep the original settings, and tell us when you are ready. Telling us is not a technical check, and the receptionist is not answering live calls."
                : "Telloya will share the connection guide when the connection is ready. No action is needed from you right now. The receptionist is not answering live calls."}</p>
        </div>
      </div>
      <div className="ty-cols">
      <div className="ty-stack">
      <section className="ty-card">
        <h2>How connection works</h2>
        <ul className="ty-ticks">
          <li>Keep your existing business number.</li>
          <li>Telloya provides a dedicated answering number.</li>
          <li>Configure the agreed forwarding settings only when Telloya says the connection is ready.</li>
          <li>Tell us when forwarding is configured. We&apos;ll verify the connection separately.</li>
        </ul>
      </section>

      {locations.length > 1 ? (
        <label className="cx-location">Location
          <select value={place.locationId} onChange={event => { setLocationId(event.target.value); setMessage(null); setCopied(false); setKey(crypto.randomUUID()) }}>
            {locations.map(location => <option key={location.locationId} value={location.locationId}>{location.locationName}</option>)}
          </select>
        </label>
      ) : place.locationName !== businessName ? <p className="cx-place">{place.locationName}</p> : null}

      {place.e164 && !assistance.needsAssistance ? (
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
      {place.e164 && assistance.needsAssistance ? (
        <p>Do not change your telephone settings from this page. Message Telloya support in this portal. The answering number stays with Telloya until the connection is ready.</p>
      ) : null}

      {place.stage === "failed" ? (
        <p role="status">The last connection check did not succeed. This is not a live service. Check the forwarding with your telephone provider, or tell us you have switched it off.</p>
      ) : null}
      {place.withdrawn ? (
        <p role="status">You withdrew the previous confirmation. It stays in the history and does not count as the current connection.</p>
      ) : null}
      {confirmed ? (
        <p role="status">Your confirmation is recorded for this release. It is not a technical check, and the receptionist is not answering live calls.</p>
      ) : null}
      {guideAcknowledged ? (
        <p role="status">Your acknowledgement is recorded. Forwarding is not confirmed, and the answering number stays hidden.</p>
      ) : null}

      {(guideShared || (place.e164 && place.releaseId && !assistance.needsAssistance)) && !guideAcknowledged && place.stage !== "confirmed" && !place.customerConfirmed ? (
        <div className="cx-actions">
          <label className="cx-check"><input type="checkbox" checked={keptSettings} onChange={event => setKeptSettings(event.target.checked)} /> I have kept the original settings</label>
          <label className="cx-check"><input type="checkbox" checked={canRestore} onChange={event => setCanRestore(event.target.checked)} /> I know how to restore them</label>
          <button type="button" className="cx-primary" disabled={pending || !keptSettings || !canRestore} onClick={() => void submit("confirm")}>{guideShared ? "Confirm I can restore the original settings" : "I've configured call forwarding"}</button>
          <PortalLink href={withProductContext("/portal/messages", "telloya")}>I need help with this</PortalLink>
        </div>
      ) : null}
      {guideAcknowledged || ((guideShared || (place.e164 && place.releaseId)) && place.stage === "confirmed") ? (
        <div className="cx-actions">
          <button type="button" className="cx-secondary" disabled={pending} onClick={() => void submit("withdraw")}>{guideAcknowledged ? "Withdraw this acknowledgement" : "I've switched forwarding off"}</button>
          <PortalLink href={withProductContext("/portal/messages", "telloya")}>I need help with this</PortalLink>
        </div>
      ) : null}
      {place.e164 && place.stage !== "confirmed" ? (
        <p className="cx-later"><PortalLink href="/portal/onboarding/setup">I haven&apos;t configured it yet</PortalLink></p>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
      {summary ? (
        <section className="ty-card">
          <h2>Controlled test summary</h2>
          <dl className="ty-summary">
            {testSummaryRows(summary).map(row => (
              <div key={row.label}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
          <p className="ty-sub">This is a controlled test for this location. It is not a live call and it is not a bill. Opening it records that you viewed the summary. It is not an approval.</p>
        </section>
      ) : null}
      <CallForwardingHelpCard
        carrierName={place.carrierName}
        headingId="cx-forwarding-help-heading"
      />
      <section className="ty-card">
        <h2>Need help connecting?</h2>
        <p className="ty-sub">Our setup team can guide you through your provider&apos;s verified instructions and how to revert forwarding. If you cannot forward your calls, message Telloya from this portal rather than sending another sales enquiry.</p>
        <p><PortalLink href={withProductContext("/portal/messages", "telloya")}>Contact Telloya support</PortalLink></p>
      </section>
      </div>
      <section className="ty-card">
        <h2>Connection</h2>
        <ol className="ty-steps" aria-label="Connection steps">
          <li className={assistedOnly ? "is-current" : guideAcknowledged || confirmed ? "is-complete" : guideShared || place.e164 ? "is-current" : "is-upcoming"}><span>1</span><b>{assistedOnly ? "Ask Telloya for help" : guideShared ? "Review your provider guide" : "Configure call forwarding"}</b><small>{assistedOnly ? "Use support in this portal" : guideShared ? "Follow the provider guide" : "Follow the provider guide"}</small></li>
          <li className={guideAcknowledged || confirmed ? "is-complete" : (guideShared || (place.e164 && !assistance.needsAssistance)) ? "is-current" : "is-upcoming"}><span>2</span><b>{guideShared ? "Confirm your provider supports forwarding and you know how to restore settings" : "Confirm the configuration"}</b><small>{guideShared ? "This is not a forwarding confirmation" : "Keep the original settings and know how to restore them"}</small></li>
          <li className={guideAcknowledged || confirmed ? "is-current" : "is-upcoming"}><span>3</span><b>{guideShared ? "Waiting for Telloya to arrange connection test" : "Await Telloya connection verification"}</b><small>{guideShared ? "The answering number stays hidden" : "Your confirmation is not that check"}</small></li>
        </ol>
      </section>
      </div>
    </section>
  )
}

"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import type { ConnectionLocation } from "@/lib/portal/onboarding/connection"
import { currentTestSummary, testSummaryRows, type TestSummary } from "@/lib/portal/onboarding/test-summary"
import { markTestSummaryViewed } from "./mark-summary-viewed"
import { PortalLink } from "@/components/portal-link"
import { withProductContext } from "@/lib/portal/product-context"
import { telloyaContactHref } from "@/lib/portal/products/enquiry"
import { CallForwardingHelpCard } from "@/app/portal/telloya/call-forwarding-help-card"
import { providerConnectionAssistance, resolveCallForwardingGuide } from "@/lib/portal/telloya/call-forwarding-help"

function managedBusinessNumberState(
  managedSetupStatus: "pending" | "configured" | "verified" | "live" | null,
  locations: readonly ConnectionLocation[],
): "awaiting" | "assigned" | "verifying" | "failed" | "verified" | "live" {
  const assigned = locations.some(location => Boolean(location.e164))
  const failed = locations.some(location => location.checkStatus === "failed" || location.stage === "failed")
  const check = locations.find(location => location.checkStatus)?.checkStatus
  if (managedSetupStatus === "live") return "live"
  if (managedSetupStatus === "verified") return "verified"
  if (failed) return "failed"
  if (managedSetupStatus === "configured" || check === "pending") return "verifying"
  if (assigned) return "assigned"
  return "awaiting"
}

const MANAGED_COPY = {
  awaiting: {
    pill: "Awaiting number assignment",
    heading: "Telloya is preparing your number.",
    lead: "Telloya is preparing your dedicated business number. This is not the receptionist conversation-test number. You do not need to configure call forwarding. Do not advertise or use a number until Telloya activates the service.",
    status: null,
  },
  assigned: {
    pill: "Number assigned",
    heading: "Telloya is configuring your number.",
    lead: "A dedicated business number has been assigned. This is not the receptionist conversation-test number. Telloya is still configuring it. You do not need to configure call forwarding. Do not advertise or use this number until Telloya activates the service.",
    status: null,
  },
  verifying: {
    pill: "Verification pending",
    heading: "Telloya is checking your connection.",
    lead: "Telloya is checking this dedicated managed business number. Routing tests are still outstanding. You do not need to configure call forwarding. Do not advertise or use this number until Telloya activates the service.",
    status: null,
  },
  failed: {
    pill: "Connection check did not succeed",
    heading: "Telloya is resolving the connection issue.",
    lead: "Telloya is resolving the connection issue. You do not need to configure call forwarding. Do not advertise or use this number. This is not a live service.",
    status: "The last connection check did not succeed. Telloya will retry the checks. This is not a live service.",
  },
  verified: {
    pill: "Connection verified",
    heading: "The connection is verified and awaiting service activation.",
    lead: "The managed connection has been verified and is awaiting service activation. You do not need to configure call forwarding. Do not advertise or use this number until Telloya activates the service.",
    status: "The dedicated Managed Business Number routing tests have passed. The connection is verified and awaiting service activation. The receptionist is not answering live calls.",
  },
  live: {
    pill: "Service active",
    heading: "Your managed business number is live.",
    lead: "This dedicated business number is in service. Calls to it ring the registered mobile first, subject to the routing allowance. Calls to the original mobile number are not intercepted.",
    status: "This dedicated business number is live.",
  },
} as const

function ControlledTestSummaryCard({ summary }: { summary: TestSummary }) {
  return (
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
  )
}

function ManagedBusinessNumberConnection({
  reference,
  businessName,
  locations,
  summaries = [],
  recordView = false,
  managedSetupStatus = null,
}: {
  reference: string
  businessName: string
  locations: readonly ConnectionLocation[]
  summaries?: readonly TestSummary[]
  recordView?: boolean
  managedSetupStatus?: "pending" | "configured" | "verified" | "live" | null
}) {
  const assignedFirst = locations.find(location => location.e164) ?? locations[0]
  const [locationId, setLocationId] = useState(assignedFirst?.locationId ?? "")
  const place = locations.find(location => location.locationId === locationId) ?? assignedFirst
  const assigned = place?.e164 ?? null
  const summary = place ? currentTestSummary(summaries, place.locationId) : null
  const shownLocation = place?.locationId
  const shownSummary = summary?.summaryId
  const state = managedBusinessNumberState(managedSetupStatus, locations)
  const copy = MANAGED_COPY[state]
  const routing = "Calls to this dedicated business number ring the registered mobile first, subject to the routing allowance. Calls to the original mobile number are not intercepted."
  useEffect(() => {
    if (!recordView || !shownLocation || !shownSummary) return
    void markTestSummaryViewed(reference, shownLocation, shownSummary)
  }, [recordView, reference, shownLocation, shownSummary])

  return (
    <section className="cx-connection" aria-labelledby="managed-connection-title">
      <p className="ty-crumb"><PortalLink href="/portal/onboarding/setup">Setup Centre</PortalLink> / Telephone</p>
      <header className="ty-pagehead">
        <div>
          <p className="ty-eyebrow">{businessName} · Managed Business Number</p>
          <h1 id="managed-connection-title">Your dedicated business number</h1>
          <p className="ty-sub">{copy.lead}</p>
        </div>
        <p className={state === "live" ? "ty-pill" : "ty-pill ty-wait"}>{copy.pill}</p>
      </header>
      <div className="ty-hero">
        <div>
          <p className="ty-eyebrow">Next step · Telloya</p>
          <h2>{copy.heading}</h2>
          <p>{routing}</p>
        </div>
      </div>
      {locations.length > 1 ? (
        <label className="cx-location">Location
          <select value={place?.locationId ?? ""} onChange={event => setLocationId(event.target.value)}>
            {locations.map(location => (
              <option key={location.locationId} value={location.locationId}>{location.locationName}</option>
            ))}
          </select>
        </label>
      ) : place && place.locationName !== businessName ? <p className="cx-place">{place.locationName}</p> : null}
      <section className="ty-card">
        <h2>Business number</h2>
        {assigned ? <p className="cx-e164">{assigned}</p> : <p>Awaiting Telloya number assignment.</p>}
        {copy.status ? <p role="status">{copy.status}</p> : null}
      </section>
      {summary ? <ControlledTestSummaryCard summary={summary} /> : null}
    </section>
  )
}

export function ConnectionForm({
  reference,
  businessName,
  locations,
  summaries = [],
  recordView = false,
  connectionMethod = "existing_forwarding",
  managedSetupStatus = null,
}: {
  reference: string
  businessName: string
  locations: readonly ConnectionLocation[]
  summaries?: readonly TestSummary[]
  recordView?: boolean
  connectionMethod?: "existing_forwarding" | "managed_business_number" | "unknown"
  managedSetupStatus?: "pending" | "configured" | "verified" | "live" | null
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
  const [providerChoice, setProviderChoice] = useState("other")
  const [catalogueSlug, setCatalogueSlug] = useState("")
  const [serviceChoice, setServiceChoice] = useState("")
  const [carrierName, setCarrierName] = useState("")
  const [businessTelephone, setBusinessTelephone] = useState("")
  const shownLocation = place?.locationId
  const shownSummary = summary?.summaryId
  useEffect(() => {
    if (connectionMethod === "managed_business_number") return
    if (!recordView || !shownLocation || !shownSummary) return
    void markTestSummaryViewed(reference, shownLocation, shownSummary)
  }, [connectionMethod, recordView, reference, shownLocation, shownSummary])
  if (connectionMethod === "managed_business_number") {
    return (
      <ManagedBusinessNumberConnection
        reference={reference}
        businessName={businessName}
        locations={locations}
        summaries={summaries}
        recordView={recordView}
        managedSetupStatus={managedSetupStatus}
      />
    )
  }
  if (connectionMethod === "unknown") {
    return (
      <section className="cx-connection" aria-labelledby="cx-heading">
        <p className="ty-crumb"><PortalLink href="/portal/onboarding/setup">Setup Centre</PortalLink> / Telephone</p>
        <header className="ty-pagehead">
          <div>
            <p className="ty-eyebrow">{businessName} · Connection</p>
            <h1 id="cx-heading">Connect your business phone</h1>
            <p className="ty-sub">Telloya will confirm the telephone connection next. Do not advertise a number or change call forwarding until Telloya confirms how this line is connected. The receptionist is not answering live calls.</p>
          </div>
          <p className="ty-pill ty-wait">Waiting for Telloya</p>
        </header>
      </section>
    )
  }
  if (!place) {
    return (
      <section className="cx-connection" aria-labelledby="cx-heading">
        <p className="ty-crumb"><PortalLink href="/portal/onboarding/setup">Setup Centre</PortalLink> / Telephone</p>
        <header className="ty-pagehead">
          <div>
            <p className="ty-eyebrow">{businessName} · Connection</p>
            <h1 id="cx-heading">Connect your business phone</h1>
            <p className="ty-sub">Telloya is preparing this telephone connection. You do not need to change any settings yet. The receptionist is not answering live calls.</p>
          </div>
          <p className="ty-pill ty-wait">Waiting for Telloya</p>
        </header>
      </section>
    )
  }
  const assistance = providerConnectionAssistance(place.carrierName)
  const guideShared = place.guideShared === true && !place.e164
  const assistedOnly = Boolean(place.carrierName?.trim()) && (assistance.unsupported || (assistance.needsAssistance && !guideShared))
  const check = place.checkStatus ?? "not_started"
  const waiting = place.stage === "waiting_for_telloya" || place.stage === "before_acceptance"
  const confirmed = !guideShared && (place.stage === "confirmed" || place.customerConfirmed)
  const preparing = guideShared && !assistedOnly && !confirmed && check !== "verified" && check !== "failed" && place.stage !== "failed"
  const canConfirm = Boolean(place.e164 && place.releaseId && !assistance.needsAssistance && !confirmed && check !== "verified")
  const canEnterDetails = waiting && !guideShared && !place.e164 && !assistedOnly
  const customerOwns = canConfirm || canEnterDetails
  const canCorrectDetails = preparing && (place.stage === "ready" || place.stage === "guide_acknowledged")
  const guide = resolveCallForwardingGuide(place.carrierName)
  const supportHref = withProductContext("/portal/messages", "telloya")
  const pill = assistedOnly && assistance.unsupported
    ? "Connection assistance"
    : check === "verified"
      ? "Forwarded test succeeded"
      : check === "failed" || place.stage === "failed"
        ? "Check did not succeed"
        : preparing
          ? "Waiting for Telloya"
          : waiting
            ? "Your connection details"
            : place.stage === "confirmed" || check === "pending"
              ? "Checking the forwarded call"
              : "Set up call forwarding"

  async function saveDetails() {
    if (!businessTelephone.trim()) {
      setMessage("Enter the business number, including the country code.")
      return
    }
    setPending(true)
    setMessage(null)
    try {
      const published = providerChoice === "published"
      const response = await fetch("/api/portal/onboarding/setup/connection", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({
          operation: "save",
          reference,
          locationId: place.locationId,
          configurationVersion: place.configurationVersion,
          businessTelephone: businessTelephone.trim(),
          catalogueSlug: published ? catalogueSlug : null,
          serviceName: published ? serviceChoice : null,
          carrierName: published ? null : carrierName.trim(),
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
          <p className="ty-eyebrow">{customerOwns ? "Next step · Your action" : "Next step · Telloya"}</p>
          <h2>{assistedOnly ? "This connection needs help from Telloya." : check === "verified" ? "The forwarded test succeeded." : check === "failed" || place.stage === "failed" ? "The connection check did not succeed." : confirmed || check === "pending" ? "Telloya is checking the forwarded call." : preparing ? "Waiting for Telloya" : place.e164 ? "Set up call forwarding." : "Confirm your business number."}</h2>
          <p>{assistedOnly
            ? `${assistance.message} Message Telloya from this portal. You do not need to send another sales enquiry. This page does not turn the receptionist on.`
            : check === "verified"
              ? "A forwarded test call was correlated. The receptionist is not answering live calls until Telloya activates the service."
            : confirmed || check === "pending"
              ? "You have said forwarding is set up. That is not the technical check. The receptionist is not answering live calls."
              : preparing
                ? "Your receptionist is ready. We are preparing your telephone connection. You do not need to change any settings yet."
              : place.e164
                ? "Use your provider’s guide, keep the original settings, and tell us when forwarding is set up. Telling us is not a technical check, and the receptionist is not answering live calls."
                : "Confirm the business number and choose the provider. The guide appears here. The answering number stays hidden until a safe test is available."}</p>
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
        <p>Do not change your telephone settings from this page. Email Telloya support. The answering number stays with Telloya until the connection is ready.</p>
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
      {canCorrectDetails ? (
        <details className="cx-correct">
          <summary>Correct the provider or business number</summary>
          <form className="cx-save" aria-busy={pending || undefined} onSubmit={event => { event.preventDefault(); void saveDetails() }}>
            <label>Business number
              <input value={businessTelephone} onChange={event => setBusinessTelephone(event.target.value)} autoComplete="tel" placeholder="+441242555010" />
            </label>
            <label>Provider
              <select value={providerChoice} onChange={event => setProviderChoice(event.target.value)}>
                <option value="published">A published service</option>
                <option value="other">Other or not sure</option>
              </select>
            </label>
            {providerChoice === "published" ? (
              <label>Service
                <select value={catalogueSlug} onChange={event => {
                  const slug = event.target.value
                  setCatalogueSlug(slug)
                  setServiceChoice(slug === "3cx" ? "3CX service" : slug === "eight-x-eight" ? "8x8 service" : slug === "bt-business" ? "Traditional business phone line" : slug === "gamma" ? "Gamma service" : "")
                }}>
                  <option value="">Choose the service</option>
                  <option value="3cx">3CX</option>
                  <option value="eight-x-eight">8x8</option>
                  <option value="bt-business">BT Business traditional line</option>
                  <option value="gamma">Gamma</option>
                </select>
              </label>
            ) : (
              <label>Provider name
                <input value={carrierName} onChange={event => setCarrierName(event.target.value)} autoComplete="organization" />
              </label>
            )}
            <button type="submit" className="cx-primary" disabled={pending} aria-busy={pending || undefined}>{pending ? "Saving connection details…" : "Save connection details"}</button>
            {message ? <p role="status">{message}</p> : null}
          </form>
        </details>
      ) : null}
      {canEnterDetails ? (
        <form className="cx-save" aria-busy={pending || undefined} onSubmit={event => { event.preventDefault(); void saveDetails() }}>
          <label>Business number
            <input value={businessTelephone} onChange={event => setBusinessTelephone(event.target.value)} autoComplete="tel" placeholder="+441242555010" />
          </label>
          <label>Provider
            <select value={providerChoice} onChange={event => setProviderChoice(event.target.value)}>
              <option value="published">A published service</option>
              <option value="other">Other or not sure</option>
            </select>
          </label>
          {providerChoice === "published" ? (
            <label>Service
              <select value={catalogueSlug} onChange={event => {
                const slug = event.target.value
                setCatalogueSlug(slug)
                setServiceChoice(slug === "3cx" ? "3CX service" : slug === "eight-x-eight" ? "8x8 service" : slug === "bt-business" ? "Traditional business phone line" : slug === "gamma" ? "Gamma service" : "")
              }}>
                <option value="">Choose the service</option>
                <option value="3cx">3CX</option>
                <option value="eight-x-eight">8x8</option>
                <option value="bt-business">BT Business traditional line</option>
                <option value="gamma">Gamma</option>
              </select>
            </label>
          ) : (
            <label>Provider name
              <input value={carrierName} onChange={event => setCarrierName(event.target.value)} autoComplete="organization" />
            </label>
          )}
          <button type="submit" className="cx-primary" disabled={pending} aria-busy={pending || undefined}>{pending ? "Saving connection details…" : "Save connection details"}</button>
          {message ? <p role="status">{message}</p> : null}
          <PortalLink href={supportHref}>I need help with this</PortalLink>
        </form>
      ) : null}
      {place.e164 && place.releaseId && !assistance.needsAssistance && !confirmed && check !== "verified" ? (
        <div className="cx-actions">
          <label className="cx-check"><input type="checkbox" checked={keptSettings} onChange={event => setKeptSettings(event.target.checked)} /> I have kept the original settings</label>
          <label className="cx-check"><input type="checkbox" checked={canRestore} onChange={event => setCanRestore(event.target.checked)} /> I know how to restore them</label>
          <button type="button" className="cx-primary" disabled={pending || !keptSettings || !canRestore} aria-busy={pending || undefined} onClick={() => void submit("confirm")}>{pending ? "Saving confirmation…" : "I've set up call forwarding"}</button>
          <PortalLink href={supportHref}>I need help with this</PortalLink>
        </div>
      ) : null}
      {place.releaseId && confirmed ? (
        <div className="cx-actions">
          <button type="button" className="cx-secondary" disabled={pending} aria-busy={pending || undefined} onClick={() => void submit("withdraw")}>{pending ? "Saving…" : "I've switched forwarding off"}</button>
          <PortalLink href={supportHref}>I need help with this</PortalLink>
        </div>
      ) : null}
      {place.e164 && place.stage !== "confirmed" ? (
        <p className="cx-later"><PortalLink href="/portal/onboarding/setup">I haven&apos;t configured it yet</PortalLink></p>
      ) : null}
      {message && !canEnterDetails && !canCorrectDetails ? <p role="status">{message}</p> : null}
      {summary ? <ControlledTestSummaryCard summary={summary} /> : null}
      {preparing ? (
        <section className="ty-card" aria-labelledby="cx-guide-waiting">
          <h2 id="cx-guide-waiting">Provider guide</h2>
          <p>You can read the guide now. Do not change any settings until Telloya says the connection is ready.</p>
          <p>
            <a href={guide.href} target="_blank" rel="noopener noreferrer">{guide.linkLabel}</a>
          </p>
          <p><PortalLink href={supportHref}>My provider does not support call forwarding</PortalLink></p>
        </section>
      ) : (
        <>
          <CallForwardingHelpCard
            carrierName={place.carrierName}
            headingId="cx-forwarding-help-heading"
          />
          <section className="ty-card">
            <h2>Need help connecting?</h2>
            <p className="ty-sub">Our setup team can guide you through your provider&apos;s verified instructions and how to revert forwarding. If you cannot forward your calls, email Telloya rather than sending another sales enquiry.</p>
            <p>{telloyaContactHref
              ? <a href={telloyaContactHref}>Contact Telloya support</a>
              : <PortalLink href={supportHref}>View messages</PortalLink>}</p>
          </section>
        </>
      )}
      </div>
      <section className="ty-card">
        <h2>Connection</h2>
        <ol className="ty-steps" aria-label="Connection steps">
          <li className={guideShared || place.e164 || confirmed ? "is-complete" : "is-current"}><span>1</span><b>{assistedOnly ? "Ask Telloya for help" : "Confirm your business number"}</b><small>{assistedOnly ? "Email Telloya support" : "Choose the provider and service"}</small></li>
          <li className={confirmed || check === "verified" ? "is-complete" : place.e164 && !preparing ? "is-current" : "is-upcoming"}><span>2</span><b>Set up call forwarding</b><small>{preparing ? "Telloya is preparing the connection" : "Tell us when it is set up"}</small></li>
          <li className={check === "verified" ? "is-complete" : confirmed || check === "pending" ? "is-current" : "is-upcoming"}><span>3</span><b>Forwarded test</b><small>{check === "verified" ? "Correlated. Not live." : "Your confirmation is not that check"}</small></li>
        </ol>
      </section>
      </div>
    </section>
  )
}

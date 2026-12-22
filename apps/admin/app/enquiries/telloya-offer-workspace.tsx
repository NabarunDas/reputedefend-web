"use client"
import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import type { TelloyaSalesWorkspace } from "@/lib/commercial/telloya-sales-context"
import type { ApprovedCommercialPlan, OnboardingView } from "@/lib/commercial/onboarding"
import {
  draftChecklist,
  draftSaveReady,
  draftSelectionsEqual,
  emptyTelloyaOfferDraft,
  estimateTelloyaDraft,
  formatCustomAmountGbpInput,
  mapDraftTierToApprovedPlan,
  mapDraftTierToCataloguePresence,
  parseCustomAmountGbpInput,
  telloyaCatalogueConfigured,
  telloyaChecklistCoveredBlockers,
  telloyaChecklistCoveredExceptions,
  telloyaDraftPricingFacts,
  type TelloyaDraftPlanTier,
  type TelloyaOfferDraftPanel,
  type TelloyaOfferDraftSelection,
} from "@/lib/commercial/telloya-offer-draft"
import { formatGbpPence } from "@/lib/commercial/telloya-offer"
import {
  purchaserStatusLabel,
  type QuoteReadiness,
} from "@/lib/case-journey/quote-readiness"
import { operatingLocationPrefill, telephoneConnectionAgreementCopy } from "@/lib/enquiries/telloya-presentation"
import { CommandForm, Reason } from "../records/forms"
import { PurchaserForm } from "../commercial/purchaser-form"
import { TelloyaIssuedOfferSummary, TelloyaOfferActions, withTelloyaOperatingLocations, type TelloyaOfferPanel } from "./telloya-offer-actions"
import { TelloyaGuardLocationPicker, telloyaGuardSummaryCopy } from "./telloya-guard-location-picker"

function newKey() {
  return crypto.randomUUID()
}

function pounds(minor: number | null) {
  if (minor === null) return "Not recorded"
  return formatGbpPence(minor)
}

function planReview(plan: ApprovedCommercialPlan) {
  const name = plan.tierLabel || "Unscoped approved version"
  const minutes = plan.includedMinutes === null ? "minutes are quoted with this version" : `${plan.includedMinutes} minutes`
  return `${name}, version ${plan.versionNumber}. ${pounds(plan.amountMinor)} per month. ${minutes}.`
}

function selectionFromPanel(draft: TelloyaOfferDraftPanel, planTier: string | null): TelloyaOfferDraftSelection {
  if (draft.availability === "ready") {
    return {
      planTier: draft.planTier,
      customAmountPence: draft.customAmountPence,
      customIncludedMinutes: draft.customIncludedMinutes,
      customRequirements: draft.customRequirements,
      proposedGuardQuantity: draft.proposedGuardQuantity,
      guardLocationIds: draft.guardLocationIds,
      overageOptIn: draft.overageOptIn,
      overageCapPence: draft.overageCapPence,
      proposedManagedBusinessNumber: draft.proposedManagedBusinessNumber,
      notes: draft.notes,
      version: draft.version,
    }
  }
  return emptyTelloyaOfferDraft(planTier)
}

function standardAmountLabel(tier: TelloyaDraftPlanTier | null): string {
  const plan = telloyaDraftPricingFacts.plans.find(item => item.tier === tier)
  if (!plan || plan.amountPence === null) return ""
  return formatGbpPence(plan.amountPence)
}

export function TelloyaOfferWorkspace({
  enquiryId,
  workspace,
  offer,
  onboarding,
  draft: draftPanel,
  purchaserReadiness,
  businessName = "",
  country = "",
  locationHint = "",
  connectionPreference,
  agreedConnectionMethod,
  managedBusinessNumberEnabled = false,
  mailReady = false,
  applicationMailConfigured = false,
  recipientAuthorised = false,
}: {
  enquiryId: string
  workspace: TelloyaSalesWorkspace
  offer: TelloyaOfferPanel
  onboarding: OnboardingView
  draft: TelloyaOfferDraftPanel
  purchaserReadiness: QuoteReadiness
  businessName?: string
  country?: string
  locationHint?: string
  connectionPreference?: string
  agreedConnectionMethod?: string
  managedBusinessNumberEnabled?: boolean
  mailReady?: boolean
  applicationMailConfigured?: boolean
  recipientAuthorised?: boolean
}) {
  const router = useRouter()
  const key = useRef(newKey())
  const draftKey = useRef(newKey())
  const [status, setStatus] = useState<"working" | "done" | "error">(workspace.needsReconciliation ? "working" : "done")
  const [message, setMessage] = useState<string | null>(null)
  const [retryToken, setRetryToken] = useState(0)
  const initial = selectionFromPanel(draftPanel, workspace.planTier)
  const [draft, setDraft] = useState<TelloyaOfferDraftSelection>(() => initial)
  const [persistedDraft, setPersistedDraft] = useState<TelloyaOfferDraftSelection>(() => initial)
  const [customAmountText, setCustomAmountText] = useState(() => formatCustomAmountGbpInput(initial.customAmountPence))
  const [draftMessage, setDraftMessage] = useState<string | null>(null)
  const [draftSaving, setDraftSaving] = useState(false)
  const [previewMessage, setPreviewMessage] = useState<string | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [preview, setPreview] = useState<{
    subject: string
    text: string
    html: string
    recipient: string | null
    previewMode: "draft_estimate" | "approved_offer"
    sendable: boolean
    againstDraftVersion: number
    againstOfferVersion: number
  } | null>(null)
  const previewKey = useRef(newKey())
  const supported = onboarding.supported ? onboarding : null
  const request = supported?.request ?? null
  const version = request?.version ?? 0
  const plans = supported?.approvedPlans ?? []
  const offerable = plans.filter(plan => plan.offerable)
  const catalogueConfigured = telloyaCatalogueConfigured(plans)
  const businessLocations = supported?.locations ?? []
  const selectedLocations = businessLocations.filter(item => item.selected)
  const usableBusinesses = supported?.businesses.filter(item => item.membership !== "revoked") ?? []
  const offerReady = offer.availability === "ready"
  const draftStorageReady = draftPanel.availability === "ready"
  const draftLocked = draftPanel.availability === "locked" || Boolean(request?.subscriptionId) || offerReady
  const estimate = useMemo(() => estimateTelloyaDraft({
    planTier: draft.planTier,
    customAmountPence: draft.customAmountPence,
    customIncludedMinutes: draft.customIncludedMinutes,
    proposedGuardQuantity: draft.guardLocationIds.length > 0 ? draft.guardLocationIds.length : draft.proposedGuardQuantity,
    proposedManagedBusinessNumber: draft.proposedManagedBusinessNumber,
    overageOptIn: draft.overageOptIn,
    overageCapPence: draft.overageCapPence,
  }), [draft])
  const purchaserOfferReady = purchaserReadiness.status === "verified"
    && purchaserReadiness.taxPath === "uk_not_charged"
  const showPurchaserForm = Boolean(request?.businessId)
    && (purchaserReadiness.status === "missing"
      || purchaserReadiness.status === "pending"
      || purchaserReadiness.status === "conflicting"
      || (purchaserReadiness.status === "verified" && !purchaserOfferReady))
  const checklist = draftChecklist({
    termsConfigured: supported?.termsConfigured === true,
    catalogueConfigured,
    membershipVerified: supported?.membership === "verified" || workspace.authorityAttested,
    purchaserVerified: purchaserOfferReady,
    selectedLocations: selectedLocations.length,
    offerReady,
    mailReady,
    applicationMailConfigured,
    recipientAuthorised,
  })
  const incompleteChecklist = checklist.filter(item =>
    !item.ready
    && item.code !== "offer"
    && item.code !== "mail"
    && item.code !== "application_mail"
    && item.code !== "recipient"
  )
  const coveredBlockerCodes = new Set(
    incompleteChecklist.flatMap(item =>
      telloyaChecklistCoveredBlockers[item.code as keyof typeof telloyaChecklistCoveredBlockers] ?? [],
    ),
  )
  const coveredExceptionCodes = new Set(
    incompleteChecklist.flatMap(item =>
      telloyaChecklistCoveredExceptions[item.code as keyof typeof telloyaChecklistCoveredExceptions] ?? [],
    ),
  )
  const uniqueBlockers = workspace.blockers.filter(item => !(coveredBlockerCodes as Set<string>).has(item.code))
  const uniqueExceptions = workspace.exceptions.filter(item => !(coveredExceptionCodes as Set<string>).has(item.code))
  const unsavedChanges = !draftSelectionsEqual(draft, persistedDraft)
  const draftSavedClean = persistedDraft.version > 0 && !unsavedChanges
  const savedGuardUnresolved = draftSavedClean
    && persistedDraft.proposedGuardQuantity > 0
    && persistedDraft.guardLocationIds.length === 0
  const matchedApproved = mapDraftTierToApprovedPlan(offerable, persistedDraft.planTier, {
    customAmountPence: persistedDraft.customAmountPence,
    customIncludedMinutes: persistedDraft.customIncludedMinutes,
  })
  const matchedCatalogue = mapDraftTierToCataloguePresence(plans, persistedDraft.planTier, {
    customAmountPence: persistedDraft.customAmountPence,
    customIncludedMinutes: persistedDraft.customIncludedMinutes,
  })
  const contactVerified = supported?.contactVerified === true
  const canApproveSend = Boolean(
    supported
    && request
    && !request.subscriptionId
    && (supported.membership === "verified" || workspace.authorityAttested)
    && purchaserOfferReady
    && selectedLocations.length > 0
    && supported.termsConfigured
    && matchedApproved
    && draftSavedClean
    && !savedGuardUnresolved
    && persistedDraft.planTier,
  )
  const canResumeApproveSend = offer.availability === "ready"
    && offer.state === "OFFERED"
    && !offer.emailQueued
  const quoteSavedBlocked = draftSavedClean && !canApproveSend && !offerReady
  let officialSummary = "Choose an approved version to see the official offer total."
  if (matchedApproved && matchedApproved.amountMinor !== null) {
    const guards = matchedApproved.guardAddonUnitMinor === 999 ? persistedDraft.guardLocationIds.length : 0
    const guardAmount = (matchedApproved.guardAddonUnitMinor ?? 0) * guards
    const managedAmount = persistedDraft.proposedManagedBusinessNumber
      ? telloyaDraftPricingFacts.managedBusinessNumberPence
      : 0
    const total = matchedApproved.amountMinor + guardAmount + managedAmount
    const parts = [`Telloya ${pounds(matchedApproved.amountMinor)}`]
    if (guards > 0) {
      parts.push(`Relaunch Guard ${pounds(guardAmount)} for ${guards} location${guards === 1 ? "" : "s"}`)
    }
    if (managedAmount > 0) {
      parts.push(`Managed Business Number ${pounds(managedAmount)}`)
    }
    officialSummary = parts.length === 1
      ? `Official offer total ${pounds(total)} per month for Telloya alone.`
      : `Official offer total ${pounds(total)} per month. ${parts.join(" plus ")}.`
  }
  const issuedOffer = offerReady
  const nextRequiredAction = issuedOffer
    ? canResumeApproveSend
      ? "Approve & Send Offer to queue the personalised email. The commercial offer is already prepared. Queued does not mean delivered."
      : null
    : !purchaserOfferReady && Boolean(request?.businessId)
    ? null
    : canResumeApproveSend
      ? "Approve & Send Offer to queue the personalised email. The commercial offer is already prepared. Queued does not mean delivered."
      : canApproveSend
        ? mailReady && applicationMailConfigured && recipientAuthorised
          ? "Approve & Send Offer. It prepares the commercial offer and queues the personalised email. Queued does not mean delivered."
          : mailReady
            ? applicationMailConfigured
              ? "Approve & Send can prepare the commercial offer. DEV recipient authorisation is not confirmed for this customer, so the customer email cannot queue."
              : "Approve & Send can prepare the commercial offer. Application mail configuration is not ready, so the customer email cannot queue yet."
            : "Approve & Send can prepare the commercial offer. Offer email controls are not approved yet, so the customer email cannot queue until those controls are ready."
        : quoteSavedBlocked
          ? null
          : !draftSavedClean && persistedDraft.version > 0 && unsavedChanges
            ? "Update the saved draft before Approve & Send."
            : !draftSavedClean && selectedLocations.length > 0 && purchaserOfferReady
              ? "Save a quote draft before Approve & Send."
              : selectedLocations.length === 0
                ? "Confirm an operating location before preparing an official offer."
                : null
  const offerVersion = offer.availability === "ready" ? offer.version : 0
  const previewMatchesVersions = issuedOffer
    ? preview != null && preview.againstOfferVersion === offerVersion
    : preview != null
      && preview.againstDraftVersion === persistedDraft.version
      && preview.againstOfferVersion === offerVersion
  const previewOutdated = !issuedOffer && unsavedChanges && persistedDraft.version > 0
  const previewCurrent = issuedOffer
    ? previewMatchesVersions
    : previewMatchesVersions && !unsavedChanges

  useEffect(() => {
    if (!workspace.needsReconciliation) return
    let active = true
    void (async () => {
      try {
        const response = await fetch("/api/enquiries/telloya-sales-context", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "idempotency-key": key.current,
          },
          body: JSON.stringify({ enquiryId, operation: "bootstrap" }),
        })
        const body = await response.json().catch(() => ({ message: "We couldn’t prepare the offer workspace." }))
        if (!active) return
        if (!response.ok) {
          setStatus("error")
          setMessage(typeof body.message === "string" ? body.message : "We couldn’t prepare the offer workspace.")
          return
        }
        setStatus("done")
        setMessage(typeof body.message === "string" ? body.message : null)
        router.refresh()
      } catch {
        if (!active) return
        setStatus("error")
        setMessage("We couldn’t prepare the offer workspace. Reload the enquiry before trying again.")
      }
    })()
    return () => { active = false }
  }, [enquiryId, router, workspace.needsReconciliation, retryToken])

  function resume() {
    key.current = newKey()
    setMessage(null)
    setStatus("working")
    setRetryToken(value => value + 1)
  }

  function setPlan(tier: TelloyaDraftPlanTier | "") {
    if (draftLocked) return
    if (tier === "") {
      setDraft(current => ({
        ...current,
        planTier: null,
        customAmountPence: null,
        customIncludedMinutes: null,
        customRequirements: "",
      }))
      setCustomAmountText("")
      return
    }
    if (tier === "custom") {
      setDraft(current => ({ ...current, planTier: tier }))
      return
    }
    setDraft(current => ({
      ...current,
      planTier: tier,
      customAmountPence: null,
      customIncludedMinutes: null,
      customRequirements: "",
    }))
    setCustomAmountText("")
  }

  function setGuardQuantity(value: number) {
    if (draftLocked) return
    const next = Number.isFinite(value) ? Math.max(0, Math.min(50, Math.trunc(value))) : 0
    setDraft(current => ({ ...current, proposedGuardQuantity: next, guardLocationIds: [] }))
  }

  async function previewEmail() {
    if (previewBusy) return
    setPreviewBusy(true)
    setPreviewMessage(null)
    previewKey.current = newKey()
    try {
      const response = await fetch("/api/enquiries/offer", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": previewKey.current,
        },
        body: JSON.stringify({
          operation: "preview",
          enquiryId,
        }),
      })
      const body = await response.json().catch(() => ({ message: "We couldn’t preview the offer email." }))
      if (!response.ok) {
        setPreview(null)
        setPreviewMessage(typeof body.message === "string" ? body.message : "We couldn’t preview the offer email.")
        return
      }
      const previewMode = body.previewMode === "approved_offer" ? "approved_offer" : "draft_estimate"
      setPreview({
        subject: typeof body.subject === "string" ? body.subject : "",
        text: typeof body.text === "string" ? body.text : "",
        html: typeof body.html === "string" ? body.html : "",
        recipient: typeof body.recipient === "string" ? body.recipient : null,
        previewMode,
        sendable: false,
        againstDraftVersion: persistedDraft.version,
        againstOfferVersion: offer.availability === "ready" ? offer.version : 0,
      })
      setPreviewMessage(
        typeof body.message === "string"
          ? body.message
          : previewMode === "draft_estimate"
            ? "Illustrative draft — not an approved offer; no email sent."
            : "Email preview ready. Nothing was queued or sent.",
      )
    } catch {
      setPreview(null)
      setPreviewMessage("We couldn’t preview the offer email. Reload the enquiry before trying again.")
    } finally {
      setPreviewBusy(false)
    }
  }

  async function saveDraft() {
    if (draftLocked || draftSaving || !draftSaveReady(draft)) return
    setDraftSaving(true)
    setDraftMessage(null)
    draftKey.current = newKey()
    try {
      const response = await fetch("/api/enquiries/telloya-offer-draft", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": draftKey.current,
        },
        body: JSON.stringify({
          enquiryId,
          expectedVersion: draft.version,
          planTier: draft.planTier,
          customAmountPence: draft.planTier === "custom" ? draft.customAmountPence : null,
          customIncludedMinutes: draft.planTier === "custom" ? draft.customIncludedMinutes : null,
          customRequirements: draft.planTier === "custom" ? draft.customRequirements : "",
          proposedGuardQuantity: draft.proposedGuardQuantity,
          guardLocationIds: draft.guardLocationIds,
          proposedManagedBusinessNumber: draft.proposedManagedBusinessNumber,
          overageOptIn: draft.overageOptIn,
          overageCapPence: draft.overageCapPence,
          notes: draft.notes,
        }),
      })
      const body = await response.json().catch(() => ({ message: "We couldn’t save the draft estimate." }))
      if (!response.ok) {
        setDraftMessage(typeof body.message === "string" ? body.message : "We couldn’t save the draft estimate.")
        return
      }
      const nextVersion = Number.isInteger(body.version) ? body.version as number : draft.version
      const saved: TelloyaOfferDraftSelection = {
        ...draft,
        customAmountPence: draft.planTier === "custom" ? draft.customAmountPence : null,
        customIncludedMinutes: draft.planTier === "custom" ? draft.customIncludedMinutes : null,
        customRequirements: draft.planTier === "custom" ? draft.customRequirements : "",
        version: nextVersion,
      }
      setDraft(saved)
      setPersistedDraft(saved)
      setPreview(null)
      setPreviewMessage(null)
      setDraftMessage(typeof body.message === "string" ? body.message : "Draft saved.")
      router.refresh()
    } catch {
      setDraftMessage("We couldn’t save the draft estimate. Reload the enquiry before trying again.")
    } finally {
      setDraftSaving(false)
    }
  }

  return <section className="panel workspace" aria-labelledby="telloya-offer-workspace-title">
    <p className="eyebrow">Telloya offer</p>
    <h2 id="telloya-offer-workspace-title">Personalised offer workspace</h2>
    <p role="status">
      {issuedOffer
        ? "Issued offer. This summary is drawn from the commercial offer that was issued. Preview and queued email use this issued offer."
        : persistedDraft.version > 0
          ? "Editable draft. Preview uses the last saved draft, not unsaved calculator changes."
          : "Editable draft. Save a draft before previewing or issuing an offer."}
    </p>
    <dl>
      <dt>Customer</dt><dd>{workspace.customerSummary}</dd>
      <dt>Business</dt><dd>{workspace.businessSummary}</dd>
      <dt>Voice location</dt><dd>{workspace.voiceLocationSummary}</dd>
      <dt>Enquiry plan interest</dt><dd>{workspace.planInterest}</dd>
    </dl>

    {status === "working" && <p role="status">Preparing the offer workspace from the completed demonstration…</p>}
    {status === "error" && message && <div className="notice notice-warning" role="alert"><p>{message}</p><p><button type="button" onClick={resume}>Retry sales-context preparation</button></p></div>}
    {status === "done" && message && <p className="muted">{message}</p>}
    {status === "done" && nextRequiredAction && (
      <div className="notice" role="status">
        <p><strong>Next required action.</strong> {nextRequiredAction}</p>
      </div>
    )}

    {supported && request && supported.membership === "pending" && workspace.authorityAttested && !contactVerified && (
      <p className="muted" role="status">
        Demo attestation is recorded. Approve &amp; Send includes Customer Portal access in the offer email.
        Mailbox proof and membership finalisation happen when the customer signs in — no separate invitation step.
      </p>
    )}

    {request?.businessId && (purchaserReadiness.status === "missing" || purchaserReadiness.status === "pending" || purchaserReadiness.status === "conflicting" || (purchaserReadiness.status === "verified" && !purchaserOfferReady)) && (
      <div className="notice notice-warning" role="status">
        <h3>Purchasing establishment</h3>
        <p><strong>Next required action.</strong> {purchaserReadiness.status === "missing"
          ? "Record and verify the purchasing establishment before issuing a binding offer. Do not infer it from the service location, listing country, or enquiry country."
          : purchaserReadiness.status === "pending"
            ? "A saved note is not a verified purchasing establishment. Verify the purchaser before Approve & Send. Existing accepted offers recover payment readiness once verification is recorded — do not reissue the offer for that alone."
            : purchaserReadiness.status === "conflicting"
              ? "Purchasing records need review. Resolve the conflicting establishment before Approve & Send."
              : "Purchaser country or seller VAT is not eligible for a binding Telloya offer yet. Resolve commercial eligibility before Approve & Send."}</p>
        {showPurchaserForm && (
          <PurchaserForm
            businessId={request.businessId}
            businessName={usableBusinesses.find(item => item.id === request.businessId)?.name || businessName || "Business"}
            customerName={supported?.customer?.name}
            guided
          />
        )}
      </div>
    )}

    {supported && request && supported.step === "business" && usableBusinesses.length > 0 && <div>
      <h3>Confirm business</h3>
      <p>Choose the matching business or create a provisional one.</p>
      {usableBusinesses.map(business => <CommandForm
        key={business.id}
        endpoint="telloya-sales-context"
        actionUrl="/api/enquiries/telloya-sales-context"
        submitLabel={`Confirm ${business.name || "this business"}`}
        payload={() => ({ operation: "confirm_business", enquiryId, businessId: business.id })}
      >
        <p>{business.name} · {business.membership === "verified" ? "Authority verified" : "Authority pending"}</p>
      </CommandForm>)}
      <CommandForm endpoint="onboarding" actionUrl="/api/enquiries/onboarding" submitLabel="Create provisional business" payload={form => ({
        operation: "match_business",
        version,
        enquiryId,
        create: true,
        name: form.get("name"),
        website: form.get("website") || "",
        membership: "pending",
        reason: form.get("reason"),
      })}>
        <label>Business name<input name="name" required maxLength={200} defaultValue={businessName} /></label>
        <label>Website (optional)<input name="website" type="url" maxLength={2048} defaultValue="" /></label>
        <Reason label="Why is a provisional business needed?" />
      </CommandForm>
    </div>}

    {supported && request && selectedLocations.length === 0 && (supported.step === "locations" || Boolean(request.businessId)) && <div>
      <h3>Confirm operating location</h3>
      <p>Confirm one operating location before preparing an official offer. Prefer the location already confirmed at demo completion when it is listed here.</p>
      {supported.locations.map(location => <CommandForm
        key={location.id}
        endpoint="telloya-sales-context"
        actionUrl="/api/enquiries/telloya-sales-context"
        submitLabel={`Confirm ${location.name || "this location"}`}
        payload={() => ({ operation: "confirm_location", enquiryId, locationId: location.id })}
      >
        <p>{location.name} · {location.country}</p>
      </CommandForm>)}
      <CommandForm endpoint="telloya-sales-context" actionUrl="/api/enquiries/telloya-sales-context" submitLabel="Add proposed location" payload={form => ({
        operation: "create_location",
        enquiryId,
        locationName: form.get("locationName"),
        country: form.get("country"),
      })}>
        <label>Location name<input name="locationName" required maxLength={200} defaultValue={operatingLocationPrefill(locationHint, businessName)} /></label>
        <label>Country<input name="country" required maxLength={100} defaultValue={country || "United Kingdom"} /></label>
      </CommandForm>
    </div>}

    {issuedOffer && offer.availability === "ready" ? (
      <TelloyaIssuedOfferSummary offer={offer} />
    ) : <div className="telloya-offer-calculator">
      <h3>Choose Telloya plan</h3>
      <p className="muted">Draft estimate only. Changing a draft is not customer consent and does not create an official offer.</p>
      <label>Plan
        <select
          value={draft.planTier ?? ""}
          disabled={draftLocked}
          onChange={event => setPlan(event.target.value as TelloyaDraftPlanTier | "")}
        >
          <option value="">Choose a plan</option>
          {telloyaDraftPricingFacts.plans.map(plan => <option key={plan.tier} value={plan.tier}>
            {plan.name}
            {plan.amountPence === null
              ? " — enter amount"
              : ` — ${formatGbpPence(plan.amountPence)} / ${plan.minutesPerMonth} min`}
          </option>)}
        </select>
      </label>

      {draft.planTier && draft.planTier !== "custom" && <label>Monthly amount (£)
        <input type="text" readOnly value={standardAmountLabel(draft.planTier).replace("£", "")} />
      </label>}

      {draft.planTier === "custom" && <>
        <label>Monthly amount (£)
          <input
            type="text"
            inputMode="decimal"
            placeholder="0.00"
            value={customAmountText}
            disabled={draftLocked}
            onChange={event => {
              const next = event.target.value
              setCustomAmountText(next)
              setDraft(current => ({
                ...current,
                customAmountPence: parseCustomAmountGbpInput(next),
              }))
            }}
          />
        </label>
        <details>
          <summary>Custom details</summary>
          <label>Included minutes
            <input
              type="number"
              min={1}
              max={telloyaDraftPricingFacts.customIncludedMinutesMax}
              value={draft.customIncludedMinutes ?? ""}
              disabled={draftLocked}
              onChange={event => {
                const raw = event.target.value.trim()
                if (raw === "") {
                  setDraft(current => ({ ...current, customIncludedMinutes: null }))
                  return
                }
                const minutes = Number(raw)
                if (!Number.isInteger(minutes) || minutes < 1 || minutes > telloyaDraftPricingFacts.customIncludedMinutesMax) {
                  setDraft(current => ({ ...current, customIncludedMinutes: null }))
                  return
                }
                setDraft(current => ({ ...current, customIncludedMinutes: minutes }))
              }}
            />
          </label>
          <label>Special requirements
            <textarea
              maxLength={1000}
              value={draft.customRequirements}
              disabled={draftLocked}
              onChange={event => setDraft(current => ({
                ...current,
                customRequirements: event.target.value.slice(0, 1000),
              }))}
            />
          </label>
          <p className="muted">Included minutes must be confirmed before an official Custom offer can be prepared. A Custom amount is a proposed price only until commercial approval creates a matching approved plan version.</p>
        </details>
      </>}

      {managedBusinessNumberEnabled ? <div className="telloya-addon-card telloya-addon-card-connection">
        <h3>Telephone connection</h3>
        <p>
          {telephoneConnectionAgreementCopy({ agreedConnectionMethod, connectionPreference })}
          {" "}Existing number remains the default. Chargeable Managed Business Number requires this explicit selection and is not taken from the enquiry preference. It is a separate add-on from Relaunch Guard.
        </p>
        <fieldset disabled={draftLocked}>
          <legend className="sr-only">Telephone connection</legend>
          <label className="checkbox">
            <input
              type="radio"
              name="telephone-connection"
              checked={!draft.proposedManagedBusinessNumber}
              onChange={() => setDraft(current => ({ ...current, proposedManagedBusinessNumber: false }))}
            />
            Existing number · Included · Customer-managed call forwarding
          </label>
          <label className="checkbox">
            <input
              type="radio"
              name="telephone-connection"
              checked={draft.proposedManagedBusinessNumber}
              onChange={() => setDraft(current => ({ ...current, proposedManagedBusinessNumber: true }))}
            />
            Managed Business Number · {formatGbpPence(telloyaDraftPricingFacts.managedBusinessNumberPence)}/month · Telloya-managed routing
          </label>
        </fieldset>
      </div> : null}

      <div className="telloya-addon-card telloya-addon-card-guard">
      <h3>Relaunch Guard</h3>
      <p className="muted">Optional add-on at {formatGbpPence(telloyaDraftPricingFacts.guardUnitPence)} per location / month. It is not included unless you select Yes for a location. Guard locations are chosen separately from the single Telloya receptionist operating location and do not add receptionist capacity.</p>
      {workspace.guardInterestSummary.includes("Guard interest") && draft.guardLocationIds.length === 0 ? (
        <p className="muted" role="note">
          Enquiry Guard interest is not a chargeable selection. The saved draft estimate stays Telloya-only (for example Growth {formatGbpPence(7900)}) until Admin selects Yes for explicit Guard locations ({formatGbpPence(telloyaDraftPricingFacts.guardUnitPence)} each — for example {formatGbpPence(8899)} with one Guard location).
        </p>
      ) : null}
      {businessLocations.length > 0
        ? <TelloyaGuardLocationPicker
          locations={businessLocations.map(location => ({
            id: location.id,
            name: location.name,
            operating: location.selected,
          }))}
          selectedIds={draft.guardLocationIds}
          onChange={ids => {
            if (draftLocked) return
            setDraft(current => ({ ...current, guardLocationIds: ids, proposedGuardQuantity: ids.length }))
          }}
          disabled={draftLocked}
          guardUnitMinor={telloyaDraftPricingFacts.guardUnitPence}
          planAmountMinor={estimate.planAmountPence}
          managedAmountMinor={draft.proposedManagedBusinessNumber ? telloyaDraftPricingFacts.managedBusinessNumberPence : 0}
        />
        : <>
          <label>Proposed Guard quantity
            <input
              type="number"
              min={0}
              max={50}
              value={draft.proposedGuardQuantity}
              disabled={draftLocked}
              onChange={event => setGuardQuantity(Number(event.target.value))}
            />
            <span className="muted"> Draft estimate only until business locations are available for explicit Guard selection.</span>
          </label>
          <p className="telloya-guard-summary" role="status">
            {telloyaGuardSummaryCopy({
              selectedCount: draft.proposedGuardQuantity,
              guardUnitMinor: telloyaDraftPricingFacts.guardUnitPence,
              planAmountMinor: estimate.planAmountPence,
              managedAmountMinor: draft.proposedManagedBusinessNumber ? telloyaDraftPricingFacts.managedBusinessNumberPence : 0,
            })}
          </p>
        </>}
      </div>

      <details>
        <summary>Optional overage policy</summary>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.overageOptIn}
            disabled={draftLocked}
            onChange={event => setDraft(current => ({
              ...current,
              overageOptIn: event.target.checked,
              overageCapPence: event.target.checked ? current.overageCapPence : null,
            }))}
          />
          Propose overage in the offer at {formatGbpPence(telloyaDraftPricingFacts.overageRatePence)}/min
        </label>
        {draft.overageOptIn && <label>Proposed spending cap (£)
          <input
            type="number"
            min={0.01}
            step={0.01}
            value={draft.overageCapPence == null ? "" : (draft.overageCapPence / 100).toFixed(2)}
            disabled={draftLocked}
            onChange={event => {
              const raw = event.target.value.trim()
              if (raw === "") {
                setDraft(current => ({ ...current, overageCapPence: null }))
                return
              }
              const poundsValue = Number(raw)
              if (!Number.isFinite(poundsValue) || poundsValue <= 0) {
                setDraft(current => ({ ...current, overageCapPence: null }))
                return
              }
              setDraft(current => ({
                ...current,
                overageCapPence: Math.max(1, Math.round(poundsValue * 100)),
              }))
            }}
          />
        </label>}
        <p className="muted">This is a proposed offer term only. It is not customer consent. Charging still requires authenticated customer opt-in and a customer-approved spending cap. Overage is never part of the fixed monthly total.</p>
      </details>

      <label>Special notes
        <textarea
          maxLength={1000}
          value={draft.notes}
          disabled={draftLocked}
          onChange={event => setDraft(current => ({ ...current, notes: event.target.value.slice(0, 1000) }))}
        />
      </label>

      <details>
        <summary>Commercial safeguards</summary>
        <p>Draft calculator changes are not customer consent and do not create an official offer. Enquiry connection preference and Guard interest are not chargeable selections. Overage still needs authenticated customer opt-in and a spending cap. Approve &amp; Send queues email only after the recorded gates pass; it does not send automatically or create a subscription.</p>
      </details>

      <div className="notice" role="status">
        <p><strong>Draft estimate</strong></p>
        <ul>{estimate.summaryLines.map(line => <li key={line}>{line}</li>)}</ul>
        <p><strong>{estimate.totalLabel}</strong></p>
      </div>

      {unsavedChanges && persistedDraft.version > 0 && <p className="notice notice-warning" role="status">Unsaved changes. The email preview is outdated until you update the draft. Update the draft before preparing an official offer.</p>}
      {!draftLocked && <p>
        <button
          type="button"
          onClick={() => void saveDraft()}
          disabled={draftSaving || !draftStorageReady || !draftSaveReady(draft)}
        >
          {persistedDraft.version > 0 ? "Update draft" : "Save draft"}
        </button>
      </p>}
      {!draftLocked && !draftStorageReady && <p className="muted">Draft saving will be available after DEV setup. The calculator still works for this session.</p>}
      {draftLocked && <p className="muted">Draft editing is locked because this request is closed or an official offer already exists.</p>}
      {draftMessage && <p className="muted" role="status">{draftMessage}</p>}
    </div>}

    {request?.businessId && purchaserOfferReady && (
      <div>
        <h3>Purchasing establishment</h3>
        <p>{purchaserStatusLabel(purchaserReadiness)}</p>
        {purchaserReadiness.legalName && purchaserReadiness.countryLabel && (
          <p className="muted" role="status">
            Verified purchaser {purchaserReadiness.legalName} · {purchaserReadiness.countryLabel}. Binding offers stay closed until this record and seller VAT remain eligible for Checkout.
          </p>
        )}
      </div>
    )}
    {request?.businessId && purchaserReadiness.status === "unavailable" && (
      <p className="notice notice-warning" role="status">
        Purchasing verification could not be confirmed. Reload this enquiry before continuing.
      </p>
    )}

    <div>
      <h3>Before this can be sent</h3>
      <ul className="telloya-send-checklist">
        {checklist.map(item => (
          <li key={item.code} className={item.ready ? "is-complete" : "is-pending"}>
            {item.ready ? "✓" : "○"} {item.label}
            <span className="sr-only">{item.ready ? "Completed" : "Required"}</span>
          </li>
        ))}
      </ul>
    </div>

    {!issuedOffer && draftSavedClean && persistedDraft.planTier === "custom" && matchedApproved == null && <p className="notice" role="status">
      Custom draft saved — approval required to issue offer. Convert this proposed amount through the existing commercial plan-approval process, then reload so the approved Custom version matches the saved draft.
    </p>}

    {!issuedOffer && savedGuardUnresolved && <p className="notice notice-warning" role="status">
      The saved draft still has a proposed Guard quantity. Confirm explicit Guard locations and update the draft, or clear the proposed quantity, before preparing an official offer.
    </p>}

    {quoteSavedBlocked && <div className="notice notice-warning" role="status">
      <p>Quote saved — cannot send yet.</p>
      <ul>
        {incompleteChecklist.map(item => <li key={item.code}>{item.label}</li>)}
        {uniqueBlockers.map(item => <li key={item.code}>{item.message}</li>)}
        {uniqueExceptions.map(item => <li key={item.code}>{item.message}</li>)}
        {savedGuardUnresolved && <li>Confirm explicit Guard locations or clear the proposed quantity.</li>}
        {persistedDraft.planTier === "custom" && matchedApproved == null && <li>Custom draft still needs a matching approved catalogue version.</li>}
        {catalogueConfigured && offerable.length === 0 && selectedLocations.length > 0 && matchedApproved == null && persistedDraft.planTier && persistedDraft.planTier !== "custom" && (
          <li>No approved catalogue version matches this saved draft amount and minutes for the confirmed location quantity.</li>
        )}
      </ul>
    </div>}

    {!issuedOffer && canApproveSend && matchedApproved && <div>
      <h3>Review &amp; approve</h3>
      <p>Uses the saved draft version {persistedDraft.version} and the matching approved catalogue version. Approve &amp; Send prepares the commercial offer and queues the personalised email. Queued does not mean delivered. Draft save never sends email.</p>
      <CommandForm endpoint="offer" actionUrl="/api/enquiries/offer" submitLabel="Approve & Send Offer" payload={form => ({
        operation: "approve_send",
        enquiryId,
        expectedDraftVersion: persistedDraft.version,
        reason: form.get("reason"),
      })}>
        <fieldset>
          <legend>Itemised quote for this saved draft</legend>
          <p>{planReview(matchedApproved)}</p>
          {matchedApproved.guardAddonUnitMinor === 999 && <p className="muted">
            Relaunch Guard locations from the saved draft: {persistedDraft.guardLocationIds.length === 0
              ? "none"
              : persistedDraft.guardLocationIds.map(id => businessLocations.find(location => location.id === id)?.name ?? id).join(", ")}.
          </p>}
          <p>{officialSummary}</p>
        </fieldset>
        <Reason label="Why is this offer being approved and sent?" />
      </CommandForm>
    </div>}

    {canResumeApproveSend && offer.availability === "ready" && <div>
      <h3>Approve &amp; Send Offer</h3>
      <p>
        The commercial offer is already prepared. Approving queues the personalised email from this issued subscription
        {offer.offerRef ? ` (${offer.offerRef})` : ""}, including its current plan, Guard selections, and Managed Business Number.
        It does not re-prepare from the locked draft. Queued does not mean delivered.
      </p>
      <CommandForm endpoint="offer" actionUrl="/api/enquiries/offer" submitLabel="Approve & Send Offer" payload={() => ({
        operation: "mail",
        subscriptionId: offer.subscriptionId,
        expectedVersion: offer.version,
      })}>
        <p className="muted">Uses the authorised offer-mail command for this issued offer. Recipient, current-offer, version, eligibility and idempotency checks stay in that command.</p>
      </CommandForm>
    </div>}

    {!issuedOffer && !canApproveSend && draftSavedClean && matchedCatalogue == null && catalogueConfigured && selectedLocations.length > 0 && (supported?.membership === "verified" || workspace.authorityAttested) && persistedDraft.planTier && persistedDraft.planTier !== "custom" && (
      <p className="muted">An approved catalogue version matching the saved draft is required before Approve &amp; Send.</p>
    )}
    {!issuedOffer && !canApproveSend && draftSavedClean && matchedCatalogue != null && matchedApproved == null && selectedLocations.length === 0 && (
      <p className="muted">Confirm an operating location before Approve &amp; Send. The approved catalogue already matches this saved draft.</p>
    )}
    {!issuedOffer && !canApproveSend && draftSavedClean && matchedCatalogue != null && matchedApproved == null && selectedLocations.length > 0 && !(supported?.membership === "verified" || workspace.authorityAttested) && (
      <p className="muted">Record demo attestation of business authority before Approve &amp; Send. The approved catalogue already matches this saved draft.</p>
    )}
    {!issuedOffer && !canApproveSend && draftSavedClean && matchedApproved != null && selectedLocations.length > 0 && (supported?.membership === "verified" || workspace.authorityAttested) && !purchaserOfferReady && (
      <p className="muted">Verify the purchasing establishment before Approve &amp; Send. The approved catalogue already matches this saved draft.</p>
    )}
    {!issuedOffer && !canApproveSend && unsavedChanges && persistedDraft.version > 0 && <p className="muted">Save or discard unsaved calculator changes before Approve &amp; Send.</p>}

    <div>
      <h3>Preview email</h3>
      <p className="muted">{issuedOffer
        ? "Read-only composition from the issued offer. Preview does not queue or send email."
        : "Read-only composition from the last saved draft. Preview does not queue or send email."}</p>
      {previewOutdated && <p className="notice notice-warning" role="status">Unsaved calculator changes make this preview outdated. Update the draft, then preview again.</p>}
      {preview && !previewCurrent && !previewOutdated && <p className="notice notice-warning" role="status">The stored email preview is outdated. Preview again to see the current composition.</p>}
      <p><button type="button" onClick={() => void previewEmail()} disabled={previewBusy || previewOutdated || (!issuedOffer && persistedDraft.version < 1)}>Preview email</button></p>
      {previewMessage && (previewCurrent || !preview) && <p className="muted" role="status">{previewMessage}</p>}
      {previewCurrent && preview && <div className="email-preview notice" role="region" aria-label="Offer email preview">
        {preview.previewMode === "draft_estimate"
          ? <p role="status"><strong>Illustrative draft — not an approved offer; no email sent</strong></p>
          : <p role="status">Approved-offer composition preview. Nothing was queued or sent.</p>}
        <p><span className="email-preview-label">Recipient</span> <span>{preview.recipient || "Not set"}</span></p>
        <p><span className="email-preview-label">Subject</span> <span>{preview.subject || "No subject"}</span></p>
        <iframe
          className="email-preview-frame email-preview-frame-branded"
          title={preview.previewMode === "draft_estimate" ? "Telloya draft estimate email preview" : "Telloya offer email preview"}
          sandbox=""
          srcDoc={preview.html || "<p>No HTML body</p>"}
        />
        <details>
          <summary>Plain-text version</summary>
          <pre>{preview.text || "(empty)"}</pre>
        </details>
      </div>}
    </div>

    {offerReady && <TelloyaOfferActions offer={offer.availability === "ready"
      ? {
        ...offer,
        locations: withTelloyaOperatingLocations(
          offer.locations ?? [],
          businessLocations.length > 0
            ? new Set(businessLocations.filter(item => item.selected).map(item => item.id))
            : null,
        ),
      }
      : offer} />}
    {!offerReady && <p className="muted">{workspace.primaryLabel}</p>}
  </section>
}

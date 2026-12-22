"use client"
import { useMemo, useState } from "react"
import { formatGbpPence } from "@/lib/commercial/telloya-offer"
import { telloyaDraftPricingFacts } from "@/lib/commercial/telloya-offer-draft"
import { CommandForm } from "../records/forms"
import { TelloyaGuardLocationPicker } from "./telloya-guard-location-picker"

export type TelloyaOfferPlan = { id: string; tier: string; label: string; amountMinor: number; includedMinutes: number | null; locationCap: number }
export type TelloyaOfferLocation = { id: string; name: string; selected: boolean; operating?: boolean }

/** Pass operating status only when it is known. Unknown is omitted, not guessed. */
export function telloyaGuardPickerLocations(
  locations: readonly TelloyaOfferLocation[],
): { id: string; name: string; operating?: boolean }[] {
  return locations.map(location => ({
    id: location.id,
    name: location.name,
    ...(typeof location.operating === "boolean" ? { operating: location.operating } : {}),
  }))
}

/** Mark Telloya operating locations from onboarding selection when that list is available. */
export function withTelloyaOperatingLocations(
  locations: readonly TelloyaOfferLocation[],
  operatingIds: ReadonlySet<string> | null,
): TelloyaOfferLocation[] {
  if (!operatingIds) return locations.map(location => ({ id: location.id, name: location.name, selected: location.selected }))
  return locations.map(location => ({
    id: location.id,
    name: location.name,
    selected: location.selected,
    operating: operatingIds.has(location.id),
  }))
}

export type TelloyaReadyOffer = {
  availability: "ready"
  subscriptionId: string
  offerRef: string
  state: string
  version: number
  amendments: { id: string; status: string; version: number; text: string }[]
  planVersionId?: string
  amountMinor?: number
  tier?: string | null
  includedMinutes?: number | null
  managedBusinessNumberIncluded?: boolean
  managedBusinessNumberAmountMinor?: number
  managedRoutingMinutes?: number | null
  connectionMethod?: "managed_business_number" | "existing_number"
  guardQuantity?: number
  agreementVersionRef?: string | null
  enquiryRef?: string | null
  plans?: TelloyaOfferPlan[]
  locations?: TelloyaOfferLocation[]
  emailQueued?: boolean
  emailLifecycle?: string | null
  emailDeliveryStatus?: string | null
  emailRecipient?: string | null
  agreementAccepted?: boolean
  paymentStatus?: "none" | "verifying" | "paid"
  paymentEligible?: boolean
  provisionState?: string | null
}

export type TelloyaOfferPanel =
  | { availability: "closed" }
  | { availability: "unavailable" }
  | { availability: "no_offer" }
  | TelloyaReadyOffer

const MANAGED_AMOUNT_MINOR = telloyaDraftPricingFacts.managedBusinessNumberPence
const GUARD_UNIT_MINOR = telloyaDraftPricingFacts.guardUnitPence

function managedAddonMinor(offer: TelloyaReadyOffer): number {
  if (offer.managedBusinessNumberAmountMinor && offer.managedBusinessNumberAmountMinor > 0) {
    return offer.managedBusinessNumberAmountMinor
  }
  return MANAGED_AMOUNT_MINOR
}

export function telloyaOfferEmailDeliveryLabel(offer: TelloyaReadyOffer): string {
  const lifecycle = (offer.emailLifecycle ?? "").toUpperCase()
  const delivery = (offer.emailDeliveryStatus ?? "").toUpperCase()
  if (!offer.emailQueued && !lifecycle) {
    return offer.state === "DRAFT" ? "Draft" : "Awaiting approval"
  }
  if (delivery === "DELIVERED") return "Delivered"
  if (delivery === "FAILED" || lifecycle === "FAILED") return "Failed"
  if (delivery === "BLOCKED" || lifecycle === "BLOCKED") return "Blocked"
  if (delivery === "PROVIDER_ACCEPTED") return "Provider accepted"
  if (lifecycle === "QUEUED" && (delivery === "NONE" || delivery === "")) return "Queued"
  if (offer.emailQueued) return "Queued"
  return offer.state === "DRAFT" ? "Draft" : "Awaiting approval"
}

export function telloyaIssuedConnectionLabel(offer: TelloyaReadyOffer): string {
  if (offer.connectionMethod === "managed_business_number" || offer.managedBusinessNumberIncluded) {
    return "Telloya Managed Business Number"
  }
  return "Existing number with call forwarding"
}

export function telloyaRevisionPreviewMinor(
  planAmountMinor: number,
  guardCount: number,
  managed: boolean,
  pricing: { guardUnitMinor: number; managedAmountMinor: number } = {
    guardUnitMinor: GUARD_UNIT_MINOR,
    managedAmountMinor: MANAGED_AMOUNT_MINOR,
  },
): number {
  return planAmountMinor
    + pricing.guardUnitMinor * Math.max(0, guardCount)
    + (managed ? pricing.managedAmountMinor : 0)
}

export type TelloyaReplacementPlanResolution =
  | { status: "current"; plan: TelloyaOfferPlan }
  | { status: "equivalent"; plan: TelloyaOfferPlan }
  | { status: "required"; plan: null }

/**
 * Replacement offers bind to the current approved catalogue, not the issued
 * plan version. A retired Growth row maps to the unique live Growth equivalent.
 * There is no silent Basic fallback. Ambiguous or missing equivalents require
 * an explicit selection.
 */
export function resolveTelloyaReplacementPlan(
  issuedPlanVersionId: string | undefined,
  issuedTier: string | null | undefined,
  plans: TelloyaOfferPlan[],
): TelloyaReplacementPlanResolution {
  const current = issuedPlanVersionId
    ? plans.find(plan => plan.id === issuedPlanVersionId)
    : undefined
  if (current) return { status: "current", plan: current }
  const tier = (issuedTier ?? "").trim().toUpperCase()
  const equivalents = tier
    ? plans.filter(plan => plan.tier.trim().toUpperCase() === tier)
    : []
  if (equivalents.length === 1) return { status: "equivalent", plan: equivalents[0] }
  return { status: "required", plan: null }
}

function planLabel(tier: string | null | undefined): string {
  if (!tier) return "Not recorded"
  const normalised = tier.toUpperCase()
  if (normalised === "BASIC") return "Basic"
  if (normalised === "GROWTH") return "Growth"
  if (normalised === "PRO") return "Pro"
  if (normalised === "CUSTOM") return "Custom"
  return tier
}

function minutesLabel(minutes: number | null | undefined): string {
  if (minutes == null) return "Quoted with this version"
  return `${minutes.toLocaleString("en-GB")} AI receptionist minutes`
}

export function TelloyaIssuedOfferSummary({ offer }: { offer: TelloyaReadyOffer }) {
  const guards = (offer.locations ?? []).filter(location => location.selected)
  const guardCount = guards.length > 0 ? guards.length : Math.max(0, offer.guardQuantity ?? 0)
  const managed = offer.managedBusinessNumberIncluded === true
    || offer.connectionMethod === "managed_business_number"
  const deliveryLabel = telloyaOfferEmailDeliveryLabel(offer)
  return (
    <div className="telloya-issued-offer" role="region" aria-labelledby="telloya-issued-offer-title">
      <h3 id="telloya-issued-offer-title">Issued offer</h3>
      <p>
        Commercial offer {offer.offerRef} is {offer.state}. Record version {offer.version}.
        {offer.enquiryRef ? ` Enquiry ${offer.enquiryRef}.` : ""} This summary is the issued ProfileRelaunch subscription, not a draft estimate.
      </p>
      <dl>
        <dt>Plan</dt>
        <dd>{planLabel(offer.tier)}</dd>
        <dt>AI receptionist minutes</dt>
        <dd>{minutesLabel(offer.includedMinutes)}</dd>
        <dt>Telephone connection</dt>
        <dd>{telloyaIssuedConnectionLabel(offer)}</dd>
        <dt>Managed Business Number</dt>
        <dd>{managed
          ? `${formatGbpPence(offer.managedBusinessNumberAmountMinor ?? MANAGED_AMOUNT_MINOR)} per month · ${(offer.managedRoutingMinutes ?? 1000).toLocaleString("en-GB")} mobile routing minutes`
          : "Not included"}</dd>
        <dt>Relaunch Guard</dt>
        <dd>{guardCount > 0
          ? `${formatGbpPence(GUARD_UNIT_MINOR * guardCount)} for ${guardCount} location${guardCount === 1 ? "" : "s"}${guards.length > 0 ? `: ${guards.map(location => location.name || "Unnamed location").join(", ")}` : ""}`
          : "Not included"}</dd>
        <dt>Monthly total</dt>
        <dd>{offer.amountMinor === undefined ? "Not recorded" : formatGbpPence(offer.amountMinor)}</dd>
        <dt>Agreement version</dt>
        <dd>{offer.agreementVersionRef || "Not recorded"}</dd>
        <dt>Offer email delivery</dt>
        <dd>{deliveryLabel}.{offer.emailRecipient ? ` Recipient ${offer.emailRecipient}.` : ""} Queued is not delivered.</dd>
      </dl>
    </div>
  )
}

function RevisionForm({ offer, open }: { offer: TelloyaReadyOffer; open: { id: string; status: string; version: number; text: string } }) {
  const plans = offer.plans ?? []
  const locations = offer.locations ?? []
  const resolution = useMemo(
    () => resolveTelloyaReplacementPlan(offer.planVersionId, offer.tier, plans),
    [offer.planVersionId, offer.tier, offer.plans],
  )
  const [planVersionId, setPlanVersionId] = useState(resolution.plan?.id ?? "")
  const [guardIds, setGuardIds] = useState(() => new Set(locations.filter(location => location.selected).map(location => location.id)))
  const [managed, setManaged] = useState(offer.managedBusinessNumberIncluded === true)
  const selectedPlan = plans.find(plan => plan.id === planVersionId)
  const managedUnit = managedAddonMinor(offer)
  const previewMinor = useMemo(() => {
    if (!selectedPlan) return null
    return telloyaRevisionPreviewMinor(selectedPlan.amountMinor, guardIds.size, managed, {
      guardUnitMinor: GUARD_UNIT_MINOR,
      managedAmountMinor: managedUnit,
    })
  }, [selectedPlan, guardIds.size, managed, managedUnit])

  return (
    <CommandForm endpoint="offer" actionUrl="/api/enquiries/offer" submitLabel="Issue revised offer" payload={() => ({
      operation: "revision",
      amendmentId: open.id,
      expectedVersion: open.version,
      decision: "REVISED",
      planVersionId,
      guardLocationIds: [...guardIds],
      managedBusinessNumber: managed,
    })}>
      {resolution.status === "equivalent" && selectedPlan && <p className="notice" role="status">
        The issued {planLabel(offer.tier)} version is no longer in the current approved catalogue. This replacement defaults to the current approved {selectedPlan.label} version. A retired plan ID is not submitted.
      </p>}
      {resolution.status === "required" && !planVersionId && <p className="notice notice-warning" role="status">
        There is no unique current {planLabel(offer.tier)} version in the approved catalogue. Choose an approved plan before issuing a replacement. The form does not fall back to another tier.
      </p>}
      <label>Approved plan<select
        name="planVersionId"
        value={planVersionId}
        required
        onChange={event => setPlanVersionId(event.target.value)}
      >
        {resolution.status === "required" && <option value="">Choose an approved plan</option>}
        {plans.map(plan => <option key={plan.id} value={plan.id}>{plan.label} · {formatGbpPence(plan.amountMinor)}{plan.includedMinutes === null ? " · quoted minutes" : ` · ${plan.includedMinutes} minutes`}</option>)}
      </select></label>
      <div className="telloya-addon-card telloya-addon-card-connection">
        <fieldset>
          <legend>Telephone connection</legend>
          <p className="muted">Managed Business Number is a separate add-on from Relaunch Guard. Existing number remains included unless you choose the add-on.</p>
          <label className="checkbox">
            <input type="radio" name="managedBusinessNumberChoice" checked={!managed} onChange={() => setManaged(false)} />
            Existing number · Included · Customer-managed call forwarding
          </label>
          <label className="checkbox">
            <input type="radio" name="managedBusinessNumberChoice" checked={managed} onChange={() => setManaged(true)} />
            Managed Business Number · {formatGbpPence(managedUnit)}/month · {(offer.managedRoutingMinutes ?? telloyaDraftPricingFacts.managedBusinessNumberRoutingMinutes).toLocaleString("en-GB")} mobile routing minutes
          </label>
        </fieldset>
      </div>
      <div className="telloya-addon-card telloya-addon-card-guard">
        <p>Relaunch Guard is an optional add-on at {formatGbpPence(GUARD_UNIT_MINOR)} per location / month. It is not included unless you select Yes for a location. Changing the plan does not add or remove Guard.</p>
        {locations.length > 0 ? (
          <TelloyaGuardLocationPicker
            locations={telloyaGuardPickerLocations(locations)}
            selectedIds={[...guardIds]}
            onChange={ids => setGuardIds(new Set(ids))}
            guardUnitMinor={GUARD_UNIT_MINOR}
            planAmountMinor={selectedPlan?.amountMinor ?? null}
            managedAmountMinor={managed ? managedUnit : 0}
          />
        ) : null}
      </div>
      <div className="notice" role="status">
        <p><strong>Replacement preview</strong></p>
        <p>
          {selectedPlan
            ? `${selectedPlan.label} ${formatGbpPence(selectedPlan.amountMinor)}${guardIds.size > 0 ? ` plus Guard ${formatGbpPence(GUARD_UNIT_MINOR * guardIds.size)}` : ""}${managed ? ` plus Managed Business Number ${formatGbpPence(managedUnit)}` : ""}. Monthly total ${previewMinor == null ? "not recorded" : formatGbpPence(previewMinor)}.`
            : "Choose an approved plan to see the replacement total."}
        </p>
      </div>
      <p>
        The replacement defaults to the issued commercial selections. Changing the plan, Guard locations, or Managed Business Number issues a new offer bound to the current approved agreement.
        The original offer and its agreement stay in history until this replacement is successfully issued. An unchanged copy is not issued.
      </p>
    </CommandForm>
  )
}

export function TelloyaOfferActions({ offer }: { offer: TelloyaOfferPanel }) {
  if (offer.availability === "closed") return null
  if (offer.availability === "unavailable") return <p>This deployment does not have the commercial offer command. Nothing was saved.</p>
  if (offer.availability === "no_offer") return <p>No commercial offer is linked to this enquiry yet. Prepare it from the existing onboarding record.</p>
  const open = offer.amendments.find(item => item.status === "REQUESTED")
  const plans = offer.plans ?? []
  if (!open) return null
  return <>
    <p>Change request: {open.text}</p>
    {plans.length > 0 && <RevisionForm offer={offer} open={open} />}
    <CommandForm endpoint="offer" actionUrl="/api/enquiries/offer" submitLabel="Record configuration request" payload={() => ({ operation: "revision", amendmentId: open.id, expectedVersion: open.version, decision: "NOTED" })}>
      <p>Use this for a greeting or receptionist request that does not change the plan, Guard locations, Managed Business Number, or price. The open offer stays as it is.</p>
    </CommandForm>
    <CommandForm endpoint="offer" actionUrl="/api/enquiries/offer" submitLabel="Decline request" payload={() => ({ operation: "revision", amendmentId: open.id, expectedVersion: open.version, decision: "DECLINED" })}>
      <p>Declining leaves the current offer unchanged.</p>
    </CommandForm>
  </>
}

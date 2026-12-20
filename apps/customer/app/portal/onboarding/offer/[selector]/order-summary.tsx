import { overageRateLabel } from "@/lib/portal/onboarding/offer-consent-consolidation"
import type { AcceptedOffer, PricedOffer, ReadyOffer } from "@/lib/portal/onboarding/offer-types"

type ShownOffer = ReadyOffer | AcceptedOffer

function pounds(minor: number) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(minor / 100)
}

function cadenceLabel(cadence: PricedOffer["cadence"]) {
  if (cadence === "MONTH") return "Monthly"
  if (cadence === "YEAR") return "Yearly"
  return "One-time"
}

function taxLine(offer: ShownOffer) {
  if (offer.taxBehaviour === "NOT_APPLICABLE") return "Applicable tax is not charged on this offer."
  if (offer.taxBehaviour === "INCLUSIVE") {
    return offer.taxMinor == null
      ? "The price includes applicable tax."
      : `The price includes applicable tax of ${pounds(offer.taxMinor)}.`
  }
  return `Applicable tax of ${pounds(offer.taxMinor ?? 0)} is added to the price.`
}

function minutesLine(offer: ShownOffer) {
  if (offer.conditions.includedMinutes == null) return "AI receptionist minutes are quoted individually for this offer."
  const rollover = offer.conditions.minutesRollover
    ? "Unused AI receptionist minutes roll over."
    : "Unused AI receptionist minutes do not roll over."
  return `${offer.conditions.includedMinutes} AI receptionist minutes each month. ${rollover}`
}

function totalWithCadence(offer: ShownOffer) {
  const amount = pounds(offer.totalMinor)
  if (offer.cadence === "MONTH") return `${amount} per month`
  if (offer.cadence === "YEAR") return `${amount} per year`
  return amount
}

function overageSummaryLine(
  offer: ShownOffer,
  draft?: { optedIn: boolean; capMinor: number | null } | null,
) {
  const { conditions } = offer
  if ("overageOptIn" in conditions) {
    if (conditions.overageOptIn && conditions.overageCapMinor != null && conditions.overageRateMinor != null) {
      return `Extra minutes authorised at ${overageRateLabel(conditions.overageRateMinor)}/min · cap ${pounds(conditions.overageCapMinor)}`
    }
    return "Additional usage not authorised"
  }
  if (!conditions.overagePermitted || conditions.overageRateMinor == null) {
    return "Additional usage not authorised"
  }
  if (draft?.optedIn) {
    if (draft.capMinor != null) {
      return `Extra minutes at ${overageRateLabel(conditions.overageRateMinor)}/min · cap ${pounds(draft.capMinor)}`
    }
    return `Extra minutes at ${overageRateLabel(conditions.overageRateMinor)}/min · enter a spending cap`
  }
  return "Additional usage not authorised"
}

export function OrderSummary({
  offer,
  headingId,
  overageDraft = null,
}: {
  offer: ShownOffer
  headingId: string
  overageDraft?: { optedIn: boolean; capMinor: number | null } | null
}) {
  const guardCharge = offer.conditions.guardIncluded && offer.conditions.guardUnitMinor != null
    ? offer.conditions.guardUnitMinor * offer.conditions.guardQuantity
    : null
  return (
    <aside className="offer-summary" aria-labelledby={headingId}>
      <h2 id={headingId}>Order summary</h2>
      <dl className="offer-summary-facts">
        <div>
          <dt>Product</dt>
          <dd>{offer.product}</dd>
        </div>
        <div>
          <dt>Offer</dt>
          <dd>{offer.offerRef}</dd>
        </div>
        <div>
          <dt>Plan</dt>
          <dd>{offer.conditions.tier}</dd>
        </div>
        <div>
          <dt>Billing</dt>
          <dd>{cadenceLabel(offer.cadence)} · {offer.recurring ? "Recurring" : "One-time"}</dd>
        </div>
        <div>
          <dt>AI receptionist minutes</dt>
          <dd>{minutesLine(offer)}</dd>
        </div>
        <div>
          <dt>Base charge</dt>
          <dd>{pounds(offer.conditions.baseAmountMinor)}</dd>
        </div>
        {guardCharge != null ? (
          <div>
            <dt>Relaunch Guard ({offer.conditions.guardQuantity === 1 ? "1 location" : `${offer.conditions.guardQuantity} locations`})</dt>
            <dd>{pounds(guardCharge)}</dd>
          </div>
        ) : (
          <div>
            <dt>Relaunch Guard</dt>
            <dd>{offer.conditions.guardUnitMinor != null ? "Not included" : "Not part of this offer"}</dd>
          </div>
        )}
        {offer.conditions.managedBusinessNumberIncluded && offer.conditions.managedBusinessNumberMinor != null ? (
          <div>
            <dt>Managed Business Number</dt>
            <dd>
              {pounds(offer.conditions.managedBusinessNumberMinor)}
              {offer.conditions.managedRoutingMinutes
                ? ` · ${offer.conditions.managedRoutingMinutes.toLocaleString("en-GB")} mobile routing minutes`
                : ""}
            </dd>
          </div>
        ) : null}
        {offer.taxBehaviour === "EXCLUSIVE" && offer.taxMinor != null ? (
          <div>
            <dt>Applicable tax</dt>
            <dd>{pounds(offer.taxMinor)}</dd>
          </div>
        ) : null}
        <div className="offer-summary-total">
          <dt>Total payable</dt>
          <dd>{totalWithCadence(offer)}</dd>
        </div>
        <div>
          <dt>Additional usage</dt>
          <dd>{overageSummaryLine(offer, overageDraft)}</dd>
        </div>
      </dl>
      <p className="offer-summary-note">{taxLine(offer)}</p>
      {offer.conditions.managedBusinessNumberIncluded ? (
        <p className="offer-summary-note">
          Optional extra AI receptionist minutes do not purchase additional mobile routing minutes.
          Once the mobile routing allowance is exhausted, calls route directly to the AI receptionist.
        </p>
      ) : null}
      {offer.conditions.guardIncluded || offer.conditions.guardUnitMinor != null ? (
        <p className="offer-summary-note">Relaunch Guard is not active.</p>
      ) : null}
      <p className="offer-summary-note">
        Cancellation terms are in the agreement.{" "}
        <a href="#offer-agreement-cancellation">Open cancellation terms</a>
      </p>
    </aside>
  )
}

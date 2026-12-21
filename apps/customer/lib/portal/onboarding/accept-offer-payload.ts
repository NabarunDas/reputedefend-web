import type { ReadyOffer } from "./offer-types"

export type AcceptOfferConsent = {
  agreementAccepted: boolean
  recurringConsent: boolean
  confirmations: Record<string, boolean>
  overageOptIn: boolean
  overageCapMinor: number | null
}

/**
 * The JSON body the proposal form posts. Managed Business Number fields are
 * included only when the parsed offer carries them, matching the classified
 * conditions the database compares on accept.
 */
export function acceptOfferCommandBody(offer: ReadyOffer, consent: AcceptOfferConsent) {
  const managed = offer.conditions.managedBusinessNumberIncluded === true
  return {
    selector: offer.offerRef,
    offerVersion: offer.offerVersion,
    priceMinor: offer.priceMinor,
    taxBehaviour: offer.taxBehaviour,
    taxMinor: offer.taxMinor,
    cadence: offer.cadence,
    agreementRef: offer.agreement.versionRef,
    agreementAccepted: consent.agreementAccepted,
    recurringConsent: consent.recurringConsent,
    confirmations: consent.confirmations,
    conditions: {
      tier: offer.conditions.tier,
      includedMinutes: offer.conditions.includedMinutes,
      minutesRollover: offer.conditions.minutesRollover,
      baseAmountMinor: offer.conditions.baseAmountMinor,
      guardIncluded: offer.conditions.guardIncluded,
      guardUnitMinor: offer.conditions.guardUnitMinor,
      guardQuantity: offer.conditions.guardQuantity,
      overagePermitted: offer.conditions.overagePermitted,
      overageRateMinor: offer.conditions.overageRateMinor,
      overageOptIn: offer.conditions.overagePermitted ? consent.overageOptIn : false,
      overageCapMinor: consent.overageCapMinor,
      ...(managed
        ? {
            managedBusinessNumberIncluded: true,
            managedBusinessNumberMinor: offer.conditions.managedBusinessNumberMinor,
            managedRoutingMinutes: offer.conditions.managedRoutingMinutes,
          }
        : {}),
    },
  }
}

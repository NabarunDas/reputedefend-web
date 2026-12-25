import "server-only"
import { cache } from "react"
import { loadSetupHandover } from "@/lib/portal/onboarding/handover"
import { OFFER_REF } from "@/lib/portal/onboarding/offer-types"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { loadCommercialProducts } from "@/lib/portal/products/queries"
import { dashboardPreviewFor } from "@/lib/portal/telloya/dev-review"
import {
  preferTelloyaNavPhase,
  telloyaNavEntitlementKnown,
  telloyaNavPhaseFromCommercial,
  telloyaNavPhaseFromHandover,
  type TelloyaNavPhase,
} from "@/lib/portal/telloya/nav-phase"

export type TelloyaNavState = {
  phase: TelloyaNavPhase
  setupReferences: string[]
  /** Server-derived. True only for the named paid DEV review subscription in setup. */
  dashboardPreview: boolean
  /**
   * False when neither the commercial projection nor the setup handover answered.
   * A failed read is not a confirmed lack of Telloya, so chrome must not fall
   * back to the generic Customer Portal shell.
   */
  entitlementKnown?: boolean
}

const CLOSED_NAV: TelloyaNavState = {
  phase: "unknown",
  setupReferences: [],
  dashboardPreview: false,
  entitlementKnown: false,
}

/**
 * One commercial read per request. React cache() is request-scoped, so two
 * layouts in the same render share it and nothing is reused across customers.
 * Handover operational evidence overlays a missing or still-setup commercial
 * projection so activation and suspension keep Telloya navigation.
 */
export const loadTelloyaNavState = cache(async (): Promise<TelloyaNavState> => {
  if (!productsHubEnabled()) return CLOSED_NAV
  try {
    const commercial = await loadCommercialProducts()
    let phase = telloyaNavPhaseFromCommercial(commercial)
    let entitlementKnown = telloyaNavEntitlementKnown(commercial)
    let setupReferences: string[] = []
    let dashboardPreview = false
    try {
      const handover = await loadSetupHandover()
      if (handover.status === "ready") {
        setupReferences = handover.subscriptions
          .map(subscription => subscription.reference)
          .filter(reference => OFFER_REF.test(reference))
        phase = preferTelloyaNavPhase(phase, telloyaNavPhaseFromHandover(handover.subscriptions))
        dashboardPreview = dashboardPreviewFor(phase, handover.subscriptions)
        entitlementKnown = true
      }
    } catch {
      setupReferences = []
      dashboardPreview = false
    }
    return { phase, setupReferences, dashboardPreview, entitlementKnown }
  } catch {
    return CLOSED_NAV
  }
})

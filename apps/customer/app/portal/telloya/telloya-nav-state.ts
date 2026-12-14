import "server-only"
import { cache } from "react"
import { loadSetupHandover } from "@/lib/portal/onboarding/handover"
import { OFFER_REF } from "@/lib/portal/onboarding/offer-types"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { loadCommercialProducts } from "@/lib/portal/products/queries"
import { dashboardPreviewFor } from "@/lib/portal/telloya/dev-review"
import { telloyaNavPhaseFromCommercial, type TelloyaNavPhase } from "@/lib/portal/telloya/nav-phase"

export type TelloyaNavState = {
  phase: TelloyaNavPhase
  setupReferences: string[]
  /** Server-derived. True only for the named paid DEV review subscription in setup. */
  dashboardPreview: boolean
}

const CLOSED_NAV: TelloyaNavState = { phase: "unknown", setupReferences: [], dashboardPreview: false }

/**
 * One commercial read per request. React cache() is request-scoped, so two
 * layouts in the same render share it and nothing is reused across customers.
 */
export const loadTelloyaNavState = cache(async (): Promise<TelloyaNavState> => {
  if (!productsHubEnabled()) return CLOSED_NAV
  try {
    const phase = telloyaNavPhaseFromCommercial(await loadCommercialProducts())
    let setupReferences: string[] = []
    let dashboardPreview = false
    try {
      const handover = await loadSetupHandover()
      if (handover.status === "ready") {
        setupReferences = handover.subscriptions
          .map(subscription => subscription.reference)
          .filter(reference => OFFER_REF.test(reference))
        dashboardPreview = dashboardPreviewFor(phase, handover.subscriptions)
      }
    } catch {
      setupReferences = []
      dashboardPreview = false
    }
    return { phase, setupReferences, dashboardPreview }
  } catch {
    return CLOSED_NAV
  }
})

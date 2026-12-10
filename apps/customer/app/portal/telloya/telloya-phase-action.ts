"use server"

import { loadSetupHandover } from "@/lib/portal/onboarding/handover"
import { OFFER_REF } from "@/lib/portal/onboarding/offer-types"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { loadCommercialProducts } from "@/lib/portal/products/queries"
import { telloyaNavPhaseFromCommercial, type TelloyaNavPhase } from "@/lib/portal/telloya/nav-phase"

export type TelloyaNavState = {
  phase: TelloyaNavPhase
  setupReferences: string[]
}

/** Read-only. The navigation uses this entitlement and does not grant a workspace. */
export async function loadTelloyaNavPhaseAction(): Promise<TelloyaNavState> {
  if (!productsHubEnabled()) return { phase: "unknown", setupReferences: [] }
  try {
    const phase = telloyaNavPhaseFromCommercial(await loadCommercialProducts())
    let setupReferences: string[] = []
    try {
      const handover = await loadSetupHandover()
      if (handover.status === "ready") {
        setupReferences = handover.subscriptions
          .map(subscription => subscription.reference)
          .filter(reference => OFFER_REF.test(reference))
      }
    } catch {
      setupReferences = []
    }
    return { phase, setupReferences }
  } catch {
    return { phase: "unknown", setupReferences: [] }
  }
}

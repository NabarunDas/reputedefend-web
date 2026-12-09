"use server"

import { productsHubEnabled } from "@/lib/portal/products-hub"
import { loadCommercialProducts } from "@/lib/portal/products/queries"
import { telloyaNavPhaseFromCommercial, type TelloyaNavPhase } from "@/lib/portal/telloya/nav-phase"

/** Read-only. The navigation uses this entitlement and does not grant a workspace. */
export async function loadTelloyaNavPhaseAction(): Promise<TelloyaNavPhase> {
  if (!productsHubEnabled()) return "unknown"
  try {
    return telloyaNavPhaseFromCommercial(await loadCommercialProducts())
  } catch {
    return "unknown"
  }
}

import "server-only"
import { loadPortalHeaderName } from "@/lib/portal/account/header"
import { loadCustomerDashboard } from "@/lib/portal/cases/queries"
import { loadCustomerGuard } from "@/lib/portal/guard/queries"
import { commercialSetupHandoverReadEnabled, onboardingStatusReadEnabled } from "@/lib/portal/onboarding/flag"
import { loadSetupHandover } from "@/lib/portal/onboarding/handover"
import { loadOnboardingStatus } from "@/lib/portal/onboarding/load"
import { productsReadEnabled } from "@/lib/portal/products-read"
import { loadCommercialProducts } from "./queries"
import type { HandoverSubscription } from "@/lib/portal/onboarding/handover"
import { presentProducts, type ProductCard, type TelloyaServiceRecord } from "./present"

function setupOwner(subscription: HandoverSubscription): "customer" | "telloya" {
  const locations = subscription.serviceForwarding?.locations ?? []
  const evidence = locations.map(location => location.connectionEvidence).filter(value => value !== undefined)
  if (evidence.length === 0) return "customer"
  if (evidence.some(value => value === "guide" || value === "released" || value === "none")) return "customer"
  return "telloya"
}

export type ProductHubLoad =
  | { status: "ready"; accountName: string | null; products: ProductCard[] }
  | { status: "unauthenticated" }

/**
 * Session-scoped product summaries. The customer id is not accepted from the
 * browser and is not sent to the dashboard or Guard reads.
 */
export async function loadProductHub(): Promise<ProductHubLoad> {
  const [dashboard, guard, accountName] = await Promise.all([
    loadCustomerDashboard(),
    loadCustomerGuard(),
    loadPortalHeaderName(),
  ])
  if (dashboard.status === "unauthenticated" || guard.status === "unauthenticated") {
    return { status: "unauthenticated" }
  }
  const [commercial, onboarding, handover] = await Promise.all([
    productsReadEnabled() ? loadCommercialProducts() : Promise.resolve(undefined),
    onboardingStatusReadEnabled() ? loadOnboardingStatus() : Promise.resolve(undefined),
    commercialSetupHandoverReadEnabled() ? loadSetupHandover() : Promise.resolve(undefined),
  ])
  if (commercial === "unauthenticated" || onboarding?.status === "unauthenticated" || handover?.status === "unauthenticated") {
    return { status: "unauthenticated" }
  }
  const telloyaServices = handover?.status === "ready"
    ? {
      status: "ready" as const,
      services: handover.subscriptions.map((subscription): TelloyaServiceRecord => ({
        reference: subscription.reference,
        businessName: subscription.businessName,
        plan: subscription.plan,
        financialStatus: subscription.financialStatus,
        operationalStatus: subscription.operationalStatus,
        setupOwner: setupOwner(subscription),
      })),
    }
    : handover?.status === "unavailable"
      ? { status: "unavailable" as const }
      : undefined
  return {
    status: "ready",
    accountName,
    products: presentProducts({
      recovery: dashboard.status === "ready"
        ? { status: "ready", dashboard: dashboard.dashboard }
        : { status: "unavailable" },
      guard: guard.status === "ready"
        ? {
          status: "ready",
          locations: guard.guard.locations.map(location => ({
            businessName: location.businessName,
            monitoringActive: location.monitoringActive,
          })),
        }
        : { status: "unavailable" },
      commercial,
      onboarding,
      telloyaServices,
    }),
  }
}

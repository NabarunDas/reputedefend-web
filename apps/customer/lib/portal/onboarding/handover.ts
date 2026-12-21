import "server-only"
import { cookies } from "next/headers"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { customerBackendConfig } from "@/lib/config"
import { portalSessionCookieName } from "../config"
import { commercialSetupHandoverReadEnabled } from "./flag"
import { parseSetupHandover, type HandoverSubscription } from "./handover-parse"

export type {
  ConnectionEvidence,
  HandoverChecklistStep,
  HandoverLocation,
  HandoverPlanTier,
  HandoverSubscription,
  ManagedNumberState,
  ServiceConfiguration,
  ServiceConfigurationLocation,
  ServiceForwarding,
  ServiceForwardingLocation,
  ServicePreferenceLocation,
  ServicePreferences,
  ServiceTest,
  ServiceTestLocation,
} from "./handover-parse"
export { parseSetupHandover } from "./handover-parse"

export type HandoverRead =
  | { status: "unauthenticated" }
  | { status: "unavailable" }
  | { status: "ready"; subscriptions: HandoverSubscription[] }

export async function loadSetupHandover(): Promise<HandoverRead> {
  if (!commercialSetupHandoverReadEnabled()) return { status: "unavailable" }
  const token = (await cookies()).get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return { status: "unauthenticated" }
  try {
    const row = await backend().rpc<unknown>("customer_portal_setup_handover_v1", { p_token_hash: tokenHash(token) })
    if (row == null) return { status: "unauthenticated" }
    const parsed = parseSetupHandover(row)
    if (!parsed) return { status: "unavailable" }
    const origin = customerBackendConfig()?.origin
    if (origin && parsed.some(subscription => subscription.financialStatus === "verified")) {
      try {
        await backend().rpc("customer_portal_ensure_telloya_payment_confirmation_v1", {
          p_token_hash: tokenHash(token),
          p_origin: origin,
        })
      } catch {
        // Queueing is best-effort. Setup Centre still loads from the verified handover.
      }
    }
    return { status: "ready", subscriptions: parsed }
  } catch {
    return { status: "unavailable" }
  }
}

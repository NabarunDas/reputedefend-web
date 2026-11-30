import "server-only"
import { backend, tokenHash } from "../auth/backend"
import { ADMIN_RECENT_SIGN_IN_MESSAGE } from "../admin/reauth-copy"
import { telloyaSalesBootstrapAllowed } from "./telloya-sales-context"

export type TelloyaSalesContextOperation = "bootstrap" | "confirm_business" | "confirm_location" | "create_location"

const UNAVAILABLE =
  "Telloya sales-context is unavailable on this deployment until the source-only composite is applied. The offer workspace stays read-only."

type CommandResult = {
  status: string
  reason?: string
  exception?: string
  message?: string
  version?: number
}

function mapResult(result: CommandResult): { ok: boolean; status: number; message: string; exception?: string } {
  if (result.status === "reauth_required") return { ok: false, status: 403, message: ADMIN_RECENT_SIGN_IN_MESSAGE }
  if (result.status === "unauthorized") return { ok: false, status: 401, message: "Your session has ended. Please sign in again." }
  if (result.status === "success") {
    return {
      ok: true,
      status: 200,
      message: result.message || "Telloya offer workspace is ready for review. No offer email was sent.",
      exception: result.exception,
    }
  }
  if (result.status === "denied" && result.reason === "demonstration_not_completed") {
    return { ok: false, status: 409, message: "Complete the offline demonstration before preparing the offer workspace." }
  }
  if (result.status === "denied" && result.reason === "not_telloya") {
    return { ok: false, status: 403, message: "A Telloya sales context can be prepared only for a Telloya enquiry." }
  }
  if (result.exception === "revoked_membership" || result.reason === "revoked") {
    return { ok: false, status: 409, message: "Business authority has been withdrawn. Matching does not restore it.", exception: "revoked_membership" }
  }
  if (result.exception) {
    return {
      ok: false,
      status: 409,
      message: result.message || "Resolve the highlighted exception before continuing.",
      exception: result.exception,
    }
  }
  if (result.status === "invalid") return { ok: false, status: 400, message: "Check the enquiry before preparing the offer workspace." }
  if (result.status === "conflict") {
    return {
      ok: false,
      status: 409,
      message: result.message || "Telloya sales context could not be prepared safely. Reload the enquiry before trying again.",
      exception: result.exception,
    }
  }
  return { ok: false, status: 503, message: "We couldn’t prepare the offer workspace. Reload the enquiry before trying again." }
}

export async function reconcileTelloyaSalesContext(input: {
  token: string
  enquiryId: string
  operation?: TelloyaSalesContextOperation
  businessId?: string
  locationId?: string
  locationName?: string
  country?: string
  idempotencyKey: string
}): Promise<{ ok: boolean; status: number; message: string; exception?: string }> {
  if (!telloyaSalesBootstrapAllowed()) {
    return { ok: false, status: 403, message: "Telloya sales-context bootstrap stays closed outside Preview with the journey flag enabled." }
  }
  const operation = input.operation ?? "bootstrap"
  try {
    const result = await backend().rpc<CommandResult>("telloya_sales_context_command_v1", {
      p_token: tokenHash(input.token),
      p_request: input.idempotencyKey,
      p_operation: operation,
      p_payload: {
        enquiryId: input.enquiryId,
        ...(input.businessId ? { businessId: input.businessId } : {}),
        ...(input.locationId ? { locationId: input.locationId } : {}),
        ...(input.locationName ? { locationName: input.locationName } : {}),
        ...(input.country ? { country: input.country } : {}),
      },
    })
    return mapResult(result)
  } catch {
    // Fail closed. Never fall back to multi-step commercial writes: network,
    // auth, SQL and unknown commit outcomes all look like the same storage error.
    return { ok: false, status: 503, message: UNAVAILABLE }
  }
}

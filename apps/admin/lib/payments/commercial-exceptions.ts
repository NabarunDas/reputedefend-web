import "server-only"
import { cookies } from "next/headers"
import { backend, tokenHash } from "../auth/backend"
import { sessionCookie } from "../auth/config"
import { requireStaff } from "../require-staff"
import { parseCommercialBillingExceptions, type CommercialBillingException } from "./commercial-exceptions-parse"

export type { CommercialBillingException, CommercialExceptionKind } from "./commercial-exceptions-parse"

/**
 * Null when the read is unavailable, including before the lifecycle migration
 * is applied. An empty list means the staff session loaded and found none.
 */
export async function loadCommercialBillingExceptions(): Promise<CommercialBillingException[] | null> {
  try {
    await requireStaff()
    const token = (await cookies()).get(sessionCookie)?.value
    if (!token) return null
    const result = await backend().rpc<unknown>("admin_commercial_billing_exceptions_v1", {
      p_token: tokenHash(token),
    })
    if (result == null) return null
    return parseCommercialBillingExceptions(result)
  } catch {
    return null
  }
}

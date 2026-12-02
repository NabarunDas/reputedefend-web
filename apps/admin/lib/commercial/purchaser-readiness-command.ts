import "server-only"
import { cookies } from "next/headers"
import { backend, tokenHash, validToken } from "../auth/backend"
import { sessionCookie } from "../auth/config"
import {
  parseQuoteReadiness,
  unavailableQuoteReadiness,
  type QuoteReadiness,
} from "../case-journey/quote-readiness"
import { isUuid } from "../records/model"
import { requireStaff } from "../require-staff"

/** Read purchasing-establishment readiness for a business. Fail closed. */
export async function loadBusinessPurchaserReadiness(businessId: string | null | undefined): Promise<QuoteReadiness> {
  if (!businessId || !isUuid(businessId)) return unavailableQuoteReadiness
  try {
    await requireStaff()
    const token = (await cookies()).get(sessionCookie)?.value
    if (!validToken(token)) return unavailableQuoteReadiness
    const result = await backend().rpc<unknown>("admin_business_purchaser_readiness_v1", {
      p_token: tokenHash(token),
      p_business: businessId,
    })
    if (result == null) return unavailableQuoteReadiness
    return parseQuoteReadiness(result)
  } catch {
    return unavailableQuoteReadiness
  }
}

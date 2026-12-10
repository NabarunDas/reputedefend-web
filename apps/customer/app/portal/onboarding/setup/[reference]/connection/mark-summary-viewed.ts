"use server"

import { cookies } from "next/headers"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { portalSessionCookieName } from "@/lib/portal/config"
import { OFFER_REF } from "@/lib/portal/onboarding/offer-types"
import { isUuid } from "@/lib/uuid"

/** Records that this connection page loaded one summary. It does not approve the test. */
export async function markTestSummaryViewed(reference: string, locationId: string, summaryId: string): Promise<void> {
  if (!OFFER_REF.test(reference) || !isUuid(locationId) || !isUuid(summaryId)) return
  const token = (await cookies()).get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return
  try {
    await backend().rpc("customer_portal_telloya_test_summary_v1", {
      p_token_hash: tokenHash(token),
      p_reference: reference,
      p_location: locationId,
      p_record: true,
      p_summary: summaryId,
    })
  } catch {
    // The summary remains visible. A missed view is not a live-service change.
  }
}

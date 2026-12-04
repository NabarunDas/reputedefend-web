import { cookies } from "next/headers"
import { backend, tokenHash, validToken } from "@/lib/backend"
import { portalSessionCookieName } from "@/lib/portal/config"
import { commercialSetupHandoverReadEnabled } from "./flag"
import { OFFER_REF } from "./offer-types"
import {
  parsePreferenceReviewRead,
  type PreferenceReviewRead,
  type SetupPreferenceReviewInput,
} from "./preference-review-types"

export async function loadPreferenceReview(reference: string): Promise<PreferenceReviewRead> {
  if (!commercialSetupHandoverReadEnabled()) return { status: "unavailable" }
  if (!OFFER_REF.test(reference)) return { status: "unavailable" }
  const token = (await cookies()).get(portalSessionCookieName())?.value
  if (!token || !validToken(token)) return { status: "unauthenticated" }
  try {
    const row = await backend().rpc<unknown>("customer_portal_setup_preference_review_v1", {
      p_token_hash: tokenHash(token),
      p_selector: reference,
    })
    const parsed = parsePreferenceReviewRead(row, reference)
    if (!parsed) return { status: "unavailable" }
    return parsed
  } catch {
    return { status: "unavailable" }
  }
}

export async function loadPreferenceReviewSummaries(
  references: readonly string[],
): Promise<Readonly<Record<string, SetupPreferenceReviewInput>>> {
  const out: Record<string, SetupPreferenceReviewInput> = {}
  await Promise.all(references.map(async reference => {
    const loaded = await loadPreferenceReview(reference)
    if (loaded.status !== "ready") {
      out[reference] = { customerState: "none", reviewVersion: null }
      return
    }
    out[reference] = {
      customerState: loaded.customerState,
      reviewVersion: loaded.review?.reviewVersion ?? null,
    }
  }))
  return out
}

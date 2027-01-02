import "server-only"
import { createHmac, timingSafeEqual } from "node:crypto"
import { customerBackendConfig } from "@/lib/config"
import { OFFER_REF } from "./offer-types"

export const QUESTIONNAIRE_IDENTITY_BINDING = /^[a-f0-9]{64}$/

/**
 * Opaque binding of the authorised portal customer/auth identity to one
 * questionnaire reference. It is not a session token and does not include
 * draft answers. Derived with the existing backend secret — no new config.
 */
export function questionnaireIdentityBinding(input: {
  customerId: string
  authUserId: string
  reference: string
}): string | null {
  const secret = customerBackendConfig()?.secret
  if (!secret) return null
  if (!input.customerId.trim() || !input.authUserId.trim() || !OFFER_REF.test(input.reference)) return null
  return createHmac("sha256", secret)
    .update(`telloya-questionnaire-identity-v1\0${input.customerId}\0${input.authUserId}\0${input.reference}`)
    .digest("hex")
}

export function sameQuestionnaireIdentityBinding(left: string, right: string) {
  if (!QUESTIONNAIRE_IDENTITY_BINDING.test(left) || !QUESTIONNAIRE_IDENTITY_BINDING.test(right)) return false
  const a = Buffer.from(left, "hex")
  const b = Buffer.from(right, "hex")
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

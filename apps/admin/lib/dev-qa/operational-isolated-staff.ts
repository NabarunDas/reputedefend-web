import "server-only"
import { cookies } from "next/headers"
import { backend, tokenHash } from "../auth/backend"
import { sessionCookie } from "../auth/config"
import type { CaseAuthorization } from "../authorization/model"
import { loadOperationalIsolatedDecision } from "./operational-isolated"

/** Server pages pass a boolean to the Admin UI. The unmasked recipient stays here. */
export async function staffOperationalIsolatedAllowed(
  authorization: Pick<CaseAuthorization, "caseId" | "reference" | "membershipStatus" | "customerId" | "businessId" | "locationId" | "track">,
  extras?: {
    businessName?: string | null
    locationName?: string | null
    recipientEmail?: string | null
    recipientSuppressed?: boolean
  },
): Promise<boolean> {
  const token = (await cookies()).get(sessionCookie)?.value
  if (!token) return false
  const gate = await loadOperationalIsolatedDecision({
    rpc: backend(),
    tokenHash: tokenHash(token),
    caseId: authorization.caseId,
    authorization,
    businessName: extras?.businessName,
    locationName: extras?.locationName,
    recipientEmail: extras?.recipientEmail,
    recipientSuppressed: extras?.recipientSuppressed,
  })
  return gate.allowed
}

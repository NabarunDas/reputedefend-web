/**
 * Server-only eligibility for labelled DEV isolated operational templates.
 *
 * The approved recipient and fixture identity stay off the browser bundle.
 * Admin UI receives a boolean only. Masked-email heuristics are not authority.
 */
import "server-only"
import { isUuid } from "../records/model"
import type { CaseAuthorization } from "../authorization/model"
import {
  currentManagedJourneyEnvironment,
  DEV_QA_OPERATIONAL_FIXTURES,
  isDesignatedOperationalQaFixture,
  isPreservedMeadowCase,
  operationalDevIsolatedGate,
  type ManagedJourneyGate,
} from "./managed-journey"

/** Exact approved controlled QA recipient for isolated operational notices. */
export const DEV_QA_CONTROLLED_RECIPIENT_EMAIL = "harbour@example.com"

export type OperationalFixtureIdentity = {
  reference: (typeof DEV_QA_OPERATIONAL_FIXTURES)[number]
  businessName: string
  locationName: string
  track: "MANAGED"
  recipientEmail: typeof DEV_QA_CONTROLLED_RECIPIENT_EMAIL
}

export const DEV_QA_OPERATIONAL_IDENTITIES: Record<
  (typeof DEV_QA_OPERATIONAL_FIXTURES)[number],
  OperationalFixtureIdentity
> = {
  "RV-26-QATEST": {
    reference: "RV-26-QATEST",
    businessName: "North Harbour Clinic",
    locationName: "High Street",
    track: "MANAGED",
    recipientEmail: DEV_QA_CONTROLLED_RECIPIENT_EMAIL,
  },
  "RV-26-ZEPMNB": {
    reference: "RV-26-ZEPMNB",
    businessName: "Harbour QA Two",
    locationName: "Harbour QA Two",
    track: "MANAGED",
    recipientEmail: DEV_QA_CONTROLLED_RECIPIENT_EMAIL,
  },
}

export type OperationalIsolatedIdentityInput = {
  caseRef: string
  membershipStatus: string
  recipientEmail: string | null | undefined
  recipientSuppressed?: boolean
  businessName: string | null | undefined
  locationName: string | null | undefined
  customerId: string | null | undefined
  businessId: string | null | undefined
  locationId: string | null | undefined
  track: string | null | undefined
}

type Rpc = { rpc<T>(name: string, args: Record<string, unknown>): Promise<T> }

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase()
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase()
}

export function designatedOperationalIdentity(caseRef: string): OperationalFixtureIdentity | null {
  const reference = caseRef.trim()
  if (reference === "RV-26-QATEST" || reference === "RV-26-ZEPMNB") {
    return DEV_QA_OPERATIONAL_IDENTITIES[reference]
  }
  return null
}

export function isApprovedControlledQaRecipient(email: string | null | undefined): boolean {
  if (!email) return false
  const normalized = normalizeEmail(email)
  if (!normalized || /meadow/i.test(normalized)) return false
  return normalized === normalizeEmail(DEV_QA_CONTROLLED_RECIPIENT_EMAIL)
}

function namesMatch(actual: string | null | undefined, expected: string): boolean {
  if (!actual) return false
  return normalizeName(actual) === normalizeName(expected)
}

/**
 * Authoritative identity + exact recipient check. Does not inspect masked
 * addresses. A verified non-Meadow mailbox is not enough.
 */
export function operationalIsolatedEligibility(input: OperationalIsolatedIdentityInput): ManagedJourneyGate {
  const caseRef = input.caseRef.trim()
  if (isPreservedMeadowCase(caseRef)) {
    return { allowed: false, reason: "The Meadow DEV case is preserved and cannot receive DEV isolated operational templates." }
  }
  const designated = designatedOperationalIdentity(caseRef)
  if (!designated || !isDesignatedOperationalQaFixture(caseRef)) {
    return { allowed: false, reason: "DEV isolated operational templates are limited to designated fictional QA fixtures." }
  }
  if (input.membershipStatus !== "verified") {
    return { allowed: false, reason: "DEV isolated operational templates can only be issued to a verified fixture customer." }
  }
  if (input.track !== designated.track) {
    return { allowed: false, reason: "DEV isolated operational templates require the designated Managed fixture track." }
  }
  if (!isUuid(input.customerId) || !isUuid(input.businessId) || !isUuid(input.locationId)) {
    return { allowed: false, reason: "The designated customer, business or location identity is missing." }
  }
  if (!namesMatch(input.businessName, designated.businessName)) {
    return { allowed: false, reason: "The loaded business is not the designated fictional QA identity." }
  }
  if (!namesMatch(input.locationName, designated.locationName)) {
    return { allowed: false, reason: "The loaded location is not the designated fictional QA identity." }
  }
  if (input.recipientSuppressed) {
    return { allowed: false, reason: "The verified fixture recipient is suppressed and cannot receive DEV isolated operational templates." }
  }
  if (!isApprovedControlledQaRecipient(input.recipientEmail)) {
    return { allowed: false, reason: "The loaded recipient is not the approved controlled QA mailbox." }
  }
  return {
    allowed: true,
    reason: "The loaded case, customer, business, location and approved controlled QA recipient are authorised for labelled DEV isolated wording.",
  }
}

export function operationalIsolatedAllowed(input: OperationalIsolatedIdentityInput): ManagedJourneyGate {
  const environment = operationalDevIsolatedGate(currentManagedJourneyEnvironment(input.caseRef))
  if (!environment.allowed) return environment
  return operationalIsolatedEligibility(input)
}

function earlyIdentityRefusal(authorization: OperationalIsolatedIdentityInput): ManagedJourneyGate | null {
  const environment = operationalDevIsolatedGate(currentManagedJourneyEnvironment(authorization.caseRef))
  if (!environment.allowed) return environment
  const designated = designatedOperationalIdentity(authorization.caseRef)
  if (!designated) return operationalIsolatedEligibility(authorization)
  if (authorization.membershipStatus !== "verified") return operationalIsolatedEligibility(authorization)
  if (authorization.track !== designated.track) return operationalIsolatedEligibility(authorization)
  if (!isUuid(authorization.customerId) || !isUuid(authorization.businessId) || !isUuid(authorization.locationId)) {
    return operationalIsolatedEligibility(authorization)
  }
  return null
}

/**
 * Server-side load of the unmasked verified recipient and location name.
 * Callers must not put the recipient on a browser payload.
 */
export async function loadOperationalIsolatedDecision(input: {
  rpc: Rpc
  tokenHash: string
  caseId: string
  authorization: Pick<CaseAuthorization, "reference" | "membershipStatus" | "customerId" | "businessId" | "locationId" | "track">
  businessName?: string | null
  locationName?: string | null
  recipientEmail?: string | null
  recipientSuppressed?: boolean
}): Promise<ManagedJourneyGate> {
  const early = earlyIdentityRefusal({
    caseRef: input.authorization.reference,
    membershipStatus: input.authorization.membershipStatus,
    recipientEmail: input.recipientEmail ?? null,
    recipientSuppressed: input.recipientSuppressed,
    businessName: input.businessName ?? null,
    locationName: input.locationName ?? null,
    customerId: input.authorization.customerId,
    businessId: input.authorization.businessId,
    locationId: input.authorization.locationId,
    track: input.authorization.track,
  })
  if (early && !early.allowed) return early

  let recipientEmail = input.recipientEmail ?? null
  let recipientSuppressed = input.recipientSuppressed ?? false
  let businessName = input.businessName ?? null
  let locationName = input.locationName ?? null

  const loads: Promise<void>[] = []
  if (recipientEmail == null) {
    loads.push((async () => {
      const communications = await input.rpc.rpc<{
        status?: string
        verifiedEmail?: string | null
        verifiedEmailSuppressed?: boolean
      } | null>("admin_case_communications_v1", {
        p_token: input.tokenHash,
        p_case: input.caseId,
      })
      if (communications?.status === "success") {
        recipientEmail = communications.verifiedEmail ?? null
        recipientSuppressed = communications.verifiedEmailSuppressed === true
      } else {
        recipientEmail = null
      }
    })())
  }
  if (businessName == null) {
    loads.push((async () => {
      const detail = await input.rpc.rpc<{ business?: string; missing?: true } | null>("admin_case_detail_v1", {
        p_token: input.tokenHash,
        p_id: input.caseId,
        p_before: null,
      })
      businessName = detail && !("missing" in detail) ? detail.business ?? null : null
    })())
  }
  if (locationName == null && isUuid(input.authorization.locationId)) {
    loads.push((async () => {
      const location = await input.rpc.rpc<{ record?: { name?: string | null }; missing?: true } | null>("admin_record_detail_v1", {
        p_token: input.tokenHash,
        p_entity: "location",
        p_id: input.authorization.locationId,
      })
      locationName = location && !("missing" in location) ? location.record?.name ?? null : null
    })())
  }
  if (loads.length > 0) await Promise.all(loads)

  return operationalIsolatedAllowed({
    caseRef: input.authorization.reference,
    membershipStatus: input.authorization.membershipStatus,
    recipientEmail,
    recipientSuppressed,
    businessName,
    locationName,
    customerId: input.authorization.customerId,
    businessId: input.authorization.businessId,
    locationId: input.authorization.locationId,
    track: input.authorization.track,
  })
}

/**
 * Server-only eligibility for labelled DEV isolated operational templates.
 *
 * The approved recipient is a DEV-only environment variable and must never
 * appear in the repository or the browser bundle. Admin UI receives a boolean
 * only. Exact hosted fixture IDs are the identity check; a syntactically valid
 * UUID is not enough. Masked-email heuristics are not authority.
 */
import "server-only"
import { isUuid } from "../records/model"
import type { CaseAuthorization } from "../authorization/model"
import { agreementUsesIsolatedOperationalWording } from "../authorization/operational-templates"
import {
  currentManagedJourneyEnvironment,
  DEV_QA_OPERATIONAL_FIXTURES,
  isDesignatedOperationalQaFixture,
  isPreservedMeadowCase,
  operationalDevIsolatedGate,
  type ManagedJourneyGate,
} from "./managed-journey"

export type OperationalFixtureIdentity = {
  reference: (typeof DEV_QA_OPERATIONAL_FIXTURES)[number]
  caseId: string
  customerId: string
  businessId: string
  locationId: string
  businessName: string
  locationName: string | null
  track: "MANAGED"
}

export const DEV_QA_OPERATIONAL_IDENTITIES: Record<
  (typeof DEV_QA_OPERATIONAL_FIXTURES)[number],
  OperationalFixtureIdentity
> = {
  "RV-26-QATEST": {
    reference: "RV-26-QATEST",
    caseId: "d2d6260d-b248-4052-9a86-1cd4265692b5",
    customerId: "a55c4d62-505d-4bdf-a8aa-97642f98741f",
    businessId: "f1e03d2f-6c04-42ef-9cc4-2f190350bd10",
    locationId: "86e8a387-ae46-4aee-b967-fe94248c5fda",
    businessName: "North Harbour Clinic",
    locationName: "High Street",
    track: "MANAGED",
  },
  "RV-26-ZEPMNB": {
    reference: "RV-26-ZEPMNB",
    caseId: "f00028ee-1c71-4075-9ac3-d2a30153a48b",
    customerId: "a55c4d62-505d-4bdf-a8aa-97642f98741f",
    businessId: "b5db9042-3cad-4ced-b64f-299d50477169",
    locationId: "c2bcee98-67b7-4f32-af44-e1e7bd1e0024",
    businessName: "Harbour QA Two — DEV Fictional",
    locationName: null,
    track: "MANAGED",
  },
}

export type OperationalIsolatedIdentityInput = {
  caseId: string | null | undefined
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

type ListedCommunication = {
  id?: string
  caseId?: string | null
  recipient?: string | null
}

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase()
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase()
}

function sameId(actual: string | null | undefined, expected: string): boolean {
  return typeof actual === "string" && actual.trim().toLowerCase() === expected.toLowerCase()
}

/** DEV-only mailbox. Fail closed when unset, empty, or Meadow. Never a committed address. */
export function configuredOperationalQaRecipient(): string | null {
  const value = process.env.DEV_QA_OPERATIONAL_RECIPIENT_EMAIL?.trim() ?? ""
  if (!value || !value.includes("@") || /meadow/i.test(value)) return null
  return normalizeEmail(value)
}

export function designatedOperationalIdentity(caseRef: string): OperationalFixtureIdentity | null {
  const reference = caseRef.trim()
  if (reference === "RV-26-QATEST" || reference === "RV-26-ZEPMNB") {
    return DEV_QA_OPERATIONAL_IDENTITIES[reference]
  }
  return null
}

export function isApprovedControlledQaRecipient(email: string | null | undefined): boolean {
  const configured = configuredOperationalQaRecipient()
  if (!configured || !email) return false
  const normalized = normalizeEmail(email)
  if (!normalized || /meadow/i.test(normalized)) return false
  return normalized === configured
}

function namesMatch(actual: string | null | undefined, expected: string | null): boolean {
  const normalizedActual = actual == null ? "" : normalizeName(actual)
  const normalizedExpected = expected == null ? "" : normalizeName(expected)
  return normalizedActual === normalizedExpected
}

/**
 * Authoritative hosted IDs + configured recipient. Does not inspect masked
 * addresses or browser-supplied email wording. A verified non-Meadow mailbox
 * is not enough, and a valid UUID that is not the designated ID is not enough.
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
  if (
    !sameId(input.caseId, designated.caseId)
    || !sameId(input.customerId, designated.customerId)
    || !sameId(input.businessId, designated.businessId)
    || !sameId(input.locationId, designated.locationId)
  ) {
    return { allowed: false, reason: "The loaded case, customer, business or location is not the designated fictional QA identity." }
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
  if (!configuredOperationalQaRecipient()) {
    return { allowed: false, reason: "DEV isolated operational templates are closed until DEV_QA_OPERATIONAL_RECIPIENT_EMAIL is configured." }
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

function identitySnapshot(input: {
  caseId: string
  authorization: Pick<CaseAuthorization, "caseId" | "reference" | "membershipStatus" | "customerId" | "businessId" | "locationId" | "track">
  recipientEmail?: string | null
  recipientSuppressed?: boolean
  businessName?: string | null
  locationName?: string | null
}): OperationalIsolatedIdentityInput {
  return {
    caseId: input.authorization.caseId || input.caseId,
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
  }
}

function earlyIdentityRefusal(authorization: OperationalIsolatedIdentityInput): ManagedJourneyGate | null {
  const environment = operationalDevIsolatedGate(currentManagedJourneyEnvironment(authorization.caseRef))
  if (!environment.allowed) return environment
  const designated = designatedOperationalIdentity(authorization.caseRef)
  if (!designated) return operationalIsolatedEligibility(authorization)
  if (authorization.membershipStatus !== "verified") return operationalIsolatedEligibility(authorization)
  if (authorization.track !== designated.track) return operationalIsolatedEligibility(authorization)
  if (
    !sameId(authorization.caseId, designated.caseId)
    || !sameId(authorization.customerId, designated.customerId)
    || !sameId(authorization.businessId, designated.businessId)
    || !sameId(authorization.locationId, designated.locationId)
  ) {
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
  authorization: Pick<CaseAuthorization, "caseId" | "reference" | "membershipStatus" | "customerId" | "businessId" | "locationId" | "track">
  businessName?: string | null
  locationName?: string | null
  recipientEmail?: string | null
  recipientSuppressed?: boolean
}): Promise<ManagedJourneyGate> {
  const early = earlyIdentityRefusal(identitySnapshot(input))
  if (early && !early.allowed) return early

  let recipientEmail = input.recipientEmail ?? null
  let recipientSuppressed = input.recipientSuppressed ?? false
  let businessName = input.businessName ?? null
  let locationName = input.locationName ?? null
  const designated = designatedOperationalIdentity(input.authorization.reference)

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
  if (locationName == null && designated && isUuid(input.authorization.locationId)) {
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

  return operationalIsolatedAllowed(identitySnapshot({
    ...input,
    recipientEmail,
    recipientSuppressed,
    businessName,
    locationName,
  }))
}

/** `admin_communication_list_v1` and `admin_case_flow_facts_v1` both cap communications at 50. */
export const DISPATCH_LOOKUP_WINDOW = 50
/** `admin_case_authorization_v1` returns at most 20 customer actions. */
export const AUTHORIZATION_ACTION_LOOKUP_WINDOW = 20

export type IsolatedDispatchOutcome = "ordinary" | "isolated" | "unresolved"

export type IsolatedDispatchDecision = ManagedJourneyGate & {
  outcome: IsolatedDispatchOutcome
}

const ordinaryDispatch: IsolatedDispatchDecision = {
  outcome: "ordinary",
  allowed: true,
  reason: "The persisted communication is not a labelled DEV isolated authorization request.",
}

function unresolvedDispatch(reason: string): IsolatedDispatchDecision {
  return { outcome: "unresolved", allowed: false, reason }
}

function isolatedDispatch(gate: ManagedJourneyGate): IsolatedDispatchDecision {
  return { outcome: "isolated", allowed: gate.allowed, reason: gate.reason }
}

function communicationLinkFromFacts(
  payload: unknown,
  caseId: string,
  communicationId: string,
): { actionId: string | null } | IsolatedDispatchDecision {
  if (!payload || typeof payload !== "object") {
    return unresolvedDispatch("The case records for this communication could not be confirmed.")
  }
  const cases = (payload as { cases?: unknown }).cases
  if (!Array.isArray(cases)) {
    return unresolvedDispatch("The case records for this communication could not be confirmed.")
  }
  const row = cases.find(entry => (
    !!entry && typeof entry === "object" && (entry as { caseId?: unknown }).caseId === caseId
  )) as { communications?: unknown } | undefined
  if (!row || !Array.isArray(row.communications)) {
    return unresolvedDispatch("The case records for this communication could not be confirmed.")
  }
  const message = row.communications.find(entry => (
    !!entry && typeof entry === "object" && (entry as { id?: unknown }).id === communicationId
  )) as { customerActionId?: unknown } | undefined
  if (!message) {
    return unresolvedDispatch(
      row.communications.length >= DISPATCH_LOOKUP_WINDOW
        ? "The persisted communication was not in the 50-record CaseFlow lookup window."
        : "The persisted communication was not in the loaded case records.",
    )
  }
  if (!("customerActionId" in message)) {
    return unresolvedDispatch("The persisted communication's linked customer action could not be confirmed.")
  }
  if (message.customerActionId == null) return { actionId: null }
  if (typeof message.customerActionId !== "string" || !isUuid(message.customerActionId)) {
    return unresolvedDispatch("The persisted communication's linked customer action could not be confirmed.")
  }
  return { actionId: message.customerActionId }
}

/**
 * Queue-time safeguard. Uses the persisted communication's linked customer
 * action and agreement version. Browser-supplied subject/body wording is not
 * authority; the branded authorization request may not contain DEV labels.
 *
 * Ordinary mail may proceed. Isolated DEV authorization must pass fixture and
 * recipient checks. Missing, truncated or incomplete records fail closed.
 */
export async function loadIsolatedDispatchDecision(input: {
  rpc: Rpc
  tokenHash: string
  communicationId: string
  caseId?: string | null
}): Promise<IsolatedDispatchDecision> {
  if (!isUuid(input.communicationId)) {
    return unresolvedDispatch("The persisted communication could not be confirmed.")
  }
  const caseFilter = input.caseId && isUuid(input.caseId) ? input.caseId : null
  const listed = await input.rpc.rpc<{ communications?: ListedCommunication[] } | null>("admin_communication_list_v1", {
    p_token: input.tokenHash,
    p_case: caseFilter,
  })
  if (!listed || !Array.isArray(listed.communications)) {
    return unresolvedDispatch("The persisted communication could not be confirmed.")
  }
  const persisted = listed.communications.find(row => row.id === input.communicationId)
  if (!persisted) {
    return unresolvedDispatch(
      listed.communications.length >= DISPATCH_LOOKUP_WINDOW
        ? "The persisted communication was not in the 50-record communication lookup window."
        : "The persisted communication was not in the loaded records.",
    )
  }
  if (!persisted.caseId || !isUuid(persisted.caseId)) {
    return unresolvedDispatch("The persisted communication's case could not be confirmed.")
  }
  if (caseFilter && persisted.caseId !== caseFilter) {
    return unresolvedDispatch("The persisted communication is not on the requested case.")
  }

  const facts = await input.rpc.rpc<unknown>("admin_case_flow_facts_v1", {
    p_token: input.tokenHash,
    p_case_ids: [persisted.caseId],
  })
  const linked = communicationLinkFromFacts(facts, persisted.caseId, input.communicationId)
  if ("outcome" in linked) return linked
  if (!linked.actionId) return ordinaryDispatch

  const loaded = await input.rpc.rpc<CaseAuthorization | { missing: true } | null>("admin_case_authorization_v1", {
    p_token: input.tokenHash,
    p_case: persisted.caseId,
  })
  if (!loaded) {
    return unresolvedDispatch("The linked authorization record could not be confirmed.")
  }
  if ("missing" in loaded) {
    return unresolvedDispatch("The linked authorization record is missing.")
  }
  if (!Array.isArray(loaded.actions) || !Array.isArray(loaded.agreements)) {
    return unresolvedDispatch("The linked authorization record is incomplete.")
  }
  const action = loaded.actions.find(item => item.id === linked.actionId)
  if (!action) {
    return unresolvedDispatch(
      loaded.actions.length >= AUTHORIZATION_ACTION_LOOKUP_WINDOW
        ? "The linked customer action was not in the 20-action lookup window."
        : "The linked customer action could not be confirmed.",
    )
  }
  if (action.kind === "AGREEMENT_ACCEPTANCE") {
    if (!action.agreementVersionId) {
      return unresolvedDispatch("The AGREEMENT_ACCEPTANCE action is missing its agreement version.")
    }
    const version = loaded.agreements.find(item => item.id === action.agreementVersionId)
    if (!version) {
      return unresolvedDispatch("The linked agreement version is missing.")
    }
    if (!agreementUsesIsolatedOperationalWording(version)) return ordinaryDispatch
    if (!isApprovedControlledQaRecipient(persisted.recipient)) {
      return isolatedDispatch({
        allowed: false,
        reason: "The loaded recipient is not the approved controlled QA mailbox.",
      })
    }
    return isolatedDispatch(await loadOperationalIsolatedDecision({
      rpc: input.rpc,
      tokenHash: input.tokenHash,
      caseId: persisted.caseId,
      authorization: loaded,
    }))
  }
  if (typeof action.kind !== "string" || action.kind.trim() === "") {
    return unresolvedDispatch("The linked customer action could not be confirmed.")
  }
  return ordinaryDispatch
}
